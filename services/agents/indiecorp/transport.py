"""编排身份的出站传输（TS 3.2 第 3 条）：一个发送函数，两种传输。

- 官方 uAgent：只走同进程分发，用调用方给的会话，不签信封、不走 HTTP、不查 Almanac。
  目标不在本进程（INDICORP_OFFICIAL_AGENTS=off）时消息丢弃，由编排服务的等待时限判失败，绝不发往公网。
- 外部 uAgent：自建 httpx 出站，不跟随重定向；先解析端点，只允许 https 且解析出的 IP 全是公网地址（R11）。
"""

import asyncio
import ipaddress
import logging
import socket
import time
from collections.abc import Iterable
from urllib.parse import urlsplit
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

LOGGER = logging.getLogger('indiecorp.transport')
CHAT_PROTOCOL_DIGEST = Protocol(spec=chat_protocol_spec).digest
SCHEMA_DIGEST = Model.build_schema_digest(ChatMessage)


class UnsafeEndpoint(ValueError):
    """端点不是公网 https，或解析出环回、私网、链路本地等非公网地址。"""


async def check_endpoint(url: str, *, allow_private: bool) -> None:
    if allow_private:
        return
    parts = urlsplit(url)
    if parts.scheme != 'https' or not parts.hostname:
        raise UnsafeEndpoint(f'只连接公网 https 端点：{url}')
    infos = await asyncio.get_running_loop().getaddrinfo(parts.hostname, parts.port or 443, type=socket.SOCK_STREAM)
    for *_, sockaddr in infos:
        address = ipaddress.ip_address(sockaddr[0])
        if not address.is_global:
            raise UnsafeEndpoint(f'{parts.hostname} 解析到非公网地址 {address}')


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
        self.http = http or httpx.AsyncClient(follow_redirects=False, timeout=httpx.Timeout(10.0))
        self.allow_private = allow_private
        self.envelope_ttl_seconds = envelope_ttl_seconds

    @property
    def address(self) -> str:
        return self.identity.address

    def is_official(self, target: str) -> bool:
        return target in self.official_addresses

    async def aclose(self) -> None:
        await self.http.aclose()

    async def send(self, target: str, message: ChatMessage, session: UUID) -> bool:
        """发出一条消息，返回是否送达对方的入口。回复由编排身份的消息处理器按「发送方加会话」接收。"""
        body = message.model_dump_json()
        if self.is_official(target):
            if not dispatcher.contains(target):
                LOGGER.warning('官方 uAgent %s 不在本进程，消息 %s 未送出', target, message.msg_id)
                return False
            await dispatch_local_message(sender=self.address, destination=target, schema_digest=SCHEMA_DIGEST, message=body, session_id=session)
            return True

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
        for endpoint in endpoints:
            try:
                await check_endpoint(endpoint, allow_private=self.allow_private)
                response = await self.http.post(endpoint, content=envelope.model_dump_json(), headers={'content-type': 'application/json'})
            except (UnsafeEndpoint, httpx.HTTPError, OSError) as error:
                LOGGER.warning('外部 uAgent %s 的端点 %s 不可用：%s', target, endpoint, error)
                continue
            if response.status_code == 200:
                return True
            LOGGER.warning('外部 uAgent %s 的端点 %s 返回 HTTP %s', target, endpoint, response.status_code)
        return False
