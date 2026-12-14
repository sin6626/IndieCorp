"""N09 验收 1、2、3、6：契约样例、事件缓存与补发、/api/requests 错误码、本地模拟日文模板、端到端 SSE。"""

import asyncio
import json
import os
import secrets
import socket
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

import httpx
import pytest
from pydantic import TypeAdapter

from indiecorp import IDENTITIES, seed_env_key
from indiecorp.api_requests import ERROR_CODES, AgentRequest, run_request
from indiecorp.bureau import Services, official_addresses
from indiecorp.config import load_settings
from indiecorp.db import Database
from indiecorp.events import EVENT_MODELS, EventHub, RequestAccepted
from indiecorp.http import AppContext
from indiecorp.inference import InferenceClient
from indiecorp.limits import Limits
from indiecorp.listings import HANDSHAKE_EVENTS, ListingForm
from indiecorp.main import create_app
from test_roundtrip import free_port, run

SERVICE_ROOT = Path(__file__).resolve().parents[1]
FIXTURES = SERVICE_ROOT.parents[1] / 'contracts' / 'fixtures'
REQUEST = TypeAdapter(AgentRequest)
IDEA = {'name': 'RelayPost', 'oneLiner': 'Write one product update and post it everywhere.', 'targetUsers': 'indie developers'}
DECISION = {'day': 1, 'title': 'Positioning', 'options': [{'id': 'A', 'title': 'Niche'}, {'id': 'B', 'title': 'Mass market'}, {'id': 'C', 'title': 'Tech moat'}]}


def body(kind: str = 'stance', lang: str = 'en', **extra) -> dict:
    payload = {'sessionId': 's1', 'token': 't', 'agentId': 'blaze', 'lang': lang, 'idea': IDEA, 'kind': kind}
    if kind == 'stance':
        payload.update(decision=DECISION, option='B')
    return {**payload, **extra}


def request_context(services: Services) -> AppContext:
    settings = services.inference.settings
    db = Database(':memory:')
    return AppContext(settings, db, Limits(db), services.inference, official_addresses(settings), services.orchestrator)


def test_every_contract_fixture_parses():
    files = sorted(FIXTURES.glob('*.json'))
    names = {path.name for path in files}
    assert {f'event.{event}.json' for event in EVENT_MODELS} <= names
    assert {f'request.{kind}.json' for kind in ('interview', 'stance', 'asset', 'chat')} <= names
    for path in files:
        fixture = json.loads(path.read_text())
        if path.name.startswith('event.'):
            EVENT_MODELS[fixture['event']].model_validate(fixture['data'])
        elif path.name.startswith('request.'):
            REQUEST.validate_python(fixture)
        elif path.name == 'response.error.json':
            assert fixture['error'] in ERROR_CODES
        elif path.name == 'handshake.request.json':
            ListingForm.model_validate(fixture)
        elif path.name.startswith('handshake.'):
            HANDSHAKE_EVENTS[fixture['event']].model_validate(fixture['data'])
        elif path.name == 'response.market.json':
            official = {'id', 'address', 'official', 'hireable', 'hireCount'}
            external = official | {'status', 'lastReplyAt', 'name', 'role', 'persona', 'author', 'authorLink', 'verifiedAt', 'ackCapable'}
            assert [set(agent) for agent in fixture['agents']] == [official if agent['official'] else external for agent in fixture['agents']]
        else:
            assert set(fixture) == {'sessionId', 'seed', 'token', 'expiresAt', 'limits'}
    meta = json.loads((FIXTURES / 'event.agent.text.json').read_text())['data']['meta']
    assert set(meta) == {'messageId', 'address', 'inferenceSource', 'latencyMs', 'ackAt', 'requestedAt', 'lang'}


def accepted(n: int) -> RequestAccepted:
    return RequestAccepted(requestId=f'req_{n}', kind='stance', agentId='blaze', requestedAt='2026-12-13T00:00:00.000+00:00')


async def take(stream, count: int) -> list[str]:
    return [await anext(stream) for _ in range(count)]


def test_event_hub_keeps_the_last_200_and_replays_after_last_event_id():
    async def scenario():
        hub = EventHub(heartbeat_seconds=0.05)
        for n in range(1, 251):
            hub.publish('s', 'request.accepted', accepted(n))
        everything = await take(hub.stream('s', None), 200)
        assert everything[0].startswith('id: 51\n') and everything[-1].startswith('id: 250\n')
        after = hub.stream('s', 248)
        assert [frame.split('\n')[0] for frame in await take(after, 2)] == ['id: 249', 'id: 250']
        assert await anext(after) == ': ping\n\n', '空闲时发心跳注释'
        hub.publish('s', 'request.accepted', accepted(251))
        assert (await anext(after)).startswith('id: 251\nevent: request.accepted\ndata: {')
        assert await take(hub.stream('other', None), 1) == [': ping\n\n'], '各局事件互不串'

    asyncio.run(scenario())


class Client:
    def __init__(self, ctx: AppContext):
        self.ctx, self.app = ctx, create_app(ctx)

    def post(self, url: str, **kwargs) -> httpx.Response:
        async def send():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url='http://test') as client:
                return await client.post(url, **kwargs)

        return asyncio.run(send())


@pytest.fixture
def app(tmp_path):
    seeds = {seed_env_key(identity): secrets.token_hex(24) for identity in IDENTITIES}
    settings = load_settings(seeds)
    db = Database(tmp_path / 'indiecorp.sqlite3')
    client = Client(AppContext(settings, db, Limits(db, requests_per_session=1), InferenceClient(settings), official_addresses(settings)))
    session = client.post('/api/session').json()
    client.auth = {'sessionId': session['sessionId'], 'token': session['token']}
    yield client
    db.close()


