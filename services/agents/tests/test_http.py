"""N08 验收 2、3、5：真实 IP 与签发额度、会话令牌、CORS 白名单、库里没有原始 IP、访问日志脱敏、/api/health 与 /api/market。"""

import asyncio
import json
import logging
import secrets
from pathlib import Path

import httpx
import pytest
from starlette.requests import Request
from uagents_core.identity import Identity

from indiecorp import IDENTITIES, OFFICIAL_AGENTS, config, seed_env_key
from indiecorp.api_session import SessionError, sign_token, verify_session
from indiecorp.bureau import official_addresses
from indiecorp.config import load_settings
from indiecorp.db import AuditHandler, Database
from indiecorp.http import AppContext, client_ip, hash_ip
from indiecorp.inference import InferenceClient
from indiecorp.limits import LimitExceeded, Limits
from indiecorp.main import create_app

ALLOWED = 'https://indiecorp.pages.dev'
IP_A, IP_B = '203.0.113.7', '198.51.100.9'


class Clock:
    def __init__(self):
        self.now = 1_800_000_000.0

    def __call__(self) -> float:
        return self.now


class Client:
    """同步调用 ASGI 应用：每次请求一个新的 httpx.AsyncClient，不经过网络。"""

    def __init__(self, ctx: AppContext):
        self.ctx = ctx
        self.app = create_app(ctx)

    def request(self, method: str, url: str, **kwargs) -> httpx.Response:
        async def send() -> httpx.Response:
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url='http://testserver') as client:
                return await client.request(method, url, **kwargs)

        return asyncio.run(send())

    def get(self, url: str, **kwargs) -> httpx.Response:
        return self.request('GET', url, **kwargs)

    def post(self, url: str, **kwargs) -> httpx.Response:
        return self.request('POST', url, **kwargs)

    def options(self, url: str, **kwargs) -> httpx.Response:
        return self.request('OPTIONS', url, **kwargs)


@pytest.fixture
def app(tmp_path):
    seeds = {seed_env_key(identity): secrets.token_hex(24) for identity in IDENTITIES}
    settings = load_settings({**seeds, 'INDICORP_WEB_ORIGINS': f'{ALLOWED},http://localhost:5173', 'INDICORP_CLIENT_IP_HEADER': 'X-Real-Client-IP'})
    db = Database(tmp_path / 'indiecorp.sqlite3')
    yield Client(AppContext(settings, db, Limits(db, clock=Clock()), InferenceClient(settings), official_addresses(settings)))
    db.close()


def issue(client, ip: str):
    return client.post('/api/session', headers={'X-Real-Client-IP': ip})


def test_two_forwarded_ips_do_not_share_the_session_quota(app):
    for _ in range(6):
        assert issue(app, IP_A).status_code == 200
    seventh = issue(app, IP_A)
    assert (seventh.status_code, seventh.json()) == (429, {'error': 'ip_session_rate'})
    assert issue(app, IP_B).status_code == 200


def test_rightmost_forwarded_hop_is_the_client_and_spoofed_prefixes_do_not_help(app):
    for n in range(6):
        assert issue(app, f'10.0.0.{n}, {IP_A}').status_code == 200, '只有最右一跳（平台追加）算数'
    assert issue(app, f'10.9.9.9, {IP_A}').json() == {'error': 'ip_session_rate'}


def test_repeated_forwarded_header_lines_cannot_spoof_the_session_quota(app):
    """客户端自带一行伪造的同名头，平台代理再追加一行真实地址：只有最后一行的最右一项算数。"""
    for n in range(6):
        headers = [('X-Real-Client-IP', f'1.2.3.{n}'), ('X-Real-Client-IP', f'10.0.0.{n}, {IP_A}')]
        assert app.post('/api/session', headers=headers).status_code == 200
    spoofed = app.post('/api/session', headers=[('X-Real-Client-IP', IP_B), ('X-Real-Client-IP', IP_A)])
    assert (spoofed.status_code, spoofed.json()) == (429, {'error': 'ip_session_rate'})
    trailing_empty = app.post('/api/session', headers=[('X-Real-Client-IP', '9.9.9.9'), ('X-Real-Client-IP', f'{IP_A}, , ')])
    assert trailing_empty.json() == {'error': 'ip_session_rate'}, '末尾的空逗号项不算一跳'
    assert app.post('/api/session', headers=[('X-Real-Client-IP', IP_A), ('X-Real-Client-IP', IP_B)]).status_code == 200


def request_with(*lines: str) -> Request:
    headers = [(b'x-real-client-ip', line.encode()) for line in lines]
    return Request({'type': 'http', 'method': 'POST', 'path': '/api/requests', 'headers': headers, 'client': ('127.0.0.1', 50000)})


