"""抓取一个公开网站的首页做转化率体检（v3-M1）：POST /api/inspect-url 和官方 uAgent 的 ASI:One 直连回复共用。

安全边界（目标地址来自匿名用户）：
- 只认 http、https，不带账号密码；裸域名补成 https。
- 每一跳（最多 2 次跳转）都重新解析 DNS，所有地址都是公网地址才放行，连接直接用校验过的 IP（Host 头和 TLS SNI 仍是原主机名），
  不会在校验和连接之间被重绑定到内网；不走环境代理。
- 流式读取原始字节，压缩的正文自己用 zlib 限长解压：原始字节和解压后的字节都最多 128 KB，满了就断开，压缩炸弹也撑不大内存；
  只接受不压缩和 gzip / deflate，其他编码拒绝。DNS、连接、跳转和读取合计 5 秒。只解析 HTML。
- 地址里有空白或 ASCII 控制字符、端口为 0 都按 invalid_url 拒绝；底层请求的任何地址或网络异常都转成 InspectError，不会冒成 500。
- 解析只用标准库 HTMLParser，丢掉 script、style、noscript 里的内容；提取出的文字都去掉尖括号、压缩空白、截到上限。
  网页内容不可信，进提示词时由调用方放进数据段。
"""

import asyncio
import ipaddress
import re
import socket
import time
import zlib
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit, urlunsplit

import httpx

from indiecorp import config

Resolver = Callable[[str, int], Awaitable[list[str]]]

USER_AGENT = 'IndieCorpSiteAudit/1.0 (+https://indiecorp.pages.dev)'
HTML_TYPES = ('text/html', 'application/xhtml+xml')
#: Content-Encoding -> zlib 的 wbits；47 = 自动识别 gzip 和 zlib 头。不在表里的编码（br、zstd、多层编码）一律拒绝
DECODERS = {'': None, 'identity': None, 'gzip': 47, 'x-gzip': 47, 'deflate': 47}
SKIPPED_TAGS = frozenset({'script', 'style', 'noscript', 'template', 'svg'})
#: 按钮和链接里像行动号召的文字
CTA_WORDS = re.compile(
    r'\b(get started|start|try|sign ?up|join|buy|book|demo|subscribe|download|install|contact|pricing|free|register|order|request|create|launch|upgrade)\b'
    r'|开始|试用|注册|免费|购买|预约|下载|订阅|联系|加入',
    re.IGNORECASE,
)
#: 价格线索：先收带金额、按月计费、免费试用这类强线索，不够 5 条再收导航里的「Pricing」「Free」这类弱线索
PRICING = (
    re.compile(
        r'[$€£¥]\s?\d[\d,]*(?:\.\d+)?(?:\s?/\s?(?:mo|month|yr|year|user|seat))?'
        r'|\d[\d,]*(?:\.\d+)?\s?(?:USD|EUR|GBP)\b'
        r'|\bfree (?:trial|plan|forever|tier)\b|\b\d+[- ]day (?:free )?trial\b|/mo\b|per month|每月|免费试用',
        re.IGNORECASE,
    ),
    re.compile(r'\bpricing\b|\bfree\b|\btrial\b|免费|价格', re.IGNORECASE),
)
TARGET_USERS = re.compile(r'\bfor ((?:[a-z0-9][\w&-]*)(?:[ ,]+(?:and |& )?[a-z0-9][\w&-]*){0,6})', re.IGNORECASE)
TITLE_SEPARATORS = re.compile(r'\s+[|\-–—:·•]\s+')
#: 「for free」「for you」这类不是目标用户
NOT_USERS = frozenset({'free', 'you', 'your', 'everyone', 'less', 'more', 'now', 'today'})


class InspectError(Exception):
    """抓取失败。`code` 是给网页的稳定错误码（invalid_url、fetch_failed、not_html），`detail` 是可以给用户看的简短原因。"""

    def __init__(self, code: str, detail: str):
        super().__init__(f'{code}: {detail}')
        self.code = code
        self.detail = detail


