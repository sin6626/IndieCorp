"""POST /api/requests 与 GET /api/sessions/:id/events（TS 3.6）。

提交后立即返回 requestId，往返在后台进行，进度经事件流推送：request.accepted → request.acked → agent.text 或 request.failed。
编排服务对官方失败的 1 次自动重试和资产结构不合格的 1 次重试，都算在原请求的那 1 次额度里。

`agentId` 也可以是上架过的外部 Agent 地址（PRD 11.3、11.4）：附人设和岗位说明，等 25 秒，回复截断到 1,200 字符并标外部来源；
失败一律按失联（timeout）报，已下架的报 delisted；`offline_retry` 只对外部员工，成功时推 agent.recovered。
"""

import asyncio
import secrets
from collections.abc import Callable
from datetime import datetime, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator

from indiecorp import config
from indiecorp.api_session import verify_session
from indiecorp.assets import GENERATED, parse_asset
from indiecorp.events import AgentRecovered, AgentText, Lang, Meta, RequestAccepted, RequestAcked, RequestFailed, SystemStatus, frame
from indiecorp.http import AppContext, client_ip, hash_ip
from indiecorp.listings import ExternalAgent
from indiecorp.personas import ROAST
from indiecorp.prompts import ROLE_STAFF, STATUS_QUESTION, build_prompt, external_prompt
from indiecorp.stats import record_reply

Title = Annotated[str, Field(min_length=1, max_length=80)]
OptionId = Literal['A', 'B', 'C']


class Model(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)


class Idea(Model):
    name: Annotated[str, Field(max_length=40)] = ''
    oneLiner: Annotated[str, Field(min_length=10, max_length=200)]
    targetUsers: Annotated[str, Field(max_length=80)] = ''
    #: 可选（v3-M1）：POST /api/inspect-url 返回的官网摘要，员工据此点评玩家真实官网的 H1、行动按钮和定价
    siteBrief: Annotated[str, Field(max_length=450)] = ''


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


#: 写进任务说明的员工名：官方员工写姓名，外部员工写缩写地址（作者填的名字不进官方 uAgent 的提示词），所以只收字母、数字和省略号。
StaffName = Annotated[str, Field(min_length=1, max_length=40, pattern='^[A-Za-z0-9…]+$')]


class TeamMember(Model):
    """v4：当前在职的一名员工。"""

    name: StaffName
    role: Literal[tuple(ROLE_STAFF)]


class Rival(Model):
    """v6：同一张决策卡上另一位倡议者和他主张的选项，与工位标签「For X · Against Y」里的 Y 同源。"""

    option: OptionId
    name: StaffName


class Base(Model):
    sessionId: Annotated[str, Field(min_length=1, max_length=64)]
    token: Annotated[str, Field(min_length=1, max_length=200)]
    #: 官方员工的 id，或外部员工的 agent1q 地址（65 个字符）
    agentId: Annotated[str, Field(min_length=1, max_length=80)]
    lang: Lang
    idea: Idea
    #: 可选（v4）：发请求那一刻的在职名单。不带（v3 网页）时按「名单未知、不提任何同事」处理
    team: Annotated[list[TeamMember], Field(max_length=10)] | None = None


class InterviewRequest(Base):
    kind: Literal['interview']
    question: Annotated[str, Field(min_length=1, max_length=100)]


class StanceRequest(Base):
    kind: Literal['stance']
    decision: Decision
    option: OptionId
    #: 可选（v6）：其他倡议者主张的选项，立场要直接反驳它们。不带（旧版网页）时由员工自己挑一个反对的选项
    against: Annotated[list[Rival], Field(max_length=2)] | None = None

    @model_validator(mode='after')
    def option_exists(self):
        ids = {option.id for option in self.decision.options}
        if self.option not in ids:
            raise ValueError('option 不在决策选项里')
        rivals = [rival.option for rival in self.against or []]
        if len(set(rivals)) != len(rivals) or not set(rivals) <= ids - {self.option}:
            raise ValueError('against 只能是决策卡上其他各不相同的选项')
        return self


class AssetRequest(Base):
    """`pricing` 带 newUserPrice 时主推档月价由程序写入；D2~D6 现金告急发生在定价之前，不带，主推档月价保留模型输出。"""

    kind: Literal['asset']
    assetType: Literal[GENERATED]
    decision: Decision | None = None
    choice: OptionId | None = None
    newUserPrice: Annotated[float, Field(gt=0)] | None = None



