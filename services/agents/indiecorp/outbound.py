"""对外部 uAgent 端点的出站安全（PRD 8.5，TS 3.7，R11）。

- 只连公网 https：解析一次 DNS，所有地址都是公网地址才放行；连接直接用校验过的 IP（Host 头和 TLS SNI 仍是原主机名），
  不会在校验和连接之间被 DNS 重绑定到内网。
- 不跟随重定向：3xx 视为不安全。
- 只看状态码，响应体一个字节也不读；整次投递有总时限，无限长的响应体或挂着不回的端点都不会占住内存和握手。
- 本地开发（INDICORP_ALLOW_PRIVATE_ENDPOINTS=1，只在 development 生效）连本机测试 Agent 时不做这两项检查。
"""

import asyncio
import ipaddress
import socket
from enum import StrEnum
from urllib.parse import urlsplit, urlunsplit

import httpx

from indiecorp import config


class Outcome(StrEnum):
    DELIVERED = 'delivered'
    #: 不是公网 https、解析到非公网地址，或返回重定向
    UNSAFE = 'unsafe'
    #: 端点 4xx：不是 uAgents 入口，或不收这个地址、这种消息
    REJECTED = 'rejected'
    #: 连不上、超时或 5xx
    UNREACHABLE = 'unreachable'


class UnsafeEndpoint(ValueError):
    """端点不是公网 https，或解析出环回、私网、链路本地等非公网地址。"""


async def pinned(url: str, *, allow_private: bool) -> tuple[str, dict[str, str], dict[str, str]]:
    """返回实际要请求的 URL、额外请求头和 httpx 扩展。生产环境 URL 里的主机名换成校验过的 IP。

    端点来自外部 Agent 的 Almanac 记录，畸形的地址（越界端口、残缺的 IPv6、带账号密码）一律按不安全处理。
    固定 IP 的请求带 `Connection: close`：同一个公网 IP 上可能托管着别人的域名（PaaS、CDN），
    连接池只按「协议、IP、端口」复用连接，不看 SNI，绝不能让下一个域名复用这条 TLS 连接。
    """
    if allow_private:
        return url, {}, {}
    try:
        parts = urlsplit(url)
        hostname, port = parts.hostname, parts.port
    except ValueError as error:
        raise UnsafeEndpoint(f'端点地址无法解析：{url!r}') from error
    if parts.scheme != 'https' or not hostname or parts.username is not None or parts.password is not None:
        raise UnsafeEndpoint(f'只连接公网 https 端点：{url!r}')
    try:
        infos = await asyncio.get_running_loop().getaddrinfo(hostname, port or 443, type=socket.SOCK_STREAM)
        addresses = [ipaddress.ip_address(sockaddr[0]) for *_, sockaddr in infos]
    except ValueError as error:  # 主机名编码不合法（UnicodeError）或解析出带作用域的 IPv6
        raise UnsafeEndpoint(f'{hostname} 无法解析成地址') from error
    for address in addresses:
        if not address.is_global:
            raise UnsafeEndpoint(f'{hostname} 解析到非公网地址 {address}')
    if not addresses:
        raise UnsafeEndpoint(f'{hostname} 没有解析结果')
    suffix = f':{port}' if port else ''
    target = urlunsplit(parts._replace(netloc=_bracket(str(addresses[0])) + suffix))
    return target, {'host': _bracket(hostname) + suffix, 'connection': 'close'}, {'sni_hostname': hostname}


def _bracket(host: str) -> str:
    """IPv6 字面量在 URL 和 Host 头里要加方括号。"""
    return f'[{host}]' if ':' in host else host


async def post(http: httpx.AsyncClient, url: str, body: str, *, allow_private: bool) -> Outcome:
    """把一个已签名的信封投递到端点。`http` 必须 follow_redirects=False。

    httpx 的超时只管单次读写的间隔，对端每隔几秒滴一个字节就永远不会超时，所以整次投递另有 `OUTBOUND_TOTAL_SECONDS` 总时限，
    超时按连不上处理。拿到响应头就离开 `stream`，连接随即断开，响应体不读。
    """
    try:
        async with asyncio.timeout(config.OUTBOUND_TOTAL_SECONDS):
            try:
                target, headers, extensions = await pinned(url, allow_private=allow_private)
            except (UnsafeEndpoint, OSError):
                return Outcome.UNSAFE
            async with http.stream('POST', target, content=body, headers={'content-type': 'application/json', **headers}, extensions=extensions) as response:
                status = response.status_code
    except TimeoutError:
        return Outcome.UNREACHABLE
    except (httpx.InvalidURL, httpx.UnsupportedProtocol):
        return Outcome.UNSAFE
    except (httpx.HTTPError, OSError):
        return Outcome.UNREACHABLE
    if 300 <= status < 400:
        return Outcome.UNSAFE
    if 400 <= status < 500:
        return Outcome.REJECTED
    return Outcome.DELIVERED if 200 <= status < 300 else Outcome.UNREACHABLE
