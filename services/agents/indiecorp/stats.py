"""PRD 14.2 明星 Agent 雇佣榜的累计雇佣次数。

一个 uAgent 作为在职员工，在多少个对局会话里至少成功回复过 1 条：只算立场、资产、私聊和离职信，面试、复盘官、
失联重试和挂牌握手都不算；失败、超时、被拒的请求没有回复，也不算。官方和外部 uAgent 都按地址记，同一会话只记 1 次。
"""

from indiecorp.db import Database

#: 只有在职员工才会收到的请求
EMPLOYEE_KINDS = frozenset({'stance', 'asset', 'chat', 'resignation'})


def record_reply(db: Database, address: str, session_id: str, kind: str) -> None:
    """请求成功收到回复时调用；同一会话同一地址重复调用不加数。"""
    if kind in EMPLOYEE_KINDS:
        db.conn.execute('INSERT OR IGNORE INTO hires (address, session_id) VALUES (?, ?)', (address, session_id))


def hire_counts(db: Database) -> dict[str, int]:
    """地址 → 累计雇佣次数；没有记录的地址不在里面（按 0 处理）。"""
    return dict(db.conn.execute('SELECT address, COUNT(*) FROM hires GROUP BY address').fetchall())