class ChatRequest(Base):
    kind: Literal['chat']
    question: Annotated[str, Field(min_length=1, max_length=200)]
    state: State
    recentDecisions: Annotated[list[DecisionResult], Field(max_length=3)] = []
    history: Annotated[list[ChatTurn], Field(max_length=3)] = []


class RoastDay(Model):
    day: Annotated[int, Field(ge=1, le=30)]
    cash: float
    mrr: float
    nps: float
    morale: float


class TeamChange(Model):
    day: Annotated[int, Field(ge=1, le=30)]
    change: Literal['hired', 'fired', 'left']
    #: 官方员工的姓名，或外部员工的缩写地址；不是任何回复文本
    staff: Annotated[str, Field(min_length=1, max_length=40)]


class RoastSummary(Model):
    """PRD 7.5：只有点子（公共字段）、结局、逐日 4 项指标、每个决策日选中的选项和团队变动。

    没有任何可以放自由文本的字段：立场原文和外部员工的回复结构上就放不进来（多余字段一律 400）。
    """

    ending: Literal['S', 'A', 'B', 'C', 'F1', 'F2', 'F3', 'survived']
    endingDay: Annotated[int, Field(ge=1, le=30)]
    days: Annotated[list[RoastDay], Field(min_length=1, max_length=30)]
    decisions: Annotated[list[DecisionResult], Field(max_length=30)]
    team: Annotated[list[TeamChange], Field(max_length=60)]


class RoastRequest(Base):
    """结局页的毒舌复盘（PRD 7.5），只发给官方复盘官 roast。"""

    kind: Literal['roast']
    summary: RoastSummary


class ResignationReasons(Model):
    """PRD 6.8 离职信的原因素材：心情、跑道、冲突对象（官方员工姓名或外部员工缩写地址）、连续被否决的次数。"""

    mood: Annotated[float, Field(ge=0, le=100)]
    runwayDays: Annotated[float, Field(ge=0)] | None
    conflictWith: Annotated[list[Annotated[str, Field(min_length=1, max_length=40)]], Field(max_length=7)] = []
    rejectedInARow: Annotated[int, Field(ge=0, le=10)] = 0


class ResignationRequest(Base):
    """人事摊牌时摊牌员工写的离职信（PRD 6.8、8.3），官方与外部员工都可以收。"""

    kind: Literal['resignation']
    state: State
    reasons: ResignationReasons


class OfflineRetryRequest(Base):
    """失联外部员工的恢复检查（PRD 11.4），每个关键决策日 1 次。"""

    kind: Literal['offline_retry']


AgentRequest = Annotated[
    InterviewRequest | StanceRequest | AssetRequest | ChatRequest | RoastRequest | ResignationRequest | OfflineRetryRequest, Field(discriminator='kind')
]