@dataclass(frozen=True)
class SiteInspection:
    url: str
    domain: str
    status_code: int
    ttfb_ms: int
    title: str
    meta_description: str
    og_title: str
    og_description: str
    has_og_image: bool
    h1: str
    headings: tuple[str, ...]
    cta_texts: tuple[str, ...]
    pricing_hints: tuple[str, ...]
    suggested_name: str
    suggested_one_liner: str
    suggested_target_users: str
    #: 不超过 450 字的纯文本摘要，给提示词和网页的 idea.siteBrief 用
    summary: str
    #: 本地模拟推理模式下的确定性假数据，没有联网
    simulated: bool = False

    def to_api(self) -> dict:
        """POST /api/inspect-url 的响应体（contracts/README.md）。"""
        return {
            'url': self.url,
            'domain': self.domain,
            'statusCode': self.status_code,
            'ttfbMs': self.ttfb_ms,
            'title': self.title,
            'h1': self.h1,
            'metaDescription': self.meta_description,
            'ctaTexts': list(self.cta_texts),
            'pricingHints': list(self.pricing_hints),
            'hasOgImage': self.has_og_image,
            'suggestedName': self.suggested_name,
            'suggestedOneLiner': self.suggested_one_liner,
            'suggestedTargetUsers': self.suggested_target_users,
            'siteBrief': self.summary,
            'simulated': self.simulated,
        }


