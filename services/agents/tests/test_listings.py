"""N20：外部 Agent 挂牌握手。

- 验收 1：真实进程里，编排服务对本地测试外部 Agent（tests/fixtures/external_agent.py）完成 5 步握手并上架。
- 验收 2：6 种失败原因各自的触发与事件内容；校验和错误的地址在第 1 步失败。
- 验收 3：生产环境（不允许私网）拒绝私网端点；返回 302 的端点不跟随。

单测用 httpx.MockTransport 扮演外部 Agent 的 /submit，回执和回复直接交给编排身份的消息处理器。
"""

import asyncio
import asyncio.base_events
import json
import os
import secrets
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
from uagents.resolver import RulesBasedResolver
from uagents_core.contrib.protocols.chat import ChatAcknowledgement, ChatMessage, StartSessionContent, TextContent
from uagents_core.envelope import Envelope
from uagents_core.identity import Identity

from indiecorp import IDENTITIES, ORCHESTRATOR, seed_env_key
from indiecorp.bureau import official_addresses
from indiecorp.config import ConfigError, load_settings
from indiecorp.db import Database
from indiecorp.events import EventHub
from indiecorp.http import AppContext, loggable_path
from indiecorp.inference import InferenceClient
from indiecorp.limits import Limits
from indiecorp.listings import TRIAL_QUESTIONS, Handshake, ListingForm
from indiecorp.main import create_app
from indiecorp.orchestrator import Orchestrator
from indiecorp.transport import Transport
from test_requests import read_events
from test_roundtrip import free_port

SERVICE_ROOT = Path(__file__).resolve().parents[1]
AGENT = Identity.generate().address
LOCAL = 'http://127.0.0.1:9/submit'
PUBLIC = 'https://93.184.216.34/submit'


def form(**fields) -> ListingForm:
    return ListingForm(**{'address': AGENT, 'name': 'Scout', 'role': 'growth', 'persona': 'A growth scout who tests every channel.', **fields})


def bad_checksum(address: str) -> str:
    last = 'q' if address[-1] != 'q' else 'p'
    return address[:-1] + last


class FakeAgent:
    """扮演外部 Agent 的 /submit：记下每个请求，按模式回执、回复或返回 HTTP 状态。"""

    def __init__(self, *, status: int = 200, ack: bool = True, reply: str | None = 'Ship one paid test and one community post today.'):
        self.status, self.ack, self.reply = status, ack, reply
        self.requests: list[httpx.Request] = []
        self.orchestrator: Orchestrator | None = None

    async def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.status != 200:
            return httpx.Response(self.status, headers={'location': 'http://169.254.169.254/'} if 300 <= self.status < 400 else {})
        envelope = Envelope.model_validate_json(request.content)
        message = ChatMessage.model_validate_json(envelope.decode_payload())
        loop = asyncio.get_running_loop()
        if self.ack:
            ack = ChatAcknowledgement(acknowledged_msg_id=message.msg_id)
            loop.call_soon(self.orchestrator.on_ack, envelope.target, envelope.session, ack)
        if self.reply is not None and any(isinstance(item, TextContent) for item in message.content):
            answer = ChatMessage(msg_id=uuid4(), content=[TextContent(type='text', text=self.reply)])
            loop.call_soon(self.orchestrator.on_message, envelope.target, envelope.session, answer)
        return httpx.Response(200, json={})


def handshake(agent: FakeAgent, db: Database, *, endpoint: str = LOCAL, allow_private: bool = True, resolver: RulesBasedResolver | None = None):
    http = httpx.AsyncClient(transport=httpx.MockTransport(agent), follow_redirects=False)
    transport = Transport(Identity.generate(), [], resolver or RulesBasedResolver({AGENT: endpoint}), http=http, allow_private=allow_private)
    orchestrator = Orchestrator(transport, external_wait=0.3)
    agent.orchestrator = orchestrator
    return Handshake(db, EventHub(), orchestrator, ping_wait=0.2)


def listing(db: Database, listing_id: str, value: ListingForm, status: str = 'verifying') -> None:
    db.conn.execute(
        'INSERT INTO external_listings (listing_id, address, name, role, persona, ip_hash, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0)',
        (listing_id, value.address, value.name, value.role, value.persona, 'hash', status),
    )


