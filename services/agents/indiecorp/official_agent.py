"""官方 uAgent 模板（TS 3.3）：一份代码配 10 组种子与人设。

- 收到任何 ChatMessage 立即回 ChatAcknowledgement，整次回复受 15 秒保护。
- 编排服务的请求带去程元数据，回复带回程元数据，键见下方常量和 contracts/README.md，值一律是字符串。
- 其他发送方是 ASI:One 直连用户：按人设回答，保留有限轮上下文，每人每小时最多 20 条，并调用官方统计上报。
"""

import asyncio
import time
from collections import OrderedDict, deque
from collections.abc import Callable
from datetime import datetime, timezone
from uuid import uuid4

from uagents import Agent, Context, Protocol
from uagents_core.contrib.protocols.chat import (
    ChatAcknowledgement,
    ChatMessage,
    MetadataContent,
    TextContent,
    chat_protocol_spec,
)

from indiecorp import config
from indiecorp.inference import InferenceClient, InferenceResult, Message
from indiecorp.local_isolation import make_agent
from indiecorp.personas import Persona, system_prompt
from indiecorp.telemetry import track_shipmas_user

# 去程键（编排服务 -> 官方 uAgent）
KIND = 'kind'
LANG = 'lang'
REQUEST_ID = 'requestId'
# 回程键（官方 uAgent -> 编排服务）
STATUS = 'status'
REASON = 'reason'
INFERENCE_SOURCE = 'inferenceSource'
LATENCY_MS = 'latencyMs'

REQUEST_KINDS = frozenset(config.MAX_OUTPUT_TOKENS)
LANGS = ('zh', 'en', 'ja', 'ko')

FAILURE_TEXT = {
    'zh': '{name} 这次没能完成回复（{reason}），没有编造内容。',
    'en': '{name} could not finish this reply ({reason}). Nothing was made up.',
    'ja': '{name} は今回の返信を完了できませんでした（{reason}）。内容は作成していません。',
    'ko': '{name}이(가) 이번 답변을 완료하지 못했습니다({reason}). 내용을 지어내지 않았습니다.',
}
RATE_LIMITED_TEXT = "{name} has answered {limit} messages from you in the last hour. Please try again later."


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _text(msg: ChatMessage) -> str:
    return '\n'.join(item.text.strip() for item in msg.content if isinstance(item, TextContent) and item.text.strip())


def _metadata(msg: ChatMessage) -> dict[str, str]:
    return next((dict(item.metadata) for item in msg.content if isinstance(item, MetadataContent)), {})


class DirectUsers:
    """ASI:One 直连用户：每人每小时最多 20 条，保留最近 4 轮对话。"""

    MAX_TURNS = 4
    MAX_SENDERS = 1024

    def __init__(self, clock: Callable[[], float] = time.monotonic, per_hour: int = config.DIRECT_USER_MESSAGES_PER_HOUR):
        self.clock = clock
        self.per_hour = per_hour
        # ponytail: 超过 MAX_SENDERS 个发送方时淘汰最久未活动的，被淘汰的人限流计数清零；需要严格限流时改用 N08 的计数存储。
        self._sent: OrderedDict[str, deque[float]] = OrderedDict()
        self._history: OrderedDict[str, list[Message]] = OrderedDict()

    def allow(self, sender: str) -> bool:
        now = self.clock()
        sent = self._sent.setdefault(sender, deque())
        self._sent.move_to_end(sender)
        while sent and now - sent[0] >= 3600:
            sent.popleft()
        if len(sent) >= self.per_hour:
            return False
        sent.append(now)
        while len(self._sent) > self.MAX_SENDERS:
            self._sent.popitem(last=False)
        return True

    def history(self, sender: str) -> list[Message]:
        return list(self._history.get(sender, []))

    def remember(self, sender: str, question: str, answer: str) -> None:
        turns = [*self.history(sender), {'role': 'user', 'content': question}, {'role': 'assistant', 'content': answer}]
        self._history[sender] = turns[-2 * self.MAX_TURNS :]
        self._history.move_to_end(sender)
        while len(self._history) > self.MAX_SENDERS:
            self._history.popitem(last=False)


