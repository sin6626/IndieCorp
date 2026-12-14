"""N31：明星 Agent 雇佣榜的累计雇佣次数（PRD 14.2）。

官方员工走真实的本地模拟往返（11 个身份 + Bureau），外部员工走假的外部 Agent。断言：
面试、复盘官和失败的请求都不计；同一会话同一 Agent 多次回复只计 1 次；3 个会话各回复过就是 3；
GET /api/market 给官方和外部 uAgent 都返回 hireCount。
"""

import asyncio
from datetime import datetime, timezone

import httpx
from pydantic import TypeAdapter

from indiecorp.api_requests import AgentRequest, run_request
from indiecorp.main import create_app
from indiecorp.stats import hire_counts, record_reply
from test_external import outcome, session, submit
from test_listings import FakeAgent
from test_market import EXTERNAL, Clock, context, listed
from test_market import run as run_market
from test_requests import body, request_context
from test_roundtrip import run

REQUEST = TypeAdapter(AgentRequest)
STATE = {'day': 3, 'cash': 3800, 'mrr': 0, 'nps': 52, 'morale': 70}
DECISION = {'day': 1, 'title': 'Positioning', 'options': [{'id': 'A', 'title': 'Niche'}, {'id': 'B', 'title': 'Mass market'}]}
REQUESTS = {
    'stance': {},
    'asset': {'assetType': 'positioning', 'decision': DECISION, 'choice': 'A'},
    'chat': {'question': 'What worries you most?', 'state': STATE},
    'resignation': {'state': STATE, 'reasons': {'mood': 15, 'runwayDays': 4.5, 'conflictWith': ['Atlas'], 'rejectedInARow': 2}},
    'interview': {'question': 'Why you?'},
}


def test_official_hires_count_sessions_where_an_employee_request_was_answered():
    async def scenario(services):
        ctx = request_context(services)
        events = []

        async def ask(session_id: str, kind: str, agent: str = 'blaze', **extra):
            payload = {**body(kind=kind, agentId=agent, sessionId=session_id), **REQUESTS.get(kind, {}), **extra}
            request_id = f'req_{len(events)}'
            await run_request(ctx, REQUEST.validate_python(payload), request_id, datetime.now(timezone.utc))
            async for text in ctx.events.stream(session_id, None):
                if request_id in text and ('event: agent.text' in text or 'event: request.failed' in text):
                    events.append((session_id, kind, text.split('\n')[1]))
                    break

        # s4：唯一一次私聊在本地模拟里失败两次（含编排服务的 1 次重试），没有回复，不计。
        await ask('s4', 'chat')
        # s1：同一会话里立场、资产、私聊、离职信都回复了，只计 1 次；Mira 只被面试过。
        for kind in ('stance', 'asset', 'chat', 'resignation'):
            await ask('s1', kind)
        await ask('s1', 'interview', 'mira')
        # s2：一次私聊。s3：面试和复盘官不计，再来一次立场。
        await ask('s2', 'chat')
        await ask('s3', 'interview')
        await ask('s3', 'roast', 'roast', summary={'ending': 'A', 'endingDay': 30, 'days': [{'day': 1, 'cash': 4000, 'mrr': 0, 'nps': 50, 'morale': 70}], 'decisions': [], 'team': []})
        await ask('s3', 'stance')

        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=create_app(ctx)), base_url='http://test') as client:
            market = (await client.get('/api/market')).json()['agents']
        return ctx, events, market

    ctx, events, market = run({'INDICORP_LOCAL_SIM_FAIL': 'chat:1,chat:2'}, scenario)
    assert events[0] == ('s4', 'chat', 'event: request.failed')
    assert all(name == 'event: agent.text' for _, _, name in events[1:]), events
    addresses = ctx.official_addresses
    counts = hire_counts(ctx.db)
    assert counts.get(addresses['blaze']) == 3, 's1、s2、s3 各回复过，s4 只有失败的请求'
    assert addresses['mira'] not in counts, '面试不计'
    assert addresses['roast'] not in counts, '复盘官不计'
    assert ctx.db.conn.execute('SELECT COUNT(*) FROM hires').fetchone()[0] == 3
    by_id = {agent['id']: agent['hireCount'] for agent in market}
    assert (by_id['blaze'], by_id['mira'], by_id['roast'], by_id['atlas']) == (3, 0, 0, 0)
    assert all(isinstance(count, int) and count >= 0 for count in by_id.values())


def test_external_hires_count_and_show_up_in_the_market():
    agent = FakeAgent()
    ctx = context(agent, Clock())
    listed(ctx)

    async def scenario(client):
        results = []
        for kind in ('stance', 'chat'):
            auth = await session(client)
            for _ in range(2):  # 同一会话回复两次只计 1 次
                request_id = await submit(client, auth, kind=kind, agentId=EXTERNAL, **REQUESTS[kind])
                results.append((await outcome(ctx, auth['sessionId'], request_id))[-1][0])
        auth = await session(client)
        request_id = await submit(client, auth, kind='interview', agentId=EXTERNAL, **REQUESTS['interview'])
        results.append((await outcome(ctx, auth['sessionId'], request_id))[-1][0])
        agent.reply = None  # 外部 Agent 不回复：失联，不计
        auth = await session(client)
        request_id = await submit(client, auth, kind='stance', agentId=EXTERNAL)
        results.append((await outcome(ctx, auth['sessionId'], request_id))[-1][0])
        agent.reply = 'Back online.'
        auth = await session(client)
        request_id = await submit(client, auth, kind='resignation', agentId=EXTERNAL, **REQUESTS['resignation'])
        results.append((await outcome(ctx, auth['sessionId'], request_id))[-1][0])
        response = await client.get('/api/market')
        await asyncio.sleep(0.05)
        return results, response.json()['agents']

    results, market = run_market(ctx, scenario)
    assert results == ['agent.text'] * 5 + ['request.failed', 'agent.text']
    assert hire_counts(ctx.db) == {EXTERNAL: 3}, '立场、私聊、离职信各 1 个会话；面试和失联的不计'
    entry = next(item for item in market if item['id'] == EXTERNAL)
    assert (entry['official'], entry['hireCount']) == (False, 3)


def test_record_reply_is_idempotent_per_session_and_ignores_non_employee_kinds():
    ctx = context(FakeAgent(), Clock())
    for kind in ('stance', 'stance', 'asset', 'chat', 'resignation', 'interview', 'roast', 'offline_retry'):
        record_reply(ctx.db, 'agent1qx', 'session-a', kind)
    record_reply(ctx.db, 'agent1qx', 'session-b', 'chat')
    record_reply(ctx.db, 'agent1qy', 'session-a', 'interview')
    assert hire_counts(ctx.db) == {'agent1qx': 2}
