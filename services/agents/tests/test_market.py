"""N21 验收 1、2：人才市场合并外部 Agent 与在线状态（10 分钟全服缓存、只 Ping 一次）、管理令牌下架后不超过 5 秒从市场消失。"""

import asyncio
import logging
import secrets
from datetime import datetime, timezone

import httpx
import pytest
from uagents.resolver import RulesBasedResolver
from uagents_core.contrib.protocols.chat import ChatMessage
from uagents_core.envelope import Envelope
from uagents_core.identity import Identity

from indiecorp import IDENTITIES, ORCHESTRATOR, seed_env_key
from indiecorp.bureau import official_addresses
from indiecorp.config import ConfigError, load_settings
from indiecorp.db import Database
from indiecorp.http import AppContext
from indiecorp.inference import InferenceClient
from indiecorp.limits import Limits
from indiecorp.main import create_app
from indiecorp.orchestrator import Orchestrator
from indiecorp.transport import Transport
from test_listings import LOCAL, FakeAgent

EXTERNAL = Identity.generate().address
ADMIN_TOKEN = 'a' * 40
START = 1_800_000_000.0


class Clock:
    def __init__(self):
        self.now = START

    def __call__(self) -> float:
        return self.now


def context(agent: FakeAgent, clock: Clock, *, admin_token: str = ADMIN_TOKEN) -> AppContext:
    seeds = {seed_env_key(identity): secrets.token_hex(24) for identity in IDENTITIES}
    settings = load_settings({**seeds, 'INDICORP_ADMIN_TOKEN': admin_token})
    officials = official_addresses(settings)
    http = httpx.AsyncClient(transport=httpx.MockTransport(agent), follow_redirects=False)
    transport = Transport(Identity.from_seed(settings.seeds[ORCHESTRATOR], 0), officials.values(), RulesBasedResolver({EXTERNAL: LOCAL}), http=http, allow_private=True)
    agent.orchestrator = Orchestrator(transport, external_wait=0.3)
    db = Database(':memory:')
    return AppContext(settings, db, Limits(db, clock=clock), InferenceClient(settings), officials, agent.orchestrator)


def listed(ctx: AppContext, address: str = EXTERNAL, *, status: str = 'listed', ack_capable: bool = True, checked_at: float = START, online: str = 'available') -> None:
    verified = datetime.fromtimestamp(checked_at, timezone.utc).isoformat(timespec='milliseconds')
    ctx.db.conn.execute(
        'INSERT INTO external_listings (listing_id, address, name, role, persona, author, author_link, ip_hash, status, ack_capable, created_at, '
        'verified_at, online_status, checked_at, last_reply_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        (secrets.token_hex(8), address, 'Scout', 'growth', 'A growth scout who tests every channel.', 'Ada', 'https://example.dev', 'h', status,
         int(ack_capable), checked_at, verified, online, checked_at, verified),
    )  # fmt: skip


def pings(agent: FakeAgent) -> int:
    return len(agent.requests)


async def market(client: httpx.AsyncClient) -> list[dict]:
    response = await client.get('/api/market')
    await asyncio.sleep(0.05)  # 让后台 Ping 跑完
    return response.json()['agents']


def run(ctx: AppContext, scenario):
    async def main():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=create_app(ctx)), base_url='http://test') as client:
            return await scenario(client)

    return asyncio.run(main())


def test_market_lists_officials_then_listed_externals_only():
    ctx = context(FakeAgent(), Clock())
    listed(ctx)
    listed(ctx, Identity.generate().address, status='failed')
    listed(ctx, Identity.generate().address, status='delisted')
    agents = run(ctx, market)
    assert [agent['id'] for agent in agents[:10]] == list(ctx.official_addresses)
    assert agents[10:] == [
        {
            'id': EXTERNAL, 'address': EXTERNAL, 'official': False, 'hireable': True, 'status': 'available',
            'lastReplyAt': agents[10]['verifiedAt'], 'name': 'Scout', 'role': 'growth', 'persona': 'A growth scout who tests every channel.',
            'author': 'Ada', 'authorLink': 'https://example.dev', 'verifiedAt': agents[10]['verifiedAt'], 'ackCapable': True, 'hireCount': 0,
        }
    ]  # fmt: skip


def test_status_is_checked_at_most_once_per_ten_minutes_across_many_opens():
    agent, clock = FakeAgent(), Clock()
    ctx = context(agent, clock)
    listed(ctx, checked_at=START - 11 * 60)

    async def scenario(client):
        opened = [await market(client) for _ in range(3)]
        first_round = pings(agent)
        clock.now += 9 * 60
        opened += [await market(client) for _ in range(3)]
        second_round = pings(agent)
        clock.now += 2 * 60
        await market(client)
        return first_round, second_round, pings(agent), opened

    first_round, second_round, total, opened = run(ctx, scenario)
    assert (first_round, second_round, total) == (1, 1, 2), '10 分钟内多次打开只 Ping 1 次，过期后再 Ping 1 次'
    ping = ChatMessage.model_validate_json(Envelope.model_validate_json(agent.requests[0].content).decode_payload())
    assert [item.type for item in ping.content] == ['start-session'], 'Ping 只含 StartSessionContent'
    assert all(entry[-1]['status'] == 'available' for entry in opened)


def test_no_ack_within_ten_seconds_marks_offline_and_unhireable():
    agent, clock = FakeAgent(ack=False), Clock()
    ctx = context(agent, clock)
    ctx.externals.ping_wait = 0.1
    listed(ctx, checked_at=START - 11 * 60)

    async def scenario(client):
        before = (await market(client))[-1]
        await asyncio.sleep(0.2)
        clock.now += 6  # 市场响应缓存 5 秒，作废后读到新状态
        return before, (await market(client))[-1]

    before, after = run(ctx, scenario)
    assert before['status'] == 'available', '本次先返回上次的状态，不让页面等 Ping'
    assert (after['status'], after['hireable']) == ('offline', False)


