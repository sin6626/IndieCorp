"""POST /api/requests 与 GET /api/sessions/:id/events（TS 3.6）。

提交后立即返回 requestId，往返在后台进行，进度经事件流推送：request.accepted → request.acked → agent.text 或 request.failed。
编排服务对官方失败的 1 次自动重试和资产结构不合格的 1 次重试，都算在原请求的那 1 次额度里。
"""

import asyncio
import secrets
from datetime import datetime, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator

from indiecorp.api_session import verify_session
from indiecorp.assets import GENERATED, parse_asset
from indiecorp.events import AgentText, Lang, Meta, RequestAccepted, RequestAcked, RequestFailed, SystemStatus, frame
from indiecorp.http import AppContext, client_ip, hash_ip
from indiecorp.prompts import build_prompt

Title = Annotated[str, Field(min_length=1, max_length=80)]
OptionId = Literal['A', 'B', 'C']


class Model(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)


class Idea(Model):
    name: Annotated[str, Field(max_length=40)] = ''
    oneLiner: Annotated[str, Field(min_length=10, max_length=200)]
    targetUsers: Annotated[str, Field(max_length=80)] = ''


class Option(Model):
    id: OptionId
    title: Title


class Decision(Model):
    day: Annotated[int, Field(ge=1, le=30)]
    title: Title
    options: Annotated[list[Option], Field(min_length=1, max_length=3)]


class State(Model):
    day: Annotated[int, Field(ge=1, le=30)]
    cash: float
    mrr: float
    nps: float
    morale: float


class DecisionResult(Model):
    day: Annotated[int, Field(ge=1, le=30)]
    title: Title
    choice: Title


class ChatTurn(Model):
    question: Annotated[str, Field(min_length=1, max_length=200)]
    answer: Annotated[str, Field(max_length=600)]


class Base(Model):
    sessionId: Annotated[str, Field(min_length=1, max_length=64)]
    token: Annotated[str, Field(min_length=1, max_length=200)]
    agentId: Annotated[str, Field(min_length=1, max_length=64)]
    lang: Lang
    idea: Idea


class InterviewRequest(Base):
    kind: Literal['interview']
    question: Annotated[str, Field(min_length=1, max_length=100)]


class StanceRequest(Base):
    kind: Literal['stance']
    decision: Decision
    option: OptionId

    @model_validator(mode='after')
    def option_exists(self):
        if self.option not in {option.id for option in self.decision.options}:
            raise ValueError('option 不在决策选项里')
        return self


class AssetRequest(Base):
    kind: Literal['asset']
    assetType: Literal[GENERATED]
    decision: Decision | None = None
    choice: OptionId | None = None
    newUserPrice: Annotated[float, Field(gt=0)] | None = None

    @model_validator(mode='after')
    def pricing_needs_price(self):
        if self.assetType == 'pricing' and self.newUserPrice is None:
            raise ValueError('pricing 资产必须带 newUserPrice')
        return self


class ChatRequest(Base):
    kind: Literal['chat']
    question: Annotated[str, Field(min_length=1, max_length=200)]
    state: State
    recentDecisions: Annotated[list[DecisionResult], Field(max_length=3)] = []
    history: Annotated[list[ChatTurn], Field(max_length=3)] = []


AgentRequest = Annotated[InterviewRequest | StanceRequest | AssetRequest | ChatRequest, Field(discriminator='kind')]


class BadRequest(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


#: 全部 HTTP 错误码（响应体 {"error": 错误码}），映射到网页状态键见 contracts/README.md。
ERROR_CODES = ('bad_request', 'unknown_agent', 'session_token', 'session_expired', 'ip_session_rate', 'session_quota', 'ip_request_rate')

#: request.failed 的 reason 到网页状态键；其余失败都显示「发言未送达」。
STATUS_KEYS = {'budgetExhausted': 'agent.quotaExhausted'}
UNDELIVERED = 'agent.undelivered'


def _iso(moment: datetime) -> str:
    return moment.isoformat(timespec='milliseconds')


async def run_request(ctx: AppContext, body: AgentRequest, request_id: str, requested_at: datetime) -> None:
    """后台完成一次 uAgent 往返，把回执、文本或失败推进事件流。"""
    session, address = body.sessionId, ctx.official_addresses[body.agentId]
    acked: list[datetime] = []

    def on_ack() -> None:
        if not acked:
            acked.append(datetime.now(timezone.utc))
            ctx.events.publish(session, 'request.acked', RequestAcked(requestId=request_id, ackAt=_iso(acked[0])))

    async def ask():
        return await ctx.orchestrator.ask(address, build_prompt(body), kind=body.kind, lang=body.lang, request_id=request_id, on_ack=on_ack)

    reply = await ask()
    asset, incomplete = None, False
    if reply.ok and isinstance(body, AssetRequest):
        asset = parse_asset(body.assetType, reply.text, body.newUserPrice)
        if asset is None:
            retry = await ask()
            if retry.ok:
                reply = retry
                asset = parse_asset(body.assetType, reply.text, body.newUserPrice)
            incomplete = asset is None

    if not reply.ok:
        failed = RequestFailed(requestId=request_id, reason=reply.reason, statusKey=STATUS_KEYS.get(reply.reason, UNDELIVERED))
        ctx.events.publish(session, 'request.failed', failed)
        return
    meta = Meta(
        messageId=reply.reply_message_id or reply.message_id,
        address=address,
        inferenceSource=reply.inference_source,
        latencyMs=reply.reply_ms or 0,
        ackAt=_iso(acked[0]) if acked else None,
        requestedAt=_iso(requested_at),
        lang=body.lang,
    )
    text = AgentText(requestId=request_id, kind=body.kind, agentId=body.agentId, text=reply.text, meta=meta, asset=asset, structureIncomplete=incomplete)
    ctx.events.publish(session, 'agent.text', text)


def router(ctx: AppContext) -> APIRouter:
    routes = APIRouter()
    running: set[asyncio.Task] = set()

    @routes.post('/api/requests', status_code=202)
    async def submit(body: AgentRequest, request: Request) -> dict:
        verify_session(ctx, body.sessionId, body.token)
        if body.agentId not in ctx.official_addresses:
            raise BadRequest('unknown_agent')
        ctx.limits.take_request(body.sessionId, hash_ip(ctx.settings.session_secret, client_ip(request, ctx.settings.client_ip_header)))
        request_id = f'req_{secrets.token_urlsafe(12)}'
        requested_at = datetime.now(timezone.utc)
        accepted = RequestAccepted(requestId=request_id, kind=body.kind, agentId=body.agentId, requestedAt=_iso(requested_at))
        ctx.events.publish(body.sessionId, 'request.accepted', accepted)
        task = asyncio.create_task(run_request(ctx, body, request_id, requested_at))
        running.add(task)
        task.add_done_callback(running.discard)
        return {'requestId': request_id}

    @routes.get('/api/sessions/{session_id}/events')
    async def events(session_id: str, token: str, request: Request) -> StreamingResponse:
        verify_session(ctx, session_id, token)
        last = request.headers.get('last-event-id', '')
        status = SystemStatus(status='degraded' if ctx.inference.degraded() else 'ok', officialAgents='on' if ctx.settings.official_agents else 'off')

        async def frames():
            # 连接时先发一次当前状态；它不进缓存、不带 id，不影响 Last-Event-ID。
            yield frame('system.status', status)
            async for text in ctx.events.stream(session_id, int(last) if last.isdigit() else None):
                yield text

        return StreamingResponse(frames(), media_type='text/event-stream', headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'})

    return routes
