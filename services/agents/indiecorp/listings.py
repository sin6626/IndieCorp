"""外部 Agent 挂牌握手（PRD 11.1、11.2，前端数据契约 4）。

5 步按顺序执行，每步先推 running，再推 pass 或 fail；任一步失败即停，最后推 handshake.done 并写库：
1. 格式：字段规则，地址做 bech32 校验和校验，不发网络请求。
2. 查重：同一地址已上架即失败。
3. 解析地址：用编排身份同一个解析器解析端点，至少一个端点通过出站安全检查。
4. Ping：只含 StartSessionContent 的 ChatMessage，等 10 秒回执；没有回执不算失败，只记「不发回执」。
5. 试面试：岗位相关的固定英文题，25 秒内收到非空 TextContent 才算通过。
"""

import asyncio
import logging
import secrets
import sqlite3
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Literal
from urllib.parse import urlsplit

import bech32
from pydantic import ConfigDict, Field
from uagents_core.identity import is_user_address, is_valid_address

from indiecorp import config
from indiecorp.db import Database
from indiecorp.events import EventHub, Payload
from indiecorp.orchestrator import Orchestrator
from indiecorp.outbound import Outcome, UnsafeEndpoint, pinned

LOGGER = logging.getLogger('indiecorp.listings')
FailReason = Literal['format', 'duplicate', 'unresolvable_or_unsafe', 'timeout', 'empty_reply', 'protocol_incompatible']

#: PRD 7.2 的 9 个岗位，各配 1 道固定英文试面试题（PRD 11.2 第 5 步）。
TRIAL_QUESTIONS = {
    'architect': 'In two sentences, how would you build the first version of a product so it ships this week without painting us into a corner?',
    'designer': 'Which screen would you redesign first for a brand-new SaaS product, and why?',
    'growth': 'Name one growth experiment you would run this week for an early-stage product, and how you would measure it.',
    'success': 'A new paying customer is unhappy after day one. What do you do in the next 24 hours?',
    'legal': 'What is the first compliance risk you would check before a small startup launches, and why?',
    'intern': 'What would you do on your first day to be useful to a five-person startup?',
    'sales': 'How would you land the first business customer for a brand-new product?',
    'data': 'Which single metric would you track first for a new product, and how would you instrument it?',
    'sre': 'The service goes down during launch day. What are your first three actions?',
}

#: 前端数据契约 4 的 timeLimitMs：前两步不联网，没有时限。
TIME_LIMITS_MS: dict[int, int | None] = {
    1: None,
    2: None,
    3: int(config.HANDSHAKE_RESOLVE_SECONDS * 1000),
    4: int(config.HANDSHAKE_ACK_SECONDS * 1000),
    5: int(config.EXTERNAL_WAIT_SECONDS * 1000),
}

#: 投递或等待失败的原因换成契约里的失败原因。
DELIVERY_REASONS: dict[str, FailReason] = {
    Outcome.UNSAFE: 'unresolvable_or_unsafe',
    Outcome.REJECTED: 'protocol_incompatible',
    Outcome.UNREACHABLE: 'timeout',
    'noReply': 'timeout',
    'emptyReply': 'empty_reply',
}


class ListingForm(Payload):
    """POST /api/listings 的请求体。这里只限类型和总长度、去掉首尾空白；字段规则在第 1 步检查，失败要作为握手事件推给页面。"""

    model_config = ConfigDict(str_strip_whitespace=True)

    address: str = Field(max_length=200)
    name: str = Field(max_length=200)
    role: str = Field(max_length=40)
    persona: str = Field(max_length=1000)
    author: str | None = Field(default=None, max_length=200)
    authorLink: str | None = Field(default=None, max_length=500)


class HandshakeStep(Payload):
    step: Literal[1, 2, 3, 4, 5]
    startedAt: str
    finishedAt: str | None
    timeLimitMs: int | None
    result: Literal['running', 'pass', 'fail']
    reason: FailReason | None
    #: 第 4、5 步是否收到 ChatAcknowledgement；其余步骤和 running 时为 null
    ackReceived: bool | None


class HandshakeDone(Payload):
    listed: bool
    verifiedAt: str | None
    #: 第 4 步是否收到回执；没走到第 4 步时为 null
    ackCapable: bool | None