def run_handshake(agent: FakeAgent, value: ListingForm | None = None, **options) -> tuple[list[tuple[str, dict]], Database]:
    value = value or form()
    db = Database(':memory:')
    for listing_id, other, status in options.pop('existing', []):
        listing(db, listing_id, other, status)
    listing(db, 'L1', value)
    flow = handshake(agent, db, **options)

    async def scenario():
        await flow.run('L1', value)
        events = []
        async for text in flow.events.stream('L1', None):
            name = text.split('event: ', 1)[1].split('\n', 1)[0]
            events.append((name, json.loads(text.split('data: ', 1)[1])))
            if name == 'handshake.done':
                return events

    return asyncio.run(scenario()), db


def summary(events: list[tuple[str, dict]]) -> list[tuple]:
    return [(data['step'], data['result'], data['reason'], data['ackReceived']) if name == 'handshake.step' else ('done', data['listed'], data['ackCapable']) for name, data in events]


def failed_at(step: int, reason: str, ack: bool | None = None, ack_capable: bool | None = None) -> list[tuple]:
    passed = [item for n in range(1, step) for item in ((n, 'running', None, None), (n, 'pass', None, ack_capable if n == 4 else None))]
    return [*passed, (step, 'running', None, None), (step, 'fail', reason, ack), ('done', False, ack_capable)]


def test_five_steps_pass_in_order_and_record_whether_the_agent_acks():
    agent = FakeAgent()
    events, db = run_handshake(agent)
    assert summary(events) == [
        (1, 'running', None, None), (1, 'pass', None, None),
        (2, 'running', None, None), (2, 'pass', None, None),
        (3, 'running', None, None), (3, 'pass', None, None),
        (4, 'running', None, None), (4, 'pass', None, True),
        (5, 'running', None, None), (5, 'pass', None, True),
        ('done', True, True),
    ]  # fmt: skip
    steps = [data for name, data in events if name == 'handshake.step' and data['result'] != 'running']
    assert [step['timeLimitMs'] for step in steps] == [None, None, 10000, 10000, 25000]
    assert all(step['startedAt'] <= step['finishedAt'] for step in steps)
    assert events[-1][1]['verifiedAt'] is not None
    ping, trial = (ChatMessage.model_validate_json(Envelope.model_validate_json(request.content).decode_payload()) for request in agent.requests)
    assert [type(item) for item in ping.content] == [StartSessionContent], 'Ping 只含 StartSessionContent'
    assert TRIAL_QUESTIONS['growth'] in [item.text for item in trial.content if isinstance(item, TextContent)]
    assert db.conn.execute("SELECT status, ack_capable FROM external_listings WHERE listing_id = 'L1'").fetchone() == ('listed', 1)

    events, db = run_handshake(FakeAgent(ack=False))
    assert summary(events)[-5:] == [(4, 'running', None, None), (4, 'pass', None, False), (5, 'running', None, None), (5, 'pass', None, False), ('done', True, False)]
    assert db.conn.execute("SELECT status, ack_capable FROM external_listings WHERE listing_id = 'L1'").fetchone() == ('listed', 0), '没有回执不算失败，记为不发回执'


@pytest.mark.parametrize(
    'fields',
    [
        {'address': bad_checksum(AGENT)},
        {'address': 'agent1qnotanaddress'},
        {'address': Identity.generate().address.replace('agent', 'user', 1)},
        {'name': ''},
        {'name': 'x' * 25},
        {'role': 'janitor'},
        {'persona': 'too short'},
        {'author': 'x' * 33},
        {'authorLink': 'http://example.dev'},
    ],
)
def test_format_fails_at_step_one_without_any_network_request(fields):
    agent = FakeAgent()
    events, db = run_handshake(agent, form(**fields))
    assert summary(events) == failed_at(1, 'format')
    assert agent.requests == []
    assert db.conn.execute("SELECT status, failed_step, reason FROM external_listings WHERE listing_id = 'L1'").fetchone() == ('failed', 1, 'format')


def test_checksum_error_is_caught_by_bech32_not_by_length():
    wrong = bad_checksum(AGENT)
    assert len(wrong) == len(AGENT) and wrong.startswith('agent1q')
    events, _ = run_handshake(FakeAgent(), form(address=wrong))
    assert events[1][1] | {'startedAt': None, 'finishedAt': None} == {
        'step': 1, 'startedAt': None, 'finishedAt': None, 'timeLimitMs': None, 'result': 'fail', 'reason': 'format', 'ackReceived': None,
    }  # fmt: skip