def test_request_errors_use_stable_codes(app):
    def submit(payload: dict) -> tuple[int, dict]:
        response = app.post('/api/requests', json=payload)
        return response.status_code, response.json()

    assert submit({**body(), **app.auth, 'extra': 1}) == (400, {'error': 'bad_request'})
    assert submit({**body(kind='roast'), **app.auth}) == (400, {'error': 'bad_request'}), 'roast 在 v2 才开放'
    assert submit({**body(kind='asset', assetType='launch_post'), **app.auth, 'newUserPrice': 0}) == (400, {'error': 'bad_request'}), 'newUserPrice 必须大于 0'
    assert submit({**body(), **app.auth, 'idea': {**IDEA, 'oneLiner': 'too short'}}) == (400, {'error': 'bad_request'})
    assert submit({**body(), **app.auth, 'agentId': 'agent1qunknown'}) == (400, {'error': 'unknown_agent'})
    assert submit({**body(), **app.auth, 'token': app.auth['token'][:-1] + 'x'}) == (401, {'error': 'session_token'})
    app.ctx.db.conn.execute('UPDATE sessions SET requests = 1')
    assert submit({**body(), **app.auth}) == (429, {'error': 'session_quota'})


def test_local_sim_answers_a_japanese_request_with_the_japanese_template():
    async def scenario(services: Services):
        ctx = request_context(services)
        await run_request(ctx, REQUEST.validate_python(body(lang='ja')), 'req_ja', datetime.now(timezone.utc))
        return await take(ctx.events.stream('s1', None), 2)

    acked, text = run({}, scenario)
    assert acked.split('\n')[1] == 'event: request.acked'
    data = json.loads(text.split('data: ', 1)[1])
    assert data['text'].startswith('【ローカル模擬推論】Blazeの立場：') and len(data['text']) == 150
    meta = data['meta']
    assert set(meta) == {'messageId', 'address', 'inferenceSource', 'latencyMs', 'ackAt', 'requestedAt', 'lang'}
    assert (meta['inferenceSource'], meta['lang']) == ('local-sim', 'ja') and meta['ackAt'] is not None


@pytest.fixture(scope='module')
def server(tmp_path_factory):
    port, bureau = free_port(), free_port()
    env = {key: value for key, value in os.environ.items() if not key.startswith(('INDICORP_', 'AGENT_SEED_'))}
    env.update({seed_env_key(identity): secrets.token_hex(24) for identity in IDENTITIES})
    env.update(
        INDICORP_LOCAL_SIM_INFERENCE='1',
        PORT=str(port),
        INDICORP_BUREAU_PORT=str(bureau),
        INDICORP_DB_PATH=str(tmp_path_factory.mktemp('db') / 'indiecorp.sqlite3'),
    )
    log = tempfile.TemporaryFile('w+')
    process = subprocess.Popen([sys.executable, '-m', 'indiecorp.main'], cwd=SERVICE_ROOT, env=env, stdout=log, stderr=subprocess.STDOUT, text=True)
    deadline = time.monotonic() + 30
    while True:
        with socket.socket() as sock:
            if sock.connect_ex(('127.0.0.1', port)) == 0:
                break
        assert process.poll() is None and time.monotonic() < deadline, '编排服务没有在 30 秒内就绪'
        time.sleep(0.05)
    yield f'http://127.0.0.1:{port}', process, log
    process.terminate()
    process.wait(timeout=10)
    log.close()


def read_events(response: httpx.Response, until: str) -> list[tuple[str | None, str, dict]]:
    events, event_id, name = [], None, None
    for line in response.iter_lines():
        if line.startswith('id: '):
            event_id = line[4:]
        elif line.startswith('event: '):
            name = line[7:]
        elif line.startswith('data: '):
            events.append((event_id, name, json.loads(line[6:])))
            if name == until:
                return events
            event_id = None
    return events


def test_session_request_and_event_stream_end_to_end(server):
    base, _process, log = server
    with httpx.Client(base_url=base, timeout=10) as client:
        session = client.post('/api/session').json()
        auth = {'sessionId': session['sessionId'], 'token': session['token']}
        submitted = client.post('/api/requests', json={**body(), **auth})
        assert submitted.status_code == 202
        request_id = submitted.json()['requestId']
        url = f"/api/sessions/{session['sessionId']}/events"
        with client.stream('GET', url, params={'token': session['token']}) as response:
            assert response.headers['content-type'].startswith('text/event-stream')
            events = read_events(response, until='agent.text')
        assert [name for _, name, _ in events] == ['system.status', 'request.accepted', 'request.acked', 'agent.text']
        assert [event_id for event_id, _, _ in events] == [None, '1', '2', '3']
        text = events[-1][2]
        assert text['requestId'] == request_id and text['meta']['inferenceSource'] == 'local-sim'
        assert set(text['meta']) == {'messageId', 'address', 'inferenceSource', 'latencyMs', 'ackAt', 'requestedAt', 'lang'}

        with client.stream('GET', url, params={'token': session['token']}, headers={'Last-Event-ID': '2'}) as response:
            replayed = read_events(response, until='agent.text')
        assert [(event_id, name) for event_id, name, _ in replayed] == [(None, 'system.status'), ('3', 'agent.text')], '只补发 id 2 之后的事件'

    log.seek(0)
    output = log.read()
    assert f"GET /api/sessions/{session['sessionId']}/events 200" in output
    assert session['token'] not in output and 'token=' not in output