HANDSHAKE_EVENTS = {'handshake.step': HandshakeStep, 'handshake.done': HandshakeDone}


def is_agent_address(address: str) -> bool:
    """uagents_core 的地址规则（agent 前缀、长度）加 bech32 校验和：抄错一位的地址解不出来。

    uAgents 地址是 33 字节压缩公钥，编码后第一个字符恒为 q；PRD 11.1 只收 agent1q 开头的地址。
    """
    if not address.startswith('agent1q') or not is_valid_address(address) or is_user_address(address):
        return False
    prefix, data = bech32.bech32_decode(address)
    return prefix == 'agent' and data is not None


def format_ok(form: ListingForm) -> bool:
    """PRD 11.1 的字段规则。"""
    return (
        is_agent_address(form.address)
        and 1 <= len(form.name) <= 24
        and form.role in TRIAL_QUESTIONS
        and 10 <= len(form.persona) <= 120
        and len(form.author or '') <= 32
        and (not form.authorLink or _https_link(form.authorLink))
    )


def _https_link(link: str) -> bool:
    try:
        return link.startswith('https://') and bool(urlsplit(link).hostname)
    except ValueError:  # 残缺的 IPv6 之类
        return False


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec='milliseconds')


class Failed(Exception):
    def __init__(self, reason: FailReason, ack: bool | None = None):
        super().__init__(reason)
        self.reason = reason
        self.ack = ack