def test_duplicate_address_fails_at_step_two():
    agent = FakeAgent()
    events, _ = run_handshake(agent, existing=[('L0', form(), 'listed')])
    assert summary(events) == failed_at(2, 'duplicate')
    assert agent.requests == []


@pytest.mark.parametrize(
    'options',
    [
        {'resolver': RulesBasedResolver({})},
        {'endpoint': 'https://127.0.0.1/submit', 'allow_private': False},
        {'endpoint': 'https://10.1.2.3/submit', 'allow_private': False},
        {'endpoint': 'https://169.254.169.254/submit', 'allow_private': False},
        {'endpoint': 'http://93.184.216.34/submit', 'allow_private': False},
    ],
    ids=['unresolvable', 'loopback', 'private', 'link-local', 'not-https'],
)
def test_unresolvable_or_private_endpoint_fails_at_step_three(options):
    agent = FakeAgent()
    events, _ = run_handshake(agent, **options)
    assert summary(events) == failed_at(3, 'unresolvable_or_unsafe')
    assert agent.requests == [], '不安全的端点一次都不连'


def test_production_never_follows_a_302_and_connects_to_the_checked_ip(public_dns):
    agent = FakeAgent(status=302)
    events, _ = run_handshake(agent, endpoint='https://agent.example:8443/submit', allow_private=False, resolver=PinnedResolver())
    assert summary(events) == failed_at(4, 'unresolvable_or_unsafe', False)
    assert len(agent.requests) == 1, '302 只请求 1 次，不跟随'
    request = agent.requests[0]
    assert str(request.url) == 'https://93.184.216.34:8443/submit', '连接用第 3 步校验过的 IP'
    assert request.headers['host'] == 'agent.example:8443' and request.extensions['sni_hostname'] == 'agent.example'


class PinnedResolver:
    """解析出主机名端点；主机名本身由下面的 getaddrinfo 替身解析到公网 IP。"""

    async def resolve(self, address: str):
        return None, ['https://agent.example:8443/submit']


@pytest.fixture
def public_dns(monkeypatch):
    """agent.example 和 other.example 都解析到同一个公网地址 93.184.216.34，其余主机名照常解析（单测不联网）。"""
    original = asyncio.base_events.BaseEventLoop.getaddrinfo

    async def getaddrinfo(self, host, port, *args, **kwargs):
        if host in ('agent.example', 'other.example'):
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, '', ('93.184.216.34', port))]
        return await original(self, host, port, *args, **kwargs)

    monkeypatch.setattr(asyncio.base_events.BaseEventLoop, 'getaddrinfo', getaddrinfo)


def test_endpoint_rejecting_the_chat_envelope_is_protocol_incompatible():
    events, _ = run_handshake(FakeAgent(status=400))
    assert summary(events) == failed_at(4, 'protocol_incompatible', False)


def test_no_reply_within_the_wait_is_timeout():
    events, _ = run_handshake(FakeAgent(reply=None))
    assert summary(events) == failed_at(5, 'timeout', True, True)


def test_reply_without_text_is_empty_reply():
    events, _ = run_handshake(FakeAgent(reply=''))
    assert summary(events) == failed_at(5, 'empty_reply', True, True)


def test_unreachable_endpoint_at_ping_is_timeout():
    events, _ = run_handshake(FakeAgent(status=503))
    assert summary(events) == failed_at(4, 'timeout', False)


def test_production_refuses_to_start_with_private_endpoints_enabled():
    seeds = {seed_env_key(identity): secrets.token_hex(24) for identity in IDENTITIES}
    env = {**seeds, 'INDICORP_ENV': 'production', 'INDICORP_SESSION_SECRET': 'x' * 32, 'INDICORP_ALLOW_PRIVATE_ENDPOINTS': '1'}
    with pytest.raises(ConfigError, match='INDICORP_ALLOW_PRIVATE_ENDPOINTS'):
        load_settings(env)


@pytest.fixture
def api(tmp_path):
    seeds = {seed_env_key(identity): secrets.token_hex(24) for identity in IDENTITIES}
    settings = load_settings(seeds)
    db = Database(tmp_path / 'indiecorp.sqlite3')
    agent = FakeAgent()
    orchestrator = handshake(agent, db).orchestrator
    ctx = AppContext(settings, db, Limits(db), InferenceClient(settings), {}, orchestrator)
    yield ctx
    db.close()


