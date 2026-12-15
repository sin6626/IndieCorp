"""编排服务这一层的限额（R10）：每 IP 每小时签发 6 局、每局 120 次请求、每 IP 每小时 300 次请求、每 IP 每小时 3 次挂牌、20 次网站抓取。

每日推理预算和推理并发在 inference.py。计数都在 SQLite 里，窗口是严格的滑动 1 小时。
"""

import time
from collections.abc import Callable

from indiecorp import config
from indiecorp.db import Database

HOUR = 3600


class LimitExceeded(Exception):
    """超限。`code` 是给网页的稳定错误码。"""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


class Limits:
    def __init__(
        self,
        db: Database,
        *,
        clock: Callable[[], float] = time.time,
        sessions_per_hour: int = config.IP_SESSIONS_PER_HOUR,
        requests_per_session: int = config.SESSION_REQUEST_LIMIT,
        requests_per_hour: int = config.IP_REQUESTS_PER_HOUR,
        listings_per_hour: int = config.IP_LISTINGS_PER_HOUR,
        inspects_per_hour: int = config.IP_INSPECTS_PER_HOUR,
    ):
        self.db = db
        self.clock = clock
        self.sessions_per_hour = sessions_per_hour
        self.requests_per_session = requests_per_session
        self.requests_per_hour = requests_per_hour
        self.listings_per_hour = listings_per_hour
        self.inspects_per_hour = inspects_per_hour

    def _ip_used(self, ip_hash: str, kind: str, now: float) -> int:
        conn = self.db.conn
        conn.execute('DELETE FROM ip_events WHERE ip_hash = ? AND kind = ? AND at <= ?', (ip_hash, kind, now - HOUR))
        return conn.execute('SELECT COUNT(*) FROM ip_events WHERE ip_hash = ? AND kind = ?', (ip_hash, kind)).fetchone()[0]

    def take_session_issue(self, ip_hash: str) -> None:
        """签发会话前调用；本小时已签发 6 次则抛 ip_session_rate。"""
        now = self.clock()
        with self.db.transaction() as conn:
            if self._ip_used(ip_hash, 'session', now) >= self.sessions_per_hour:
                raise LimitExceeded('ip_session_rate')
            conn.execute("INSERT INTO ip_events (ip_hash, kind, at) VALUES (?, 'session', ?)", (ip_hash, now))

    def take_listing(self, ip_hash: str) -> None:
        """提交外部 Agent 挂牌前调用；本小时已提交 3 次则抛 ip_listing_rate。"""
        now = self.clock()
        with self.db.transaction() as conn:
            if self._ip_used(ip_hash, 'listing', now) >= self.listings_per_hour:
                raise LimitExceeded('ip_listing_rate')
            conn.execute("INSERT INTO ip_events (ip_hash, kind, at) VALUES (?, 'listing', ?)", (ip_hash, now))

    def take_inspect(self, ip_hash: str) -> None:
        """POST /api/inspect-url 抓取前调用；本小时已抓 20 次则抛 ip_inspect_rate。失败的抓取也算一次。"""
        now = self.clock()
        with self.db.transaction() as conn:
            if self._ip_used(ip_hash, 'inspect', now) >= self.inspects_per_hour:
                raise LimitExceeded('ip_inspect_rate')
            conn.execute("INSERT INTO ip_events (ip_hash, kind, at) VALUES (?, 'inspect', ?)", (ip_hash, now))

    def take_request(self, session_id: str, ip_hash: str) -> None:
        """每次 uAgent 请求前调用（N09）。两项都有余量才同时扣减，任一超限都不扣。"""
        now = self.clock()
        with self.db.transaction() as conn:
            row = conn.execute('SELECT requests FROM sessions WHERE id = ?', (session_id,)).fetchone()
            if row is None or row[0] >= self.requests_per_session:
                raise LimitExceeded('session_quota')
            if self._ip_used(ip_hash, 'request', now) >= self.requests_per_hour:
                raise LimitExceeded('ip_request_rate')
            conn.execute('UPDATE sessions SET requests = requests + 1 WHERE id = ?', (session_id,))
            conn.execute("INSERT INTO ip_events (ip_hash, kind, at) VALUES (?, 'request', ?)", (ip_hash, now))
