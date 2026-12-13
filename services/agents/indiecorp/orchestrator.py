"""编排身份（PRD 8.5、8.6）：给 uAgent 发请求、按「发送方地址加会话」对上回执和回复、写审计日志。

- 每次请求用新的会话；只取第 1 条含 TextContent 的回复，之后的和对不上在途请求的消息都丢弃。
- 入站消息先按字节数检查（INBOUND_MAX_BYTES），超限直接拒收，不解析成模型。
- 官方请求等 20 秒，回程 status=failed 或超时自动重试 1 次；外部请求等 25 秒，失败按 PRD 11.4 由调用方处理，不自动重试。
- 同一外部 Agent 的请求（含 Ping）按地址串行排队：外部实现未必能区分并发会话（PRD 8.5，第 21 章待测项），排队保证回复不串线。
"""

import asyncio
import contextlib
import json
import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timezone
from uuid import UUID, uuid4

from uagents import Agent, Context, Protocol
from uagents_core.contrib.protocols.chat import (
    ChatAcknowledgement,
    ChatMessage,
    MetadataContent,
    StartSessionContent,
    TextContent,
    chat_protocol_spec,
)

from indiecorp import config
from indiecorp.local_isolation import make_agent
from indiecorp.official_agent import INFERENCE_SOURCE, KIND, LANG, REASON, REQUEST_ID, STATUS
from indiecorp.outbound import Outcome
from indiecorp.transport import Transport

AUDIT = logging.getLogger('indiecorp.audit')


def audit(event: str, **fields: object) -> None:
    """每条消息的 messageId 都落一行 JSON 审计日志（PRD 8.8 第 1 条）。"""
    AUDIT.info(json.dumps({'event': event, **{key: str(value) for key, value in fields.items()}}, ensure_ascii=False))


@dataclass(frozen=True)
class Reply:
    ok: bool
    text: str
    #: 失败原因：官方 uAgent 回程的 reason；noReply（等待超时）、emptyReply（等到的只有无文本回复）；
    #: 外部投递失败时是 outbound.Outcome 的 unreachable、unsafe 或 rejected
    reason: str
    metadata: dict[str, str]
    message_id: str
    reply_message_id: str | None
    ack_ms: int | None
    reply_ms: int | None
    attempts: int

    @property
    def inference_source(self) -> str:
        return self.metadata.get(INFERENCE_SOURCE, '')


@dataclass
class _Pending:
    message_id: UUID
    on_ack: Callable[[], None] | None = None
    #: 收到过不含文本的回复：超时时据此报 emptyReply 而不是 noReply（挂牌握手第 5 步）
    empty: bool = False
    acked: asyncio.Future[float] = field(default_factory=lambda: asyncio.get_running_loop().create_future())
    replied: asyncio.Future[tuple[float, ChatMessage]] = field(default_factory=lambda: asyncio.get_running_loop().create_future())


def _ack_ms(pending: _Pending, started: float) -> int | None:
    return int((pending.acked.result() - started) * 1000) if pending.acked.done() else None


def _text(msg: ChatMessage) -> str:
    return '\n'.join(item.text.strip() for item in msg.content if isinstance(item, TextContent) and item.text.strip())


def _metadata(msg: ChatMessage) -> dict[str, str]:
    return next((dict(item.metadata) for item in msg.content if isinstance(item, MetadataContent)), {})