def call(ctx: AppContext, method: str, url: str, **kwargs) -> httpx.Response:
    async def send():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=create_app(ctx)), base_url='http://test') as client:
            response = await client.request(method, url, **kwargs)
            await asyncio.sleep(0.6)  # 让后台握手跑完
            return response

    return asyncio.run(send())


def test_listing_api_random_id_rate_limit_and_no_raw_ip(api):
    body = form().model_dump()
    headers = {'x-forwarded-for': '203.0.113.9'}
    created = call(api, 'POST', '/api/listings', json=body, headers=headers)
    assert created.status_code == 202
    listing_id = created.json()['listingId']
    assert len(listing_id) == 32 and listing_id.replace('-', '').replace('_', '').isalnum(), '24 字节随机数，192 位'
    assert call(api, 'GET', '/api/listings/not-a-real-id/events').json() == {'error': 'listing_not_found'}
    assert call(api, 'POST', '/api/listings', json={**body, 'extra': 1}, headers=headers).json() == {'error': 'bad_request'}
    for _ in range(2):
        assert call(api, 'POST', '/api/listings', json=body, headers=headers).status_code == 202
    rejected = call(api, 'POST', '/api/listings', json=body, headers=headers)
    assert (rejected.status_code, rejected.json()) == (429, {'error': 'ip_listing_rate'}), '同一 IP 1 小时内第 4 次挂牌被拒'
    assert call(api, 'POST', '/api/listings', json=body, headers={'x-forwarded-for': '198.51.100.7'}).status_code == 202
    dump = '\n'.join(api.db.conn.iterdump())
    assert '203.0.113.9' not in dump and '198.51.100.7' not in dump
    rows = api.db.conn.execute('SELECT status, failed_step, reason FROM external_listings ORDER BY created_at').fetchall()
    assert rows[0] == ('listed', None, None) and rows[1:] == [('failed', 2, 'duplicate')] * 3


def test_listing_id_never_reaches_the_access_log():
    assert loggable_path('/api/listings/AbCdEf0123456789_secret/events', b'') == '/api/listings/:id/events'
    assert loggable_path('/api/listings', b'') == '/api/listings'


@pytest.fixture
def live(tmp_path):
    """真实进程：编排服务（INDICORP_ALLOW_PRIVATE_ENDPOINTS=1）和本地测试外部 Agent 各起一个，互相用 RulesBasedResolver 写死本机端点。"""
    api_port, bureau_port, agent_port = free_port(), free_port(), free_port()
    seeds = {identity: secrets.token_hex(24) for identity in IDENTITIES}
    agent_seed = secrets.token_hex(24)
    agent_address = Identity.from_seed(agent_seed, 0).address
    orchestrator_address = Identity.from_seed(seeds[ORCHESTRATOR], 0).address
    env = {key: value for key, value in os.environ.items() if not key.startswith(('INDICORP_', 'AGENT_SEED_'))}
    env.update({seed_env_key(identity): seed for identity, seed in seeds.items()})
    env.update(
        INDICORP_LOCAL_SIM_INFERENCE='1',
        INDICORP_ALLOW_PRIVATE_ENDPOINTS='1',
        INDICORP_LOCAL_ENDPOINTS=f'{agent_address}=http://127.0.0.1:{agent_port}/submit',
        PORT=str(api_port),
        INDICORP_BUREAU_PORT=str(bureau_port),
        INDICORP_DB_PATH=str(tmp_path / 'indiecorp.sqlite3'),
    )
    log = tempfile.TemporaryFile('w+')
    service = subprocess.Popen([sys.executable, '-m', 'indiecorp.main'], cwd=SERVICE_ROOT, env=env, stdout=log, stderr=subprocess.STDOUT, text=True)
    agent = subprocess.Popen(
        [sys.executable, 'tests/fixtures/external_agent.py', '--seed', agent_seed, '--orchestrator', orchestrator_address,
         '--orchestrator-endpoint', f'http://127.0.0.1:{bureau_port}/submit', '--port', str(agent_port)],
        cwd=SERVICE_ROOT, env=env, stdout=log, stderr=subprocess.STDOUT, text=True,
    )  # fmt: skip
    deadline = time.monotonic() + 30
    for port in (api_port, bureau_port, agent_port):
        while not listening(port):
            assert service.poll() is None and agent.poll() is None and time.monotonic() < deadline, '服务或外部 Agent 没有在 30 秒内就绪'
            time.sleep(0.05)
    yield f'http://127.0.0.1:{api_port}', agent_address
    for process in (agent, service):
        process.terminate()
        process.wait(timeout=10)
    log.close()


