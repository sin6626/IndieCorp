"""SQLite（WAL）持久化（TS 3.7）：对局会话、单局与每 IP 计数、每日预算计数、消息审计、外部 Agent 挂牌、雇佣次数。

只存 IP 的哈希值，任何表都没有原始 IP 列。调用都很短，直接在事件循环里同步执行。
"""

import json
import logging
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    seed INTEGER NOT NULL,
    ip_hash TEXT NOT NULL,
    issued_at REAL NOT NULL,
    expires_at REAL NOT NULL,
    requests INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS ip_events (
    ip_hash TEXT NOT NULL,
    kind TEXT NOT NULL,
    at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS ip_events_window ON ip_events (ip_hash, kind, at);
CREATE TABLE IF NOT EXISTS daily_budget (
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS message_audit (
    at REAL NOT NULL,
    event TEXT NOT NULL,
    request_id TEXT,
    message_id TEXT,
    target TEXT,
    status TEXT,
    detail TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS message_audit_replies ON message_audit (event, target, at);
CREATE TABLE IF NOT EXISTS external_listings (
    listing_id TEXT PRIMARY KEY,
    address TEXT NOT NULL,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    persona TEXT NOT NULL,
    author TEXT,
    author_link TEXT,
    ip_hash TEXT NOT NULL,
    status TEXT NOT NULL,
    failed_step INTEGER,
    reason TEXT,
    ack_capable INTEGER,
    created_at REAL NOT NULL,
    verified_at TEXT,
    online_status TEXT,
    checked_at REAL,
    last_reply_at TEXT,
    delisted_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS external_listings_listed ON external_listings (address) WHERE status = 'listed';
-- PRD 14.2：每个 uAgent（按地址）在哪些对局会话里作为在职员工成功回复过，同一会话只记 1 行
CREATE TABLE IF NOT EXISTS hires (
    address TEXT NOT NULL,
    session_id TEXT NOT NULL,
    PRIMARY KEY (address, session_id)
) WITHOUT ROWID;
"""


#: N21 追加的 external_listings 列：上架后的在线状态缓存、最近一次成功回复、下架时间。
LISTING_COLUMNS = {'online_status': 'TEXT', 'checked_at': 'REAL', 'last_reply_at': 'TEXT', 'delisted_at': 'TEXT'}


class Database:
    def __init__(self, path: Path | str):
        if str(path) != ':memory:':
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(path, isolation_level=None, check_same_thread=False)
        self.conn.execute('PRAGMA journal_mode=WAL')
        self.conn.execute('PRAGMA synchronous=NORMAL')
        self.conn.execute('PRAGMA busy_timeout=5000')
        self.conn.executescript(SCHEMA)
        self._add_missing_columns()

    def _add_missing_columns(self) -> None:
        """N20 建的库没有 N21 的在线状态列：补上，已有数据不动。"""
        present = {row[1] for row in self.conn.execute('PRAGMA table_info(external_listings)')}
        for column, kind in LISTING_COLUMNS.items():
            if column not in present:
                self.conn.execute(f'ALTER TABLE external_listings ADD COLUMN {column} {kind}')

    def close(self) -> None:
        self.conn.close()

    def budget_used(self, key: str) -> int:
        row = self.conn.execute('SELECT count FROM daily_budget WHERE key = ?', (key,)).fetchone()
        return row[0] if row else 0

    @contextmanager
    def transaction(self) -> Iterator[sqlite3.Connection]:
        """BEGIN IMMEDIATE：先拿写锁，计数的「先查后加」不会被别的连接插进来。"""
        self.conn.execute('BEGIN IMMEDIATE')
        try:
            yield self.conn
        except BaseException:
            self.conn.execute('ROLLBACK')
            raise
        self.conn.execute('COMMIT')


class SqliteCounterStore:
    """N06 inference.CounterStore 的 SQLite 实现：每日预算计数。"""

    def __init__(self, db: Database):
        self.db = db

    def take(self, key: str, limit: int) -> bool:
        if limit <= 0:
            return False
        cursor = self.db.conn.execute(
            'INSERT INTO daily_budget (key, count) VALUES (?, 1) ON CONFLICT (key) DO UPDATE SET count = count + 1 WHERE count < ?',
            (key, limit),
        )
        return cursor.rowcount == 1


class AuditHandler(logging.Handler):
    """把 indiecorp.audit 的 JSON 审计日志同时写进 message_audit 表。"""

    def __init__(self, db: Database):
        super().__init__(logging.INFO)
        self.db = db

    def emit(self, record: logging.LogRecord) -> None:
        try:
            entry = json.loads(record.getMessage())
            self.db.conn.execute(
                'INSERT INTO message_audit (at, event, request_id, message_id, target, status, detail) VALUES (?, ?, ?, ?, ?, ?, ?)',
                (
                    record.created,
                    entry['event'],
                    entry.get('requestId'),
                    entry.get('messageId'),
                    entry.get('target') or entry.get('sender'),
                    entry.get('status'),
                    record.getMessage(),
                ),
            )
        except Exception:
            self.handleError(record)


def last_reply_at(db: Database, address: str) -> float | None:
    row = db.conn.execute("SELECT MAX(at) FROM message_audit WHERE event = 'reply' AND status = 'ok' AND target = ?", (address,)).fetchone()
    return row[0]
