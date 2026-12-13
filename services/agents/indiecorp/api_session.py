"""POST /api/session：签发对局会话（TS 3.6）。令牌是「过期时间戳.HMAC」，签发后 3 小时过期。"""

import hashlib
import hmac
import secrets
from datetime import datetime, timezone

from fastapi import APIRouter, Request

from indiecorp import config
from indiecorp.http import AppContext, client_ip, hash_ip


class SessionError(Exception):
    """令牌无效（session_token）或已过期（session_expired），给网页的稳定错误码。"""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def sign_token(secret: str, session_id: str, expires_at: int) -> str:
    mac = hmac.new(secret.encode(), f'{session_id}.{expires_at}'.encode(), hashlib.sha256).hexdigest()
    return f'{expires_at}.{mac}'


def verify_session(ctx: AppContext, session_id: str, token: str) -> int:
    """校验会话令牌并返回本局种子；N09 的 /api/requests 和事件流用它。"""
    expires, _, _ = token.partition('.')
    if not expires.isdigit() or not hmac.compare_digest(sign_token(ctx.settings.session_secret, session_id, int(expires)), token):
        raise SessionError('session_token')
    if int(expires) <= ctx.limits.clock():
        raise SessionError('session_expired')
    row = ctx.db.conn.execute('SELECT seed FROM sessions WHERE id = ?', (session_id,)).fetchone()
    if row is None:
        raise SessionError('session_token')
    return row[0]


def router(ctx: AppContext) -> APIRouter:
    routes = APIRouter()

    @routes.post('/api/session')
    async def issue(request: Request) -> dict:
        ip_hash = hash_ip(ctx.settings.session_secret, client_ip(request, ctx.settings.client_ip_header))
        ctx.limits.take_session_issue(ip_hash)
        now = ctx.limits.clock()
        session_id = secrets.token_urlsafe(16)
        seed = secrets.randbelow(2**32)
        expires_at = int(now + config.SESSION_TOKEN_TTL_SECONDS)
        ctx.db.conn.execute(
            'INSERT INTO sessions (id, seed, ip_hash, issued_at, expires_at) VALUES (?, ?, ?, ?, ?)',
            (session_id, seed, ip_hash, now, expires_at),
        )
        return {
            'sessionId': session_id,
            'seed': seed,
            'token': sign_token(ctx.settings.session_secret, session_id, expires_at),
            'expiresAt': datetime.fromtimestamp(expires_at, timezone.utc).isoformat(),
            'limits': {
                'requestsPerSession': ctx.limits.requests_per_session,
                'ipRequestsPerHour': ctx.limits.requests_per_hour,
                'ipSessionsPerHour': ctx.limits.sessions_per_hour,
            },
        }

    return routes