def listening(port: int) -> bool:
    with socket.socket() as sock:
        return sock.connect_ex(('127.0.0.1', port)) == 0


def test_real_handshake_with_the_local_external_agent(live):
    base, address = live
    with httpx.Client(base_url=base, timeout=40) as client:
        created = client.post('/api/listings', json=form(address=address).model_dump())
        assert created.status_code == 202
        with client.stream('GET', f"/api/listings/{created.json()['listingId']}/events") as response:
            events = read_events(response, until='handshake.done')
    steps = [(int(event_id), data['step'], data['result'], data['ackReceived']) for event_id, name, data in events if name == 'handshake.step']
    assert [(step, result) for _, step, result, _ in steps] == [(n, result) for n in range(1, 6) for result in ('running', 'pass')]
    assert [event_id for event_id, *_ in steps] == list(range(1, 11)), '事件 id 递增，按顺序推送'
    assert steps[7][3] is True and steps[9][3] is True, '第 4、5 步收到回执'
    done = events[-1]
    assert done[1] == 'handshake.done' and done[2]['listed'] is True and done[2]['ackCapable'] is True and done[2]['verifiedAt']


# ---- 第 2 轮审查的回归用例 ----


@pytest.mark.parametrize('identity', ['blaze', 'roast', ORCHESTRATOR])
def test_own_official_and_orchestrator_addresses_fail_as_duplicate_at_step_two(identity):
    """官方员工、复盘官和编排身份不能被冒名挂成外部员工，也不发起任何请求。"""
    seeds = {seed_env_key(name): secrets.token_hex(24) for name in IDENTITIES}
    settings = load_settings(seeds)
    officials = official_addresses(settings)
    address = Identity.from_seed(settings.seeds[ORCHESTRATOR], 0).address if identity == ORCHESTRATOR else officials[identity]
    agent = FakeAgent()
    db = Database(':memory:')
    value = form(address=address)
    listing(db, 'L1', value)
    http = httpx.AsyncClient(transport=httpx.MockTransport(agent), follow_redirects=False)
    transport = Transport(Identity.from_seed(settings.seeds[ORCHESTRATOR], 0), officials.values(), RulesBasedResolver({address: LOCAL}), http=http, allow_private=True)
    agent.orchestrator = Orchestrator(transport, external_wait=0.3)
    flow = Handshake(db, EventHub(), agent.orchestrator, ping_wait=0.2)

    async def scenario():
        await flow.run('L1', value)
        return [json.loads(text.split('data: ', 1)[1]) async for text in _until_done(flow.events.stream('L1', None))]

    events = asyncio.run(scenario())
    assert [(event.get('step'), event.get('result'), event.get('reason')) for event in events] == [
        (1, 'running', None), (1, 'pass', None), (2, 'running', None), (2, 'fail', 'duplicate'), (None, None, None),
    ]  # fmt: skip
    assert events[-1] == {'listed': False, 'verifiedAt': None, 'ackCapable': None}
    assert agent.requests == []


async def _until_done(stream):
    async for text in stream:
        yield text
        if 'event: handshake.done' in text:
            return


def test_agent1p_address_fails_format_even_with_a_valid_checksum():
    import bech32

    address = bech32.bech32_encode('agent', bech32.convertbits(bytes([0x08] + [0] * 32), 8, 5))
    assert address.startswith('agent1p') and bech32.bech32_decode(address)[0] == 'agent' and len(address) == 65
    agent = FakeAgent()
    events, _ = run_handshake(agent, form(address=address))
    assert summary(events) == failed_at(1, 'format')
    assert agent.requests == []


MALFORMED = ['https://example.com:99999/submit', 'https://[::1/submit', 'https://my-host:port/submit', 'https://user:pw@93.184.216.34/submit']


@pytest.mark.parametrize('endpoint', MALFORMED)
def test_malformed_endpoint_fails_at_step_three_in_production(endpoint):
    agent = FakeAgent()
    events, db = run_handshake(agent, endpoint=endpoint, allow_private=False)
    assert summary(events) == failed_at(3, 'unresolvable_or_unsafe')
    assert agent.requests == []
    assert db.conn.execute("SELECT status, failed_step FROM external_listings WHERE listing_id = 'L1'").fetchone() == ('failed', 3)