def test_client_ip_takes_the_last_non_empty_hop_across_header_lines():
    header = 'x-real-client-ip'
    assert client_ip(request_with('1.2.3.4', f'{IP_A}'), header) == IP_A
    assert client_ip(request_with('1.2.3.4, 5.6.7.8', f'10.0.0.1,{IP_B} ,, '), header) == IP_B
    assert client_ip(request_with('1.2.3.4', ' , '), header) == '1.2.3.4', '最后一行全空时取前面行里最右的非空项'
    assert client_ip(request_with(), header) == '127.0.0.1', '没有转发头时用对端地址'
    assert client_ip(request_with('2001:0db8:0000::1'), header) == '2001:db8::1'


def test_repeated_header_lines_cannot_spoof_the_request_rate(app):
    """每 IP 请求额度（N09 的 /api/requests 用同一个 client_ip）：伪造首行换来换去也逃不过同一个真实 IP 的 300 次上限。"""
    ctx = app.ctx
    for session in ('s1', 's2', 's3', 's4'):
        ctx.db.conn.execute("INSERT INTO sessions (id, seed, ip_hash, issued_at, expires_at) VALUES (?, 1, 'h', 0, 0)", (session,))
    secret, header = ctx.settings.session_secret, ctx.settings.client_ip_header
    for n in range(300):
        ip = client_ip(request_with(f'1.2.{n // 250}.{n % 250}', f'{IP_A}, '), header)
        ctx.limits.take_request(('s1', 's2', 's3')[n // 100], hash_ip(secret, ip))
    with pytest.raises(LimitExceeded, match='^ip_request_rate$'):
        ctx.limits.take_request('s4', hash_ip(secret, client_ip(request_with('8.8.8.8', IP_A), header)))
    ctx.limits.take_request('s4', hash_ip(secret, client_ip(request_with(IP_A, IP_B), header)))


def test_session_response_and_token_expiry(app):
    body = issue(app, IP_A).json()
    assert set(body) == {'sessionId', 'seed', 'token', 'expiresAt', 'limits'}
    assert body['limits'] == {'requestsPerSession': 120, 'ipRequestsPerHour': 300, 'ipSessionsPerHour': 6}
    assert 0 <= body['seed'] < 2**32
    ctx = app.ctx
    assert verify_session(ctx, body['sessionId'], body['token']) == body['seed']

    expires, _, mac = body['token'].partition('.')
    for token in (f'{int(expires) + 3600}.{mac}', body['token'][:-1] + ('0' if body['token'][-1] != '0' else '1'), 'garbage'):
        with pytest.raises(SessionError, match='^session_token$'):
            verify_session(ctx, body['sessionId'], token)
    ctx.limits.clock.now += 3 * 3600
    with pytest.raises(SessionError, match='^session_expired$'):
        verify_session(ctx, body['sessionId'], body['token'])


def test_cors_headers_only_for_whitelisted_origins(app):
    allowed = app.get('/api/market', headers={'Origin': ALLOWED})
    other = app.get('/api/market', headers={'Origin': 'https://evil.example'})
    assert allowed.headers['access-control-allow-origin'] == ALLOWED
    assert 'access-control-allow-origin' not in other.headers
    preflight = app.options('/api/session', headers={'Origin': ALLOWED, 'Access-Control-Request-Method': 'POST'})
    blocked = app.options('/api/session', headers={'Origin': 'https://evil.example', 'Access-Control-Request-Method': 'POST'})
    assert preflight.status_code == 200 and preflight.headers['access-control-allow-origin'] == ALLOWED
    assert 'access-control-allow-origin' not in blocked.headers


def test_database_never_stores_raw_ips(app):
    for ip in (IP_A, IP_B, '2001:db8::1'):
        issue(app, ip)
    dump = '\n'.join(app.ctx.db.conn.iterdump())
    assert 'INSERT INTO "sessions"' in dump and 'INSERT INTO "ip_events"' in dump
    for raw in (IP_A, IP_B, '2001:db8::1', '2001:0db8'):
        assert raw not in dump


def test_access_log_drops_the_sse_query_string(app, caplog):
    caplog.set_level(logging.INFO, logger='indiecorp.access')
    app.get('/api/sessions/abc123/events?token=1800000000.deadbeef&x=1')
    app.get('/api/market?lang=zh', headers={'X-Real-Client-IP': IP_A})
    lines = [record.getMessage() for record in caplog.records if record.name == 'indiecorp.access']
    assert lines[0].startswith('GET /api/sessions/abc123/events 401') and 'token' not in lines[0] and 'deadbeef' not in lines[0]
    assert lines[1].startswith('GET /api/market?lang=zh 200') and IP_A not in lines[1], '访问日志不记客户端 IP'


def test_market_lists_the_ten_official_agents_from_seeds(app):
    agents = app.get('/api/market').json()['agents']
    assert [agent['id'] for agent in agents] == list(OFFICIAL_AGENTS)
    assert all(agent['address'].startswith('agent1q') and agent['official'] for agent in agents)
    assert [agent['hireable'] for agent in agents] == [True] * 9 + [False]
    blaze = next(agent for agent in agents if agent['id'] == 'blaze')
    assert blaze['address'] == Identity.from_seed(app.ctx.settings.seeds['blaze'], 0).address


def test_health_reports_agents_last_reply_and_degrade_state(app):
    blaze = app.ctx.official_addresses['blaze']
    logger = logging.getLogger('indiecorp.audit')
    handler = AuditHandler(app.ctx.db)
    logger.addHandler(handler)
    previous = logger.level
    logger.setLevel(logging.INFO)
    try:
        logger.info(json.dumps({'event': 'reply', 'target': blaze, 'messageId': 'm', 'status': 'ok'}))
    finally:
        logger.removeHandler(handler)
        logger.setLevel(previous)

    response = app.get('/api/health')
    assert response.status_code == 200
    body = response.json()
    assert body['status'] == 'ok' and body['officialAgents'] == 'on' and body['env'] == 'development'
    by_id = {agent['id']: agent for agent in body['agents']}
    assert len(by_id) == 10 and by_id['blaze']['lastReplyAt'] is not None and by_id['mira']['lastReplyAt'] is None
    assert body['inference']['degraded'] is False
    assert body['inference']['budget'] == {'asi1': {'used': 0, 'limit': 4000}, 'cloudflare': {'used': 0, 'limit': 2000}}


def test_token_matches_the_shared_leaderboard_vector():
    """榜单服务（Pages Functions）用同一个向量验签：两边对「会话 ID.种子.过期时间」的 HMAC 必须逐字节一致。"""
    vector = json.loads((Path(__file__).resolve().parents[3] / 'contracts' / 'fixtures' / 'leaderboard' / 'token.vector.json').read_text())
    assert sign_token(vector['secret'], vector['sessionId'], vector['seed'], vector['expiresAt']) == vector['token']
    assert sign_token(vector['secret'], vector['sessionId'], vector['seed'] + 1, vector['expiresAt']) != vector['token'], '种子签进了令牌'


LIMIT = config.API_BODY_MAX_BYTES


def chunked(total: int, consumed: list[int], size: int = 16 * 1024):
    """分块上传、不带 Content-Length；记下应用实际拉走了多少字节。"""

    async def body():
        sent = 0
        while sent < total:
            piece = b'a' * min(size, total - sent)
            sent += len(piece)
            consumed.append(len(piece))
            yield piece

    return body()


def with_echo(app):
    """在应用上挂一个回显正文长度的路由，证明没超限的正文原样到了路由手里。"""

    async def echo(request: Request) -> dict:
        return {'size': len(await request.body())}

    app.app.add_api_route('/api/echo', echo, methods=['POST'])
    return app


def test_declared_body_over_the_limit_is_refused_without_reading_it(app):
    consumed: list[int] = []
    response = app.post(
        '/api/listings', content=chunked(LIMIT + 1, consumed), headers={'content-length': str(LIMIT + 1), 'content-type': 'application/json', 'Origin': ALLOWED}
    )
    assert (response.status_code, response.json()) == (413, {'error': 'payload_too_large'})
    assert consumed == [], '按声明长度直接拒收，正文一个字节也没读'
    assert response.headers['access-control-allow-origin'] == ALLOWED, '413 也带 CORS 头，网页能读到原因'


def test_chunked_body_over_the_limit_stops_reading_at_the_limit(app):
    consumed: list[int] = []
    response = app.post('/api/requests', content=chunked(40 * 2**20, consumed), headers={'content-type': 'application/json'})
    assert (response.status_code, response.json()) == (413, {'error': 'payload_too_large'})
    assert sum(consumed) <= LIMIT + 2 * 16 * 1024, f'40 MB 只读了 {sum(consumed)} 字节就停'


@pytest.mark.parametrize('declared', ['abc', '-1', '1e3', ''])
def test_malformed_content_length_is_a_bad_request(app, declared):
    response = with_echo(app).post('/api/echo', content=b'{}', headers={'content-length': declared})
    assert (response.status_code, response.json()) == (400, {'error': 'bad_request'})


def test_bodies_up_to_the_limit_reach_the_route_intact(app):
    echo = with_echo(app)
    assert echo.post('/api/echo', content=b'a' * LIMIT).json() == {'size': LIMIT}, '带 Content-Length'
    assert echo.post('/api/echo', content=chunked(LIMIT, [])).json() == {'size': LIMIT}, '分块上传'
    assert echo.post('/api/echo').json() == {'size': 0}
    assert issue(app, IP_A).status_code == 200
    assert app.get('/api/health').status_code == 200 and app.get('/api/market').status_code == 200

