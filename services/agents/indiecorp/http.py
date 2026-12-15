"""HTTP 横切规则（TS 3.6）：路由依赖、真实客户端 IP、IP 哈希、访问日志、请求体上限。应用在 main.create_app 里组装。"""

import hashlib
import hmac
import ipaddress
import logging
import re
import time
from dataclasses import dataclass, field
from functools import cached_property

from fastapi import Request
from fastapi.responses import JSONResponse

from indiecorp import config
from indiecorp.config import Settings
from indiecorp.db import Database
from indiecorp.events import EventHub
from indiecorp.inference import InferenceClient
from indiecorp.limits import Limits
from indiecorp.listings import ExternalAgents
from indiecorp.orchestrator import Orchestrator
from indiecorp.site_inspect import Inspector, site_inspector

SSE_PATH = re.compile(r'^/api/sessions/[^/?]+/events')
LISTING_EVENTS_PATH = re.compile(r'^/api/listings/[^/?]+/events')


@dataclass
class AppContext:
    """路由只通过它拿依赖；测试可以不起 Bureau，直接组一个。"""

    settings: Settings
    db: Database
    limits: Limits
    inference: InferenceClient
    #: 官方身份 id -> 由种子推出的 agent1q 地址，按 PRD 7.2 顺序，最后是复盘官
    official_addresses: dict[str, str]
    #: 不起 Bureau 的测试可以不给编排身份；/api/requests 和 /api/listings 需要它
    orchestrator: Orchestrator | None = None
    events: EventHub = field(default_factory=EventHub)
    #: 挂牌握手事件流，键是 listingId
    listing_events: EventHub = field(default_factory=EventHub)

    @cached_property
    def site_inspector(self) -> Inspector:
        """POST /api/inspect-url 的抓取实现；本地模拟推理不联网。测试可以直接赋值换成假的。"""
        return site_inspector(self.settings.local_sim.enabled)

    @cached_property
    def externals(self) -> ExternalAgents:
        """上架外部 Agent 的人才市场条目、在线状态缓存和下架；全服只有这一份。"""
        return ExternalAgents(self.db, self.orchestrator, clock=self.limits.clock)


def client_ip(request: Request, header: str) -> str:
    """只认部署平台写的转发头，取所有同名头行展开后最右一个非空项，即平台代理最后追加的地址。

    客户端可以自己带一行或多行同名头，但平台代理总是在最后追加，所以只有最右一项可信。没有转发头时用对端地址（本机开发）。
    """
    hops = [hop.strip() for line in request.headers.getlist(header) for hop in line.split(',') if hop.strip()]
    for candidate in (hops[-1] if hops else '', request.client.host if request.client else ''):
        try:
            return ipaddress.ip_address(candidate).compressed
        except ValueError:
            continue
    return 'unknown'


def hash_ip(secret: str, ip: str) -> str:
    """库里只存这个值：加密钥的 HMAC-SHA256，看不出原始 IP。"""
    return hmac.new(secret.encode(), f'ip:{ip}'.encode(), hashlib.sha256).hexdigest()


ACCESS = logging.getLogger('indiecorp.access')


def loggable_path(path: str, query: bytes) -> str:
    """访问日志里的路径：/api/sessions/:id/events 一律不带查询串，令牌不进日志（裁决 (5)）；
    listingId 本身就是读挂牌事件流的凭据，路径里的它也抹掉。"""
    if LISTING_EVENTS_PATH.match(path):
        return '/api/listings/:id/events'
    if not query or SSE_PATH.match(path):
        return path
    return f'{path}?{query.decode("latin-1")}'


class AccessLog:
    """编排服务自己的访问日志中间件，不记客户端 IP。

    不用 uvicorn 的 access 日志：Bureau 内部的 uvicorn 会把全局 uvicorn.access 级别改成 warning，而且没法按路径抹掉查询串。
    """

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http':
            return await self.app(scope, receive, send)
        started = time.perf_counter()
        status = 500

        async def capture(message):
            nonlocal status
            if message['type'] == 'http.response.start':
                status = message['status']
            await send(message)

        try:
            await self.app(scope, receive, capture)
        finally:
            path = loggable_path(scope['path'], scope.get('query_string', b''))
            ACCESS.info('%s %s %d %dms', scope['method'], path, status, (time.perf_counter() - started) * 1000)


class BodyLimit:
    """公网请求体上限 `API_BODY_MAX_BYTES`：超过就 413，不把不可信的字节读进内存。

    带 `Content-Length` 的先看声明值，不是非负整数就 400，超限直接 413、正文一个字节也不读；
    分块上传没有这个头，就边读边数，超限立刻停。没超限的正文读完后原样交给应用，之后的 receive（断开通知）照常转发。
    在应用里抛异常行不通：FastAPI 会把读正文时的任何异常改成 400。
    """

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http':
            return await self.app(scope, receive, send)
        declared = {value for name, value in scope['headers'] if name == b'content-length'}
        if len(declared) > 1 or any(not value.isdigit() for value in declared):
            return await JSONResponse({'error': 'bad_request'}, status_code=400)(scope, receive, send)
        if declared and int(declared.pop()) > config.API_BODY_MAX_BYTES:
            return await JSONResponse({'error': 'payload_too_large'}, status_code=413)(scope, receive, send)
        chunks, size = [], 0
        while True:
            message = await receive()
            if message['type'] != 'http.request':  # 客户端在传完正文前断开
                return
            chunks.append(message.get('body', b''))
            size += len(chunks[-1])
            if size > config.API_BODY_MAX_BYTES:
                return await JSONResponse({'error': 'payload_too_large'}, status_code=413)(scope, receive, send)
            if not message.get('more_body', False):
                break
        buffered = {'type': 'http.request', 'body': b''.join(chunks), 'more_body': False}

        async def replay():
            nonlocal buffered
            if buffered is None:
                return await receive()
            message, buffered = buffered, None
            return message

        await self.app(scope, replay, send)