class Handshake:
    def __init__(
        self,
        db: Database,
        events: EventHub,
        orchestrator: Orchestrator,
        *,
        resolve_wait: float = config.HANDSHAKE_RESOLVE_SECONDS,
        ping_wait: float = config.HANDSHAKE_ACK_SECONDS,
        on_listed: Callable[[], None] = lambda: None,
    ):
        self.db = db
        self.events = events
        self.orchestrator = orchestrator
        self.resolve_wait = resolve_wait
        self.ping_wait = ping_wait
        #: 上架写库之后、推 handshake.done 之前调用：作废人才市场缓存，页面收到 done 立刻就能在市场里看到它
        self.on_listed = on_listed

    async def run(self, listing_id: str, form: ListingForm) -> None:
        checks = {1: self._format, 2: self._duplicate, 3: self._resolve, 4: self._ping, 5: self._trial}
        ack_capable: bool | None = None
        for step, check in checks.items():
            started = _now()
            self._step(listing_id, step, started, None, 'running')
            try:
                ack = await check(form)
            except Failed as failure:
                self._fail(listing_id, step, started, failure, ack_capable)
                return
            except Exception:
                # 外部 Agent 的 Almanac 记录、端点和回复都不可信：意外异常也按「无法解析或不安全」收尾，页面总能收到 done。
                LOGGER.exception('挂牌 %s 第 %d 步异常', listing_id, step)
                self._fail(listing_id, step, started, Failed('unresolvable_or_unsafe'), ack_capable)
                return
            ack_capable = ack if step == 4 else ack_capable
            self._step(listing_id, step, started, _now(), 'pass', None, ack)
        self._finish(listing_id, _now(), ack_capable, None, None)

    def _fail(self, listing_id: str, step: int, started: str, failure: Failed, ack_capable: bool | None) -> None:
        self._step(listing_id, step, started, _now(), 'fail', failure.reason, failure.ack)
        self._finish(listing_id, None, ack_capable, step, failure.reason)

    def _step(self, listing_id: str, step: int, started: str, finished: str | None, result: str, reason: FailReason | None = None, ack: bool | None = None) -> None:
        payload = HandshakeStep(step=step, startedAt=started, finishedAt=finished, timeLimitMs=TIME_LIMITS_MS[step], result=result, reason=reason, ackReceived=ack)
        self.events.publish(listing_id, 'handshake.step', payload)

    def _finish(self, listing_id: str, verified_at: str | None, ack_capable: bool | None, failed_step: int | None, reason: str | None) -> None:
        status = 'listed' if verified_at else 'failed'
        ack = None if ack_capable is None else int(ack_capable)
        # 刚通过握手就是在线：上架后 10 分钟内人才市场不再 Ping 它；试面试的回复就是最近一次成功回复。
        online = 'available' if verified_at else None
        try:
            self.db.conn.execute(
                'UPDATE external_listings SET status = ?, verified_at = ?, ack_capable = ?, failed_step = ?, reason = ?, '
                'online_status = ?, checked_at = ?, last_reply_at = ? WHERE listing_id = ?',
                (status, verified_at, ack, failed_step, reason, online, time.time() if verified_at else None, verified_at, listing_id),
            )
        except sqlite3.IntegrityError:
            # 两次挂牌同一地址同时走完握手：唯一索引只放行先上架的那一次。
            verified_at = None
            self.db.conn.execute(
                "UPDATE external_listings SET status = 'failed', ack_capable = ?, failed_step = 2, reason = 'duplicate' WHERE listing_id = ?",
                (ack, listing_id),
            )
        if verified_at:
            self.on_listed()
        self.events.publish(listing_id, 'handshake.done', HandshakeDone(listed=verified_at is not None, verifiedAt=verified_at, ackCapable=ack_capable))

    async def _format(self, form: ListingForm) -> None:
        if not format_ok(form):
            raise Failed('format')

    async def _duplicate(self, form: ListingForm) -> None:
        # 官方员工、复盘官和编排身份本来就在平台上：不能被别人冒名挂成外部员工（否则会走同进程分发、花本项目的推理额度）。
        own = self.orchestrator.transport.is_official(form.address) or form.address == self.orchestrator.address
        # 已下架的地址也不能换个名字重新挂牌（PRD 8.7 下架）。
        taken = self.db.conn.execute("SELECT 1 FROM external_listings WHERE address = ? AND status IN ('listed', 'delisted')", (form.address,)).fetchone()
        if own or taken:
            raise Failed('duplicate')

    async def _resolve(self, form: ListingForm) -> None:
        transport = self.orchestrator.transport
        try:
            _, endpoints = await asyncio.wait_for(transport.resolver.resolve(form.address), self.resolve_wait)
        except Exception as error:  # Almanac 查询的网络错误种类由 uagents 决定，一律按无法解析处理
            raise Failed('unresolvable_or_unsafe') from error
        for endpoint in endpoints:
            try:
                await pinned(endpoint, allow_private=transport.allow_private)
                return
            except (UnsafeEndpoint, OSError):
                continue
        raise Failed('unresolvable_or_unsafe')

    async def _ping(self, form: ListingForm) -> bool:
        outcome, acked = await self.orchestrator.ping(form.address, wait=self.ping_wait)
        if outcome is not Outcome.DELIVERED:
            raise Failed(DELIVERY_REASONS[outcome], False)
        return acked

    async def _trial(self, form: ListingForm) -> bool:
        reply = await self.orchestrator.ask(
            form.address, TRIAL_QUESTIONS[form.role], kind='interview', lang='en', request_id=f'trial_{secrets.token_urlsafe(9)}'
        )
        acked = reply.ack_ms is not None
        if not reply.ok:
            raise Failed(DELIVERY_REASONS.get(reply.reason, 'timeout'), acked)
        return acked


@dataclass(frozen=True)
class ExternalAgent:
    """一个上架过的外部 Agent（已下架的也在，对局里的请求据此按失联处理）。"""

    address: str
    name: str
    role: str
    persona: str
    author: str | None
    author_link: str | None
    verified_at: str
    ack_capable: bool
    online_status: str | None
    checked_at: float | None
    last_reply_at: str | None
    delisted: bool

    @property
    def status(self) -> Literal['available', 'offline', 'unknown']:
        """PRD 11.3：会发回执的看最近一次 Ping；不发回执的只能显示「在线状态未知」。"""
        if not self.ack_capable:
            return 'unknown'
        return 'offline' if self.online_status == 'offline' else 'available'

    def market_entry(self) -> dict:
        return {
            'id': self.address,
            'address': self.address,
            'official': False,
            'hireable': self.status != 'offline',
            'status': self.status,
            'lastReplyAt': self.last_reply_at,
            'name': self.name,
            'role': self.role,
            'persona': self.persona,
            'author': self.author,
            'authorLink': self.author_link,
            'verifiedAt': self.verified_at,
            'ackCapable': self.ack_capable,
        }