class BadRequest(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


#: 全部 HTTP 错误码（响应体 {"error": 错误码}），映射到网页状态键见 contracts/README.md。
ERROR_CODES = ('bad_request', 'unknown_agent', 'session_token', 'session_expired', 'ip_session_rate', 'session_quota', 'ip_request_rate')

#: request.failed 的 reason 到网页状态键；其余失败都显示「发言未送达」。
STATUS_KEYS = {'budgetExhausted': 'agent.quotaExhausted'}
UNDELIVERED = 'agent.undelivered'
#: 外部员工的失败都是失联（PRD 11.4：25 秒内没有回复或连接失败），界面显示「{姓名} 的 uAgent 未响应」。
UNRESPONSIVE = 'agent.unresponsive'


def _iso(moment: datetime) -> str:
    return moment.isoformat(timespec='milliseconds')


async def run_request(ctx: AppContext, body: AgentRequest, request_id: str, requested_at: datetime) -> None:
    """后台完成一次 uAgent 往返，把回执、文本或失败推进事件流。"""
    session = body.sessionId
    external = None if body.agentId in ctx.official_addresses else ctx.externals.get(body.agentId)
    acked: list[datetime] = []

    def on_ack() -> None:
        if not acked:
            acked.append(datetime.now(timezone.utc))
            ctx.events.publish(session, 'request.acked', RequestAcked(requestId=request_id, ackAt=_iso(acked[0])))

    def fail(reason: str, status_key: str) -> None:
        ctx.events.publish(session, 'request.failed', RequestFailed(requestId=request_id, reason=reason, statusKey=status_key))

    if external is None:
        address, prompt = ctx.official_addresses[body.agentId], build_prompt(body)
    elif external.delisted:
        return fail('delisted', UNRESPONSIVE)
    elif isinstance(body, OfflineRetryRequest):
        return await recover(ctx, external, body, request_id, on_ack, fail)
    else:
        address, prompt = external.address, external_prompt(body, external.name, external.role, external.persona)

    async def ask():
        return await ctx.orchestrator.ask(address, prompt, kind=body.kind, lang=body.lang, request_id=request_id, on_ack=on_ack)

    reply = await ask()
    if not reply.ok:
        return fail('timeout', UNRESPONSIVE) if external else fail(reply.reason, STATUS_KEYS.get(reply.reason, UNDELIVERED))
    # 外部回复先截断到 1,200 字符（PRD 8.5），资产也只从截断后的文本里解析。
    text = reply.text[: config.EXTERNAL_TEXT_LIMIT] if external else reply.text
    asset, incomplete = None, False
    if isinstance(body, AssetRequest):
        asset = parse_asset(body.assetType, text, body.newUserPrice)
        # 结构不合格时只给官方员工重试 1 次；外部请求不自动重试，直接标结构不完整。
        if asset is None and external is None:
            retry = await ask()
            if retry.ok:
                reply, text = retry, retry.text
                asset = parse_asset(body.assetType, text, body.newUserPrice)
        incomplete = asset is None
    if external:
        ctx.externals.record_contact(address, replied=True)
    meta = Meta(
        messageId=reply.reply_message_id or reply.message_id,
        address=address,
        inferenceSource='external' if external else reply.inference_source,
        latencyMs=reply.reply_ms or 0,
        ackAt=_iso(acked[0]) if acked else None,
        requestedAt=_iso(requested_at),
        lang=body.lang,
    )
    event = AgentText(
        requestId=request_id, kind=body.kind, agentId=body.agentId, text=text, meta=meta, asset=asset, structureIncomplete=incomplete, external=external is not None
    )
    ctx.events.publish(session, 'agent.text', event)
    record_reply(ctx.db, address, session, body.kind)


async def recover(
    ctx: AppContext, external: ExternalAgent, body: OfflineRetryRequest, request_id: str, on_ack: Callable[[], None], fail: Callable[[str, str], None]
) -> None:
    """PRD 11.4：会发回执的发只含 StartSessionContent 的消息，10 秒内回执即恢复；不发回执的问一行状态，25 秒内回复即恢复。"""
    if external.ack_capable:
        _, recovered = await ctx.orchestrator.ping(external.address)
        if recovered:
            on_ack()
    else:
        reply = await ctx.orchestrator.ask(external.address, STATUS_QUESTION, kind=body.kind, lang=body.lang, request_id=request_id, on_ack=on_ack)
        recovered = reply.ok
    if not recovered:
        return fail('timeout', UNRESPONSIVE)
    ctx.externals.record_contact(external.address, replied=not external.ack_capable)
    ctx.events.publish(body.sessionId, 'agent.recovered', AgentRecovered(requestId=request_id, agentId=body.agentId, recoveredAt=_iso(datetime.now(timezone.utc))))


def router(ctx: AppContext) -> APIRouter:
    routes = APIRouter()
    running: set[asyncio.Task] = set()

    @routes.post('/api/requests', status_code=202)
    async def submit(body: AgentRequest, request: Request) -> dict:
        verify_session(ctx, body.sessionId, body.token)
        if body.agentId in ctx.official_addresses:
            # roast 只发给复盘官，复盘官也只接 roast；offline_retry 只对外部员工。
            if isinstance(body, OfflineRetryRequest) or (body.agentId == ROAST.id) != isinstance(body, RoastRequest):
                raise BadRequest('bad_request')
        elif ctx.externals.get(body.agentId) is None:
            raise BadRequest('unknown_agent')
        elif isinstance(body, RoastRequest):
            raise BadRequest('bad_request')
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
