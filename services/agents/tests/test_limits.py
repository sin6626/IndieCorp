"""N08 验收 1：三类限额的拒绝分支与稳定错误码；SQLite 预算计数与审计落库。"""

import json
import logging

import pytest

from indiecorp.db import AuditHandler, Database, SqliteCounterStore, last_reply_at
from indiecorp.limits import HOUR, LimitExceeded, Limits


class Clock:
    def __init__(self):
        self.now = 1_800_000_000.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def db(tmp_path):
    database = Database(tmp_path / 'indiecorp.sqlite3')
    yield database
    database.close()


def add_session(db: Database, session_id: str) -> None:
    db.conn.execute("INSERT INTO sessions (id, seed, ip_hash, issued_at, expires_at) VALUES (?, 1, 'h', 0, 0)", (session_id,))


def rejected(code: str):
    return pytest.raises(LimitExceeded, match=f'^{code}$')


def test_database_uses_wal(db):
    assert db.conn.execute('PRAGMA journal_mode').fetchone()[0] == 'wal'


def test_seventh_session_in_an_hour_is_rejected_then_allowed_after_the_window(db):
    clock = Clock()
    limits = Limits(db, clock=clock)
    for _ in range(6):
        limits.take_session_issue('ip-a')
    with rejected('ip_session_rate'):
        limits.take_session_issue('ip-a')
    limits.take_session_issue('ip-b')
    clock.now += HOUR
    limits.take_session_issue('ip-a')


def test_121st_request_in_a_session_is_rejected_without_spending_ip_quota(db):
    limits = Limits(db, clock=Clock())
    add_session(db, 's1')
    for _ in range(120):
        limits.take_request('s1', 'ip-a')
    with rejected('session_quota'):
        limits.take_request('s1', 'ip-a')
    assert db.conn.execute("SELECT COUNT(*) FROM ip_events WHERE kind = 'request'").fetchone()[0] == 120
    with rejected('session_quota'):
        limits.take_request('missing', 'ip-a')


def test_301st_request_from_one_ip_is_rejected_across_sessions(db):
    clock = Clock()
    limits = Limits(db, clock=clock)
    for session in ('s1', 's2', 's3'):
        add_session(db, session)
    for n in range(300):
        limits.take_request(('s1', 's2', 's3')[n // 100], 'ip-a')
    add_session(db, 's4')
    with rejected('ip_request_rate'):
        limits.take_request('s4', 'ip-a')
    assert db.conn.execute("SELECT requests FROM sessions WHERE id = 's4'").fetchone()[0] == 0, '被拒的请求不扣单局额度'
    limits.take_request('s4', 'ip-b')
    clock.now += HOUR
    limits.take_request('s4', 'ip-a')


def test_daily_budget_store_is_atomic_per_key(db):
    store = SqliteCounterStore(db)
    assert [store.take('asi1:2026-12-13', 2) for _ in range(3)] == [True, True, False]
    assert store.take('asi1:2026-12-14', 2) and not store.take('cloudflare:2026-12-13', 0)
    assert db.budget_used('asi1:2026-12-13') == 2 and db.budget_used('cloudflare:2026-12-13') == 0


def test_audit_log_lines_are_stored_and_feed_last_reply_time(db):
    logger = logging.getLogger('indiecorp.audit')
    handler = AuditHandler(db)
    logger.addHandler(handler)
    previous = logger.level
    logger.setLevel(logging.INFO)
    try:
        logger.info(json.dumps({'event': 'sent', 'requestId': 'r1', 'target': 'agent1qblaze', 'messageId': 'm1'}))
        logger.info(json.dumps({'event': 'reply', 'requestId': 'r1', 'target': 'agent1qblaze', 'messageId': 'm1', 'status': 'failed'}))
        assert last_reply_at(db, 'agent1qblaze') is None, '失败回复不算成功'
        logger.info(json.dumps({'event': 'reply', 'requestId': 'r2', 'target': 'agent1qblaze', 'messageId': 'm2', 'status': 'ok'}))
    finally:
        logger.removeHandler(handler)
        logger.setLevel(previous)
    rows = db.conn.execute('SELECT event, request_id, message_id FROM message_audit ORDER BY rowid').fetchall()
    assert rows == [('sent', 'r1', 'm1'), ('reply', 'r1', 'm1'), ('reply', 'r2', 'm2')]
    assert last_reply_at(db, 'agent1qblaze') is not None