_COLUMNS = 'address, name, role, persona, author, author_link, verified_at, ack_capable, online_status, checked_at, last_reply_at, status'


def _agent(row: tuple) -> ExternalAgent:
    *fields, ack_capable, online_status, checked_at, last_reply_at, status = row
    return ExternalAgent(*fields, bool(ack_capable), online_status, checked_at, last_reply_at, status == 'delisted')


class ExternalAgents:
    """上架后的生命周期（PRD 8.7、11.3）：人才市场条目、全服共享的在线状态缓存、最近一次成功回复、下架。

    打开人才市场时，会发回执且状态超过 10 分钟的外部 Agent 在后台 Ping 一次（同一地址同时只有一个检查），
    本次先返回上次的状态，不让页面等 10 秒。市场响应缓存不超过 5 秒，下架和状态变化时立即作废。
    """

    def __init__(
        self,
        db: Database,
        orchestrator: Orchestrator | None,
        *,
        clock: Callable[[], float] = time.time,
        status_ttl: float = config.EXTERNAL_STATUS_TTL_SECONDS,
        market_ttl: float = config.MARKET_CACHE_SECONDS,
        ping_wait: float = config.HANDSHAKE_ACK_SECONDS,
    ):
        self.db = db
        self.orchestrator = orchestrator
        self.clock = clock
        self.status_ttl = status_ttl
        self.market_ttl = market_ttl
        self.ping_wait = ping_wait
        self._market: tuple[float, list[ExternalAgent]] | None = None
        self._checking: set[str] = set()
        self._tasks: set[asyncio.Task] = set()

    def get(self, address: str) -> ExternalAgent | None:
        row = self.db.conn.execute(
            f"SELECT {_COLUMNS} FROM external_listings WHERE address = ? AND status IN ('listed', 'delisted') ORDER BY status = 'listed' DESC LIMIT 1",
            (address,),
        ).fetchone()
        return _agent(row) if row else None

    def market(self) -> list[dict]:
        now = self.clock()
        if self._market is None or now - self._market[0] >= self.market_ttl:
            rows = self.db.conn.execute(f"SELECT {_COLUMNS} FROM external_listings WHERE status = 'listed' ORDER BY verified_at").fetchall()
            self._market = (now, [_agent(row) for row in rows])
        agents = self._market[1]
        for agent in agents:
            if agent.ack_capable and agent.address not in self._checking and (agent.checked_at is None or now - agent.checked_at > self.status_ttl):
                self._check_later(agent.address)
        return [agent.market_entry() for agent in agents]

    def record_contact(self, address: str, *, replied: bool) -> None:
        """外部请求成功（replied=True）或 Ping 收到回执：标为在线，回复的同时刷新最近一次成功回复时间。"""
        reply_at = self._iso() if replied else None
        self.db.conn.execute(
            "UPDATE external_listings SET online_status = 'available', checked_at = ?, last_reply_at = COALESCE(?, last_reply_at) "
            "WHERE address = ? AND status = 'listed'",
            (self.clock(), reply_at, address),
        )
        self.invalidate_market()

    def delist(self, address: str) -> bool:
        cursor = self.db.conn.execute(
            "UPDATE external_listings SET status = 'delisted', delisted_at = ? WHERE address = ? AND status = 'listed'", (self._iso(), address)
        )
        self.invalidate_market()
        return cursor.rowcount > 0

    def invalidate_market(self) -> None:
        """下架、上架和状态变化后立即作废人才市场缓存，下一次读取直接查库。"""
        self._market = None

    def _iso(self) -> str:
        return datetime.fromtimestamp(self.clock(), timezone.utc).isoformat(timespec='milliseconds')

    def _check_later(self, address: str) -> None:
        if self.orchestrator is None:
            return
        self._checking.add(address)
        task = asyncio.create_task(self._check(address))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def _check(self, address: str) -> None:
        try:
            _, acked = await self.orchestrator.ping(address, wait=self.ping_wait)
            self.db.conn.execute(
                "UPDATE external_listings SET online_status = ?, checked_at = ? WHERE address = ? AND status = 'listed'",
                ('available' if acked else 'offline', self.clock(), address),
            )
            self.invalidate_market()
        finally:
            self._checking.discard(address)
