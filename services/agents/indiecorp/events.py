"""对局事件流（TS 3.6）：每局递增事件 id、缓存最近 200 条、按 Last-Event-ID 补发、每 15 秒一次心跳注释。

事件载荷的模型也定义在这里；contracts/fixtures 里的样例按这些模型校验。
"""

import asyncio
import time
from collections import deque
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Literal

from pydantic import BaseModel, ConfigDict

from indiecorp import config

Lang = Literal['zh', 'en', 'ja', 'ko']
BUFFER = 200
HEARTBEAT_SECONDS = 15.0


class Payload(BaseModel):
    model_config = ConfigDict(extra='forbid')


class RequestAccepted(Payload):
    requestId: str
    kind: str
    agentId: str
    requestedAt: str


class RequestAcked(Payload):
    requestId: str
    ackAt: str


class Meta(Payload):
    """前端数据契约 2：每条 uAgent 文本的元数据。"""

    messageId: str
    address: str
    inferenceSource: str
    latencyMs: int
    ackAt: str | None
    requestedAt: str
    lang: Lang


class AgentText(Payload):
    requestId: str
    kind: str
    agentId: str
    text: str
    meta: Meta
    #: 资产请求：结构合规时为规整后的 JSON，否则为空并标 structureIncomplete
    asset: dict | None = None
    structureIncomplete: bool = False
    #: 外部开发者的 Agent 写的：已截断到 1,200 字符，界面标「内容由外部开发者的 Agent 生成」（PRD 8.5）
    external: bool = False


class RequestFailed(Payload):
    requestId: str
    reason: str
    statusKey: str


class AgentRecovered(Payload):
    """offline_retry 成功：失联的外部员工恢复，次日起计为在线（PRD 11.4）。"""

    requestId: str
    agentId: str
    recoveredAt: str


class SystemStatus(Payload):
    status: Literal['ok', 'degraded']
    officialAgents: Literal['on', 'off']


EVENT_MODELS: dict[str, type[Payload]] = {
    'request.accepted': RequestAccepted,
    'request.acked': RequestAcked,
    'agent.text': AgentText,
    'request.failed': RequestFailed,
    'agent.recovered': AgentRecovered,
    'system.status': SystemStatus,
}


def frame(event: str, payload: Payload, event_id: int | None = None) -> str:
    head = f'id: {event_id}\n' if event_id is not None else ''
    return f'{head}event: {event}\ndata: {payload.model_dump_json()}\n\n'


@dataclass
class _Session:
    next_id: int = 1
    buffer: deque[tuple[int, str]] = field(default_factory=lambda: deque(maxlen=BUFFER))
    subscribers: set[asyncio.Queue[str]] = field(default_factory=set)
    touched: float = field(default_factory=time.monotonic)


class EventHub:
    def __init__(self, *, heartbeat_seconds: float = HEARTBEAT_SECONDS, idle_seconds: float = config.SESSION_TOKEN_TTL_SECONDS):
        self.heartbeat_seconds = heartbeat_seconds
        self.idle_seconds = idle_seconds
        self._sessions: dict[str, _Session] = {}

    def _session(self, session_id: str) -> _Session:
        now = time.monotonic()
        # 令牌 3 小时过期，此后不会再有人订阅；顺手清掉没人订阅的旧对局。
        for stale in [key for key, item in self._sessions.items() if not item.subscribers and now - item.touched > self.idle_seconds]:
            del self._sessions[stale]
        session = self._sessions.setdefault(session_id, _Session())
        session.touched = now
        return session

    def publish(self, session_id: str, event: str, payload: Payload) -> int:
        session = self._session(session_id)
        event_id = session.next_id
        session.next_id += 1
        text = frame(event, payload, event_id)
        session.buffer.append((event_id, text))
        for queue in session.subscribers:
            queue.put_nowait(text)
        return event_id

    async def stream(self, session_id: str, last_event_id: int | None) -> AsyncIterator[str]:
        """先补发缓存里 id 大于 last_event_id 的事件，再推实时事件；空闲时每 15 秒发一次心跳注释。"""
        session = self._session(session_id)
        queue: asyncio.Queue[str] = asyncio.Queue()
        # 订阅和取缓存快照之间没有 await，之后发布的事件只进队列，不会重复也不会漏。
        session.subscribers.add(queue)
        backlog = [text for event_id, text in session.buffer if last_event_id is None or event_id > last_event_id]
        try:
            for text in backlog:
                yield text
            while True:
                try:
                    yield await asyncio.wait_for(queue.get(), self.heartbeat_seconds)
                except TimeoutError:
                    yield ': ping\n\n'
        finally:
            session.subscribers.discard(queue)
            session.touched = time.monotonic()