class OfficialResponder:
    """一个官方 uAgent 的消息处理。依赖都从构造参数注入，测试可以换成假对象。"""

    def __init__(
        self,
        persona: Persona,
        inference: InferenceClient,
        orchestrator: str,
        *,
        track: Callable[[str], None] = track_shipmas_user,
        direct: DirectUsers | None = None,
        sla_seconds: float = config.AGENT_SLA_SECONDS,
    ):
        self.persona = persona
        self.inference = inference
        self.orchestrator = orchestrator
        self.track = track
        self.direct = direct or DirectUsers()
        self.sla_seconds = sla_seconds

    async def on_chat(self, ctx: Context, sender: str, msg: ChatMessage) -> None:
        await ctx.send(sender, ChatAcknowledgement(timestamp=_now(), acknowledged_msg_id=msg.msg_id))
        text = _text(msg)
        if not text:
            return
        if sender == self.orchestrator:
            reply = await self.answer_orchestrator(text, _metadata(msg))
        else:
            reply = await self.answer_user(sender, text)
        await ctx.send(sender, reply)

    async def _complete(self, kind: str, messages: list[Message], lang: str) -> InferenceResult:
        try:
            return await asyncio.wait_for(self.inference.complete(kind, messages, lang=lang, speaker=self.persona.name), self.sla_seconds)
        except TimeoutError:
            return InferenceResult(False, '', '', int(self.sla_seconds * 1000), 'timeout')

    async def answer_orchestrator(self, text: str, metadata: dict[str, str]) -> ChatMessage:
        lang = metadata.get(LANG) if metadata.get(LANG) in LANGS else 'en'
        kind = metadata.get(KIND, '')
        if kind in REQUEST_KINDS:
            messages = [{'role': 'system', 'content': system_prompt(self.persona, lang)}, {'role': 'user', 'content': text}]
            result = await self._complete(kind, messages, lang)
        else:
            result = InferenceResult(False, '', '', 0, 'badRequest')
        body = result.text if result.ok else FAILURE_TEXT[lang].format(name=self.persona.name, reason=result.reason)
        reply = {
            STATUS: 'ok' if result.ok else 'failed',
            REASON: result.reason,
            INFERENCE_SOURCE: result.source,
            LATENCY_MS: str(result.latency_ms),
        }
        return ChatMessage(
            timestamp=_now(),
            msg_id=uuid4(),
            content=[TextContent(type='text', text=body), MetadataContent(type='metadata', metadata=reply)],
        )

    async def answer_user(self, sender: str, text: str) -> ChatMessage:
        self.track(sender)
        if not self.direct.allow(sender):
            body = RATE_LIMITED_TEXT.format(name=self.persona.name, limit=self.direct.per_hour)
        else:
            messages = [{'role': 'system', 'content': system_prompt(self.persona, None)}, *self.direct.history(sender), {'role': 'user', 'content': text}]
            result = await self._complete('chat', messages, 'en')
            if result.ok:
                self.direct.remember(sender, text, result.text)
            body = result.text if result.ok else FAILURE_TEXT['en'].format(name=self.persona.name, reason=result.reason)
        return ChatMessage(timestamp=_now(), msg_id=uuid4(), content=[TextContent(type='text', text=body)])


def build_official_agent(responder: OfficialResponder, seed: str, **agent_kwargs) -> Agent:
    """在运行中的事件循环里调用：include 会立刻在 agent 的循环上创建发布协议清单的任务。"""
    persona = responder.persona
    agent = make_agent(
        name=persona.id,
        seed=seed,
        readme_path=str(persona.readme_path),
        handle=persona.handle,
        handle_messages_concurrently=True,
        **agent_kwargs,
    )
    chat = Protocol(spec=chat_protocol_spec)

    @chat.on_message(ChatMessage)
    async def on_chat(ctx: Context, sender: str, msg: ChatMessage):
        await responder.on_chat(ctx, sender, msg)

    @chat.on_message(ChatAcknowledgement)
    async def on_ack(_ctx: Context, _sender: str, _msg: ChatAcknowledgement):
        pass

    agent.include(chat, publish_manifest=True)
    return agent