def test_agents_that_never_ack_show_unknown_with_last_reply_time_and_are_never_pinged():
    agent, clock = FakeAgent(), Clock()
    ctx = context(agent, clock)
    listed(ctx, ack_capable=False, checked_at=START - 3600)
    entry = run(ctx, market)[-1]
    assert (entry['status'], entry['hireable'], entry['ackCapable']) == ('unknown', True, False)
    assert entry['lastReplyAt'] == datetime.fromtimestamp(START - 3600, timezone.utc).isoformat(timespec='milliseconds')
    assert pings(agent) == 0


def test_market_response_is_cached_at_most_five_seconds():
    clock = Clock()
    ctx = context(FakeAgent(), clock)
    listed(ctx)

    async def scenario(client):
        await market(client)
        # 别的进程直接改库（例如另一个实例下架）：缓存期内看不到，5 秒后看到。
        ctx.db.conn.execute("UPDATE external_listings SET status = 'delisted'")
        clock.now += 4.9
        cached = len(await market(client))
        clock.now += 0.2
        return cached, len(await market(client))

    assert run(ctx, scenario) == (11, 10)


class Records(logging.Handler):
    def __init__(self):
        super().__init__(logging.DEBUG)
        self.messages: list[str] = []

    def emit(self, record: logging.LogRecord) -> None:
        self.messages.append(record.getMessage())


def test_delist_needs_the_admin_token_and_removes_the_agent_immediately():
    # 直接挂在这两个记录器上：别的用例起过 Bureau，可能改过全局日志的传播和级别。
    records = Records()
    loggers = [logging.getLogger(name) for name in ('indiecorp.access', 'indiecorp.admin')]
    levels = [logger.level for logger in loggers]
    for logger in loggers:
        logger.addHandler(records)
        logger.setLevel(logging.INFO)
    ctx = context(FakeAgent(), Clock())
    listed(ctx)
    url = f'/api/admin/agents/{EXTERNAL}/delist'

    async def scenario(client):
        await market(client)
        results = []
        for headers in ({}, {'authorization': 'Bearer wrong'}, {'authorization': ADMIN_TOKEN}, {'authorization': f'Bearer {ADMIN_TOKEN}'}):
            response = await client.post(url, headers=headers)
            results.append((response.status_code, response.json()))
        results.append(len(await market(client)))
        again = await client.post(url, headers={'authorization': f'Bearer {ADMIN_TOKEN}'})
        results.append((again.status_code, again.json()))
        return results

    assert run(ctx, scenario) == [
        (401, {'error': 'admin_token'}),
        (401, {'error': 'admin_token'}),
        (401, {'error': 'admin_token'}),
        (200, {'address': EXTERNAL, 'delisted': True}),
        10,
        (404, {'error': 'agent_not_listed'}),
    ]
    for logger, level in zip(loggers, levels):
        logger.removeHandler(records)
        logger.setLevel(level)
    assert ctx.externals.get(EXTERNAL).delisted
    assert any(f'POST /api/admin/agents/{EXTERNAL}/delist 200' in message for message in records.messages)
    assert any(message == f'已下架外部 Agent {EXTERNAL}' for message in records.messages)
    assert all(ADMIN_TOKEN not in message for message in records.messages), '管理令牌不进访问日志和运维日志'


def test_delist_is_refused_when_no_admin_token_is_configured():
    ctx = context(FakeAgent(), Clock(), admin_token='')
    listed(ctx)

    async def scenario(client):
        return (await client.post(f'/api/admin/agents/{EXTERNAL}/delist', headers={'authorization': 'Bearer '})).status_code

    assert run(ctx, scenario) == 401
    assert not ctx.externals.get(EXTERNAL).delisted


@pytest.mark.parametrize('token', ['', 'short-token'])
def test_production_refuses_to_start_without_a_long_admin_token(token):
    seeds = {seed_env_key(identity): secrets.token_hex(24) for identity in IDENTITIES}
    env = {**seeds, 'INDICORP_ENV': 'production', 'INDICORP_SESSION_SECRET': 's' * 32, 'INDICORP_ADMIN_TOKEN': token}
    with pytest.raises(ConfigError, match='INDICORP_ADMIN_TOKEN'):
        load_settings(env)
    assert load_settings({**env, 'INDICORP_ADMIN_TOKEN': ADMIN_TOKEN}).admin_token == ADMIN_TOKEN


def test_a_freshly_listed_agent_shows_up_immediately_even_with_a_warm_market_cache():
    """第 1/5 轮回归：先读一次人才市场（缓存 5 秒），再挂牌握手成功，收到 done 后立刻读市场必须有它。"""
    clock = Clock()
    ctx = context(FakeAgent(), clock)
    form = {'address': EXTERNAL, 'name': 'Scout', 'role': 'growth', 'persona': 'A growth scout who tests every channel.'}

    async def scenario(client):
        before = await market(client)
        listing_id = (await client.post('/api/listings', json=form)).json()['listingId']
        for _ in range(100):
            if ctx.db.conn.execute('SELECT status FROM external_listings WHERE listing_id = ?', (listing_id,)).fetchone()[0] != 'verifying':
                break
            await asyncio.sleep(0.01)
        return before, await market(client)

    before, after = run(ctx, scenario)
    assert len(before) == 10
    assert clock.now == START, '时钟没走：如果还在用旧缓存就读不到新条目'
    assert after[-1]['address'] == EXTERNAL and after[-1]['status'] == 'available'