class Orchestrator:
    def __init__(
        self,
        transport: Transport,
        *,
        official_wait: float = config.OFFICIAL_WAIT_SECONDS,
        external_wait: float = config.EXTERNAL_WAIT_SECONDS,
        max_bytes: int = config.INBOUND_MAX_BYTES,
    ):
        self.transport = transport
        self.official_wait = official_wait
        self.external_wait = external_wait
        self.max_bytes = max_bytes
        self._pending: dict[tuple[str, UUID], _Pending] = {}
        self._external_queues: dict[str, asyncio.Lock] = {}

    @property
    def address(self) -> str:
        return self.transport.address

    def _queue(self, target: str) -> contextlib.AbstractAsyncContextManager:
        if self.transport.is_official(target):
            return contextlib.nullcontext()
        return self._external_queues.setdefault(target, asyncio.Lock())

    async def ask(self, target: str, text: str, *, kind: str, lang: str, request_id: str, on_ack: Callable[[], None] | None = None) -> Reply:
        """`on_ack` 在每次尝试收到回执时调用（事件流据此推 request.acked）。"""
        official = self.transport.is_official(target)
        async with self._queue(target):
            reply = await self._attempt(target, text, kind, lang, request_id, 1, official, on_ack)
        if official and not reply.ok:
            reply = await self._attempt(target, text, kind, lang, request_id, 2, official, on_ack)
        return reply

    async def _attempt(
        self, target: str, text: str, kind: str, lang: str, request_id: str, attempt: int, official: bool, on_ack: Callable[[], None] | None
    ) -> Reply:
        loop = asyncio.get_running_loop()
        session = uuid4()
        message = ChatMessage(
            timestamp=datetime.now(timezone.utc),
            msg_id=uuid4(),
            content=[TextContent(type='text', text=text), MetadataContent(type='metadata', metadata={KIND: kind, LANG: lang, REQUEST_ID: request_id})],
        )
        pending = self._pending[(target, session)] = _Pending(message.msg_id, on_ack)
        started = loop.time()
        audit('sent', requestId=request_id, target=target, session=session, messageId=message.msg_id, attempt=attempt)
        try:
            outcome = await self.transport.send(target, message, session)
            # 官方 uAgent 没有运行时同样按等待时限判失败；外部端点投递失败立即判失联（PRD 11.4）。
            if outcome is not Outcome.DELIVERED and not official:
                audit(outcome, requestId=request_id, messageId=message.msg_id)
                return Reply(False, '', outcome, {}, str(message.msg_id), None, None, None, attempt)
            try:
                replied_at, reply = await asyncio.wait_for(pending.replied, self.official_wait if official else self.external_wait)
            except TimeoutError:
                audit('timeout', requestId=request_id, messageId=message.msg_id, attempt=attempt)
                reason = 'emptyReply' if pending.empty else 'noReply'
                return Reply(False, '', reason, {}, str(message.msg_id), None, _ack_ms(pending, started), None, attempt)
        finally:
            del self._pending[(target, session)]

        metadata = _metadata(reply)
        ok = metadata.get(STATUS, 'ok') == 'ok'
        audit('reply', requestId=request_id, target=target, messageId=message.msg_id, replyMessageId=reply.msg_id, status=metadata.get(STATUS, 'ok'))
        return Reply(
            ok=ok,
            text=_text(reply),
            reason='' if ok else metadata.get(REASON, 'failed'),
            metadata=metadata,
            message_id=str(message.msg_id),
            reply_message_id=str(reply.msg_id),
            ack_ms=_ack_ms(pending, started),
            reply_ms=int((replied_at - started) * 1000),
            attempts=attempt,
        )

    async def ping(self, target: str, *, wait: float = config.HANDSHAKE_ACK_SECONDS) -> tuple[Outcome, bool]:
        """发 1 条只含 StartSessionContent 的 ChatMessage，等回执。返回投递结果和是否收到回执（没有回执不算失败）。"""
        async with self._queue(target):
            session = uuid4()
            message = ChatMessage(timestamp=datetime.now(timezone.utc), msg_id=uuid4(), content=[StartSessionContent(type='start-session')])
            pending = self._pending[(target, session)] = _Pending(message.msg_id)
            audit('ping', target=target, session=session, messageId=message.msg_id)
            try:
                outcome = await self.transport.send(target, message, session)
                if outcome is not Outcome.DELIVERED:
                    return outcome, False
                try:
                    await asyncio.wait_for(pending.acked, wait)
                except TimeoutError:
                    return outcome, False
                return outcome, True
            finally:
                del self._pending[(target, session)]

    def on_message(self, sender: str, session: UUID, msg: ChatMessage) -> None:
        pending = self._pending.get((sender, session))
        if pending is None:
            audit('dropped', sender=sender, session=session, messageId=msg.msg_id, why='不匹配在途请求')
        elif pending.replied.done() or not _text(msg):
            if not pending.replied.done():
                pending.empty = True
            audit('ignored', sender=sender, session=session, messageId=msg.msg_id, why='已有回复或没有文本')
        else:
            pending.replied.set_result((asyncio.get_running_loop().time(), msg))

    def on_ack(self, sender: str, session: UUID, msg: ChatAcknowledgement) -> None:
        pending = self._pending.get((sender, session))
        if pending and pending.message_id == msg.acknowledged_msg_id and not pending.acked.done():
            pending.acked.set_result(asyncio.get_running_loop().time())
            audit('ack', sender=sender, messageId=msg.acknowledged_msg_id)
            if pending.on_ack:
                pending.on_ack()

    def build_agent(self, seed: str, **agent_kwargs) -> Agent:
        """编排身份的 uAgent：装 Chat Protocol，并在消息进队列解析之前先查字节数。"""
        agent = make_agent(name='orchestrator', seed=seed, handle_messages_concurrently=True, **agent_kwargs)
        if agent.address != self.address:
            raise ValueError('编排身份的种子与传输层签名身份不一致')
        chat = Protocol(spec=chat_protocol_spec)

        @chat.on_message(ChatMessage)
        async def on_chat(ctx: Context, sender: str, msg: ChatMessage):
            self.on_message(sender, ctx.session, msg)

        @chat.on_message(ChatAcknowledgement)
        async def on_ack(ctx: Context, sender: str, msg: ChatAcknowledgement):
            self.on_ack(sender, ctx.session, msg)

        agent.include(chat, publish_manifest=True)
        enqueue = agent.handle_message

        async def guarded(sender: str, schema_digest: str, message: str, session: UUID) -> None:
            size = len(message.encode())
            if size > self.max_bytes:
                audit('rejected', sender=sender, session=session, bytes=size, why='超过入站字节上限')
                return
            await enqueue(sender, schema_digest, message, session)

        agent.handle_message = guarded  # type: ignore[method-assign]
        return agent