@pytest.mark.parametrize('endpoint', MALFORMED)
def test_malformed_endpoint_never_crashes_the_handshake_in_development(endpoint):
    """开发环境放行本机端点、不做出站检查；无论 httpx 拒绝这个 URL 还是照常投递，握手都以 done 收尾、记录不会停在 verifying。"""
    events, db = run_handshake(FakeAgent(), endpoint=endpoint, allow_private=True)
    assert events[-1][0] == 'handshake.done'
    assert db.conn.execute("SELECT status FROM external_listings WHERE listing_id = 'L1'").fetchone()[0] in ('listed', 'failed')


def test_unexpected_error_inside_a_step_still_ends_with_fail_and_done(monkeypatch):
    agent = FakeAgent()

    async def broken_ping(self, target, *, wait):
        raise RuntimeError('意外异常')

    monkeypatch.setattr(Orchestrator, 'ping', broken_ping)
    events, db = run_handshake(agent)
    assert summary(events) == failed_at(4, 'unresolvable_or_unsafe')
    assert db.conn.execute("SELECT status, failed_step, reason FROM external_listings WHERE listing_id = 'L1'").fetchone() == ('failed', 4, 'unresolvable_or_unsafe')


def test_same_ip_different_domains_each_get_their_own_sni_and_never_share_a_connection(public_dns):
    """两个域名托管在同一个公网 IP 上：每个请求都带自己的 Host 和 SNI，并要求用完即关，不被下一个域名复用。"""
    first, second = Identity.generate().address, Identity.generate().address
    seen: list[httpx.Request] = []

    async def scenario():
        http = httpx.AsyncClient(transport=httpx.MockTransport(lambda request: seen.append(request) or httpx.Response(200)), follow_redirects=False)
        resolver = RulesBasedResolver({first: 'https://agent.example/submit', second: 'https://other.example/submit'})
        transport = Transport(Identity.generate(), [], resolver, http=http)
        message = ChatMessage(msg_id=uuid4(), content=[TextContent(type='text', text='hi')])
        return [await transport.send(target, message, uuid4()) for target in (first, second)]

    assert [str(outcome) for outcome in asyncio.run(scenario())] == ['delivered', 'delivered']
    assert [str(request.url) for request in seen] == ['https://93.184.216.34/submit'] * 2
    assert [(request.headers['host'], request.extensions['sni_hostname'], request.headers['connection']) for request in seen] == [
        ('agent.example', 'agent.example', 'close'),
        ('other.example', 'other.example', 'close'),
    ]


def test_connection_close_and_the_default_client_never_reuse_a_tls_connection():
    """真实 HTTP/1.1 keep-alive 服务端：普通连接池会复用连接（对照）；带 Connection: close 或用 Transport 的默认客户端时每次新建连接。"""
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
    import threading

    peers: list[int] = []

    class KeepAlive(BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'

        def do_POST(self):
            self.rfile.read(int(self.headers['Content-Length']))
            peers.append(self.client_address[1])
            self.send_response(200)
            self.send_header('Content-Length', '2')
            self.end_headers()
            self.wfile.write(b'{}')

        def log_message(self, *_args):
            pass

    server = ThreadingHTTPServer(('127.0.0.1', 0), KeepAlive)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{server.server_port}/submit'

    async def connections(client: httpx.AsyncClient, headers: dict[str, str]) -> int:
        peers.clear()
        async with client:
            for host in ('agent.example', 'other.example'):
                await client.post(url, content='{}', headers={'host': host, **headers})
        return len(set(peers))

    try:
        assert asyncio.run(connections(httpx.AsyncClient(trust_env=False), {})) == 1, '对照：普通连接池会把第二个域名的请求塞进同一条连接'
        assert asyncio.run(connections(httpx.AsyncClient(trust_env=False), {'connection': 'close'})) == 2
        assert asyncio.run(connections(Transport(Identity.generate(), [], RulesBasedResolver({})).http, {})) == 2
    finally:
        server.shutdown()
        server.server_close()


def test_form_fields_are_stored_without_surrounding_whitespace():
    value = form(name='  Scout  ', persona='   A growth scout who tests every channel.   ', address=f' {AGENT} ')
    assert (value.name, value.persona, value.address) == ('Scout', 'A growth scout who tests every channel.', AGENT)