def clean(text: str, limit: int) -> str:
    """去掉尖括号和控制字符、压缩空白，按词截到 `limit` 个字符以内。"""
    text = re.sub(r'[<>\x00-\x08\x0b-\x1f\x7f]', ' ', text)
    text = ' '.join(text.split())
    if len(text) <= limit:
        return text
    cut = text[: limit - 1]
    return (cut.rsplit(' ', 1)[0] if ' ' in cut[limit // 2 :] else cut).rstrip(' ,.;:') + '…'


def normalize_url(raw: str) -> str:
    """补全裸域名并校验形状；不合法抛 invalid_url。不解析 DNS。"""
    raw = raw.strip()
    if not raw or len(raw) > 2048 or any(char.isspace() or ord(char) < 0x20 or ord(char) == 0x7F for char in raw):
        raise InspectError('invalid_url', 'malformed address')
    if '://' not in raw:
        raw = f'https://{raw}'
    try:
        parts = urlsplit(raw)
        hostname, port = parts.hostname, parts.port
    except ValueError:
        raise InspectError('invalid_url', 'malformed address') from None
    if parts.scheme not in ('http', 'https') or not hostname or parts.username is not None or parts.password is not None:
        raise InspectError('invalid_url', 'only public http and https addresses')
    if port == 0:
        raise InspectError('invalid_url', 'malformed address')
    host = hostname.rstrip('.')
    if '.' not in host and ':' not in host:
        raise InspectError('invalid_url', 'not a public address')
    netloc = (f'[{host}]' if ':' in host else host) + (f':{port}' if port else '')
    return urlunsplit((parts.scheme, netloc, parts.path or '/', parts.query, ''))


def is_public(address: str) -> bool:
    ip = ipaddress.ip_address(address)
    if ip.version == 6 and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return ip.is_global and not (ip.is_multicast or ip.is_reserved or ip.is_unspecified)


async def resolve_host(host: str, port: int) -> list[str]:
    infos = await asyncio.get_running_loop().getaddrinfo(host, port, type=socket.SOCK_STREAM)
    return [sockaddr[0] for *_, sockaddr in infos]


async def _pin(url: str, resolve: Resolver) -> tuple[str, dict[str, str], dict[str, str], str]:
    """返回按 IP 直连的地址、Host 头、TLS 扩展和主机名。任一解析结果不是公网地址都按 invalid_url 拒绝。"""
    parts = urlsplit(url)
    host = parts.hostname or ''
    port = parts.port or (443 if parts.scheme == 'https' else 80)
    try:
        addresses = await resolve(host, port)
        public = bool(addresses) and all(is_public(address) for address in addresses)
    except (OSError, ValueError, UnicodeError):
        raise InspectError('fetch_failed', 'address does not resolve') from None
    if not public:
        raise InspectError('invalid_url', 'not a public address')
    bracket = lambda value: f'[{value}]' if ':' in value else value  # noqa: E731
    suffix = f':{parts.port}' if parts.port else ''
    target = urlunsplit(parts._replace(netloc=bracket(addresses[0]) + suffix))
    extensions = {'sni_hostname': host} if parts.scheme == 'https' else {}
    return target, {'host': bracket(host) + suffix}, extensions, host


async def inspect_public_url(
    raw_url: str,
    *,
    timeout: float = config.SITE_INSPECT_TIMEOUT_SECONDS,
    max_bytes: int = config.SITE_INSPECT_MAX_BYTES,
    max_redirects: int = config.SITE_INSPECT_MAX_REDIRECTS,
    transport: httpx.AsyncBaseTransport | None = None,
    resolve: Resolver = resolve_host,
) -> SiteInspection:
    """抓取并解析一个公开网页。失败抛 InspectError；外层任务被取消时照常取消。测试注入 `transport` 和 `resolve`，不联网。"""
    url = normalize_url(raw_url)
    try:
        async with asyncio.timeout(timeout):
            async with httpx.AsyncClient(transport=transport, follow_redirects=False, trust_env=False, timeout=timeout) as client:
                return await _fetch(client, url, max_bytes, max_redirects, resolve)
    except TimeoutError:
        raise InspectError('fetch_failed', 'timeout') from None


async def _fetch(client: httpx.AsyncClient, url: str, max_bytes: int, max_redirects: int, resolve: Resolver) -> SiteInspection:
    for hop in range(max_redirects + 1):
        target, host_header, extensions, host = await _pin(url, resolve)
        started = time.perf_counter()
        headers = {**host_header, 'user-agent': USER_AGENT, 'accept': 'text/html,application/xhtml+xml', 'accept-encoding': 'gzip', 'connection': 'close'}
        try:
            async with client.stream('GET', target, headers=headers, extensions=extensions) as response:
                ttfb_ms = int((time.perf_counter() - started) * 1000)
                if response.is_redirect:
                    location = response.headers.get('location', '')
                    if not location or hop == max_redirects:
                        raise InspectError('fetch_failed', 'too many redirects')
                    url = normalize_url(urljoin(url, location))
                    continue
                if response.status_code >= 400:
                    raise InspectError('fetch_failed', f'HTTP {response.status_code}')
                content_type = response.headers.get('content-type', '').lower()
                if content_type and not content_type.startswith(HTML_TYPES):
                    raise InspectError('not_html', content_type.split(';')[0])
                body = await _read_body(response, max_bytes)
                # 没有 Content-Type 时看开头像不像 HTML
                if not content_type and b'<html' not in bytes(body[:1024]).lower():
                    raise InspectError('not_html', 'unknown content type')
                charset = response.charset_encoding or 'utf-8'
                try:
                    html = body.decode(charset, errors='replace')
                except LookupError:
                    html = body.decode('utf-8', errors='replace')
                return parse_page(html, url=url, domain=host, status_code=response.status_code, ttfb_ms=ttfb_ms)
        except (httpx.InvalidURL, httpx.UnsupportedProtocol, ValueError):
            raise InspectError('invalid_url', 'malformed address') from None
        except (httpx.HTTPError, OSError):
            raise InspectError('fetch_failed', 'connection failed') from None
    raise InspectError('fetch_failed', 'too many redirects')


async def _read_body(response: httpx.Response, max_bytes: int) -> bytes:
    """读正文：原始字节和解压后的字节都不超过 `max_bytes`。httpx 自带的解码不限长，这里只读原始字节、自己限长解压。"""
    encoding = response.headers.get('content-encoding', '').strip().lower()
    if encoding not in DECODERS:
        raise InspectError('fetch_failed', 'unsupported encoding')
    wbits = DECODERS[encoding]
    decoder = zlib.decompressobj(wbits) if wbits else None
    body = bytearray()
    raw = 0
    try:
        async for chunk in response.aiter_raw():
            raw += len(chunk)
            if decoder is None:
                body += chunk[: max_bytes - len(body)]
            else:
                data = chunk
                while data and len(body) < max_bytes and not decoder.eof:
                    body += decoder.decompress(data, max_bytes - len(body))
                    data = decoder.unconsumed_tail
            if len(body) >= max_bytes or raw >= max_bytes or (decoder is not None and decoder.eof):
                break
    except zlib.error:
        raise InspectError('fetch_failed', 'corrupt compressed body') from None
    return bytes(body)


class _PageParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.skip = 0
        self.title: list[str] = []
        self.meta: dict[str, str] = {}
        self.headings: list[tuple[str, list[str]]] = []
        self.actions: list[list[str]] = []
        self.text: list[str] = []
        self._in_title = False
        self._heading: str | None = None
        self._actions = 0
        self._text_size = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in SKIPPED_TAGS:
            self.skip += 1
            return
        # noscript、template 里的 meta、标题和按钮都不算
        if self.skip:
            return
        if tag == 'title':
            self._in_title = True
        elif tag == 'meta':
            values = {key.lower(): value or '' for key, value in attrs}
            key = (values.get('property') or values.get('name') or '').lower()
            if key and key not in self.meta:
                self.meta[key] = values.get('content', '')
        elif tag in ('h1', 'h2', 'h3'):
            self.headings.append((tag, []))
            self._heading = tag
        elif tag in ('a', 'button'):
            self.actions.append([])
            self._actions += 1

    def handle_endtag(self, tag: str) -> None:
        if tag in SKIPPED_TAGS:
            self.skip = max(0, self.skip - 1)
        elif tag == 'title':
            self._in_title = False
        elif tag == self._heading:
            self._heading = None
        elif tag in ('a', 'button'):
            self._actions = max(0, self._actions - 1)

    def handle_data(self, data: str) -> None:
        if self.skip:
            return
        if self._in_title:
            self.title.append(data)
            return
        if self._heading:
            self.headings[-1][1].append(data)
        if self._actions:
            self.actions[-1].append(data)
        if self._text_size < 40_000:
            self.text.append(data)
            self._text_size += len(data)


def _unique(items, limit: int, size: int) -> tuple[str, ...]:
    seen: list[str] = []
    for item in items:
        text = clean(item, size)
        if text and text.lower() not in (value.lower() for value in seen):
            seen.append(text)
        if len(seen) == limit:
            break
    return tuple(seen)


def parse_page(html: str, *, url: str, domain: str, status_code: int, ttfb_ms: int, simulated: bool = False) -> SiteInspection:
    parser = _PageParser()
    parser.feed(html)
    parser.close()
    meta = parser.meta
    title = clean(''.join(parser.title), 120)
    description = clean(meta.get('description', ''), 240)
    og_title = clean(meta.get('og:title', ''), 120)
    og_description = clean(meta.get('og:description', ''), 240)
    h1 = next((clean(' '.join(parts), 140) for tag, parts in parser.headings if tag == 'h1' and clean(' '.join(parts), 140)), '')
    headings = _unique((' '.join(parts) for tag, parts in parser.headings if tag in ('h2', 'h3')), 5, 120)
    ctas = _unique((' '.join(parts) for parts in parser.actions if CTA_WORDS.search(' '.join(parts)) and len(clean(' '.join(parts), 200)) <= 40), 6, 40)
    text = clean(' '.join(parser.text), 40_000)
    pricing = _unique((text[max(0, match.start() - 20) : match.end() + 20] for pattern in PRICING for match in pattern.finditer(text)), 5, 60)

    host = domain.removeprefix('www.')
    name = clean(meta.get('og:site_name', '') or TITLE_SEPARATORS.split(title or og_title)[0] or host.split('.')[0].capitalize(), 40)
    one_liner = clean(og_description or description or h1 or title, 200)
    if len(one_liner) < 10:
        one_liner = clean(f'{name}: {h1 or title or host}', 200)
    if len(one_liner) < 10:
        one_liner = f'{name}, the product at {host}'[:200]
    found = next(
        (
            match.group(1)
            for source in (one_liner, h1, description, *headings)
            for match in TARGET_USERS.finditer(source)
            if match.group(1).split()[0].lower() not in NOT_USERS
        ),
        '',
    )
    summary_parts = [
        ('Site', host),
        ('Title', title),
        ('H1', h1),
        ('Description', description or og_description),
        ('Sections', '; '.join(headings[:3])),
        ('CTAs', '; '.join(ctas)),
        ('Pricing hints', '; '.join(pricing)),
    ]
    summary = clean(' | '.join(f'{label}: {value}' for label, value in summary_parts if value), 450)
    return SiteInspection(
        url=url,
        domain=domain,
        status_code=status_code,
        ttfb_ms=ttfb_ms,
        title=title,
        meta_description=description,
        og_title=og_title,
        og_description=og_description,
        has_og_image=bool(meta.get('og:image', '').strip()),
        h1=h1,
        headings=headings,
        cta_texts=ctas,
        pricing_hints=pricing,
        suggested_name=name,
        suggested_one_liner=one_liner,
        suggested_target_users=clean(found, 80),
        summary=summary,
        simulated=simulated,
    )


SIMULATED_PAGE = """<html><head><title>{name} | Local simulation</title>
<meta name="description" content="{name} helps small teams ship faster. Local simulated page, nothing was fetched.">
</head><body><h1>{name} for indie developers</h1><h2>Why {name}</h2><a href="/signup">Start free trial</a>
<p>Plans from $9/mo.</p></body></html>"""


async def simulated_inspection(raw_url: str, **_kwargs) -> SiteInspection:
    """本地模拟推理模式：只校验地址形状，不解析 DNS、不联网，按域名生成确定性的假页面。"""
    url = normalize_url(raw_url)
    domain = urlsplit(url).hostname or ''
    name = domain.removeprefix('www.').split('.')[0].capitalize() or 'Site'
    return parse_page(SIMULATED_PAGE.format(name=name), url=url, domain=domain, status_code=200, ttfb_ms=0, simulated=True)


Inspector = Callable[[str], Awaitable[SiteInspection]]


def site_inspector(local_sim: bool, *, timeout: float = config.SITE_INSPECT_TIMEOUT_SECONDS) -> Inspector:
    """按运行模式选抓取实现：本地模拟推理不联网。"""
    if local_sim:
        return simulated_inspection

    async def inspect(raw_url: str) -> SiteInspection:
        return await inspect_public_url(raw_url, timeout=timeout)

    return inspect
