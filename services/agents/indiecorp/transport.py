"""编排身份的出站传输（TS 3.2 第 3 条）：一个发送函数，两种传输。

- 官方 uAgent：只走同进程分发，用调用方给的会话，不签信封、不走 HTTP、不查 Almanac。
  目标不在本进程（INDICORP_OFFICIAL_AGENTS=off）时消息丢弃，由编排服务的等待时限判失败，绝不发往公网。
- 外部 uAgent：自建 httpx 出站，不跟随重定向；端点安全检查和 IP 固定在 outbound.py（R11）。
"""

import logging
import time
from collections.abc import Iterable
from uuid import UUID

import httpx
from uagents import Protocol
from uagents.communication import dispatch_local_message
from uagents.dispatch import dispatcher
from uagents.resolver import Resolver
from uagents_core.contrib.protocols.chat import ChatMessage, chat_protocol_spec
from uagents_core.envelope import Envelope
from uagents_core.identity import Identity
from uagents_core.models import Model

from indiecorp import config
from indiecorp.outbound import Outcome, post

LOGGER = logging.getLogger('indiecorp.transport')
CHAT_PROTOCOL_DIGEST = Protocol(spec=chat_protocol_spec).digest
SCHEMA_DIGEST = Model.build_schema_digest(ChatMessage)


class Transport:
    def __init__(
        self,
        identity: Identity,
        official_addresses: Iterable[str],
        resolver: Resolver,
        *,
        http: httpx.AsyncClient | None = None,
        allow_private: bool = False,
        envelope_ttl_seconds: float = config.EXTERNAL_WAIT_SECONDS,
    ):
        self.identity = identity
        self.official_addresses = frozenset(official_addresses)
        self.resolver = resolver
        # 外部端点按校验过的 IP 直连（outbound.pinned）：不走环境或系统代理（代理会自己解析域名，绕过 IP 固定）；
        # 不留空闲连接，连接池不区分 SNI，每个请求都独立握手 TLS。
        self.http = http or httpx.AsyncClient(
            follow_redirects=False, trust_env=False, timeout=httpx.Timeout(10.0), limits=httpx.Limits(max_keepalive_connections=0)
        )
        self.allow_private = allow_private
        self.envelope_ttl_seconds = envelope_ttl_seconds

    @property
    def address(self) -> str:
        return self.identity.address

    def is_official(self, target: str) -> bool:
        return target in self.official_addresses

    async def aclose(self) -> None:
        await self.http.aclose()

    async def send(self, target: str, message: ChatMessage, session: UUID) -> Outcome:
        """发出一条消息，返回投递结果。回复由编排身份的消息处理器按「发送方加会话」接收。"""
        body = message.model_dump_json()
        if self.is_official(target):
            if not dispatcher.contains(target):
                LOGGER.warning('官方 uAgent %s 不在本进程，消息 %s 未送出', target, message.msg_id)
                return Outcome.UNREACHABLE
            await dispatch_local_message(sender=self.address, destination=target, schema_digest=SCHEMA_DIGEST, message=body, session_id=session)
            return Outcome.DELIVERED

        _, endpoints = await self.resolver.resolve(target)
        envelope = Envelope(
            version=1,
            sender=self.address,
            target=target,
            session=session,
            schema_digest=SCHEMA_DIGEST,
            protocol_digest=CHAT_PROTOCOL_DIGEST,
            expires=int(time.time() + self.envelope_ttl_seconds),
        )
        envelope.encode_payload(body)
        envelope.sign(self.identity)
        outcomes = set()
        for endpoint in endpoints:
            outcome = await post(self.http, endpoint, envelope.model_dump_json(), allow_private=self.allow_private)
            if outcome is Outcome.DELIVERED:
                return outcome
            LOGGER.warning('外部 uAgent %s 的端点 %s 投递失败：%s', target, endpoint, outcome)
            outcomes.add(outcome)
        # 多个端点都失败时报最能说明问题的那个：对方明确拒收 > 端点不安全 > 连不上（含没有端点）。
        return next((outcome for outcome in (Outcome.REJECTED, Outcome.UNSAFE) if outcome in outcomes), Outcome.UNREACHABLE)
