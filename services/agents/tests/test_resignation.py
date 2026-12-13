"""N26：离职信 resignation（PRD 6.8、8.3）与危机日资产（PRD 10.1）。

离职信只收结构化的原因素材；本地模拟按 4 种语言给顶格长度的信件；外部员工的离职信截断到 1,200 字符、失败按失联报。
危机资产就是 pricing 和 objection_reply：定价之前的现金告急不带 newUserPrice，主推档保留模型给的月价。
"""

import asyncio
import json
import secrets
from datetime import datetime, timezone
from pathlib import Path

import httpx
import pytest
from pydantic import TypeAdapter

from indiecorp import IDENTITIES, seed_env_key
from indiecorp.api_requests import AgentRequest, run_request
from indiecorp.assets import parse_asset
from indiecorp.bureau import official_addresses
from indiecorp.config import load_settings
from indiecorp.db import Database
from indiecorp.http import AppContext
from indiecorp.inference import InferenceClient
from indiecorp.limits import Limits
from indiecorp.local_sim_templates import MAX_CJK_CHARS, MAX_EN_WORDS, local_asset
from indiecorp.main import create_app
from indiecorp.prompts import build_prompt
from test_external import FakeAgent, outcome, sent_text, session
from test_market import EXTERNAL, Clock, context, listed
from test_market import run as run_external
from test_requests import request_context, take
from test_roundtrip import run

FIXTURES = Path(__file__).resolve().parents[3] / 'contracts' / 'fixtures'
RESIGNATION = json.loads((FIXTURES / 'request.resignation.json').read_text())
CRISIS_ASSET = json.loads((FIXTURES / 'request.asset.crisis.json').read_text())
REQUEST = TypeAdapter(AgentRequest)
LEADS = {
    'zh': '【本地模拟推理】Blaze的离职信：',
    'en': '[Local simulation] Blaze resignation letter:',
    'ja': '【ローカル模擬推論】Blazeの退職届：',
    'ko': '[로컬 모의 추론] Blaze의 사직서: ',
}


def data_of(prompt: str) -> dict:
    return json.loads(prompt.split('<data>\n', 1)[1].rsplit('\n</data>', 1)[0])


def test_resignation_prompt_uses_only_the_structured_reasons():
    prompt = build_prompt(REQUEST.validate_python(RESIGNATION))
    assert 'resignation letter' in prompt and 'at most 80 words' in prompt
    assert 'the colleague you clash with, the cash runway, or how many times in a row your proposals were turned down' in prompt
    data = data_of(prompt)
    assert set(data) == {'idea', 'state', 'reasons'}
    assert data['reasons'] == {'mood': 17.4, 'runwayDays': 4.2, 'conflictWith': ['Atlas', 'agent1qdl7…vtd7u'], 'rejectedInARow': 3}
    zh = build_prompt(REQUEST.validate_python({**RESIGNATION, 'lang': 'zh'}))
    assert 'at most 150 characters' in zh and 'Write in Simplified Chinese.' in zh


def app_context(tmp_path) -> AppContext:
    settings = load_settings({seed_env_key(identity): secrets.token_hex(24) for identity in IDENTITIES})
    db = Database(tmp_path / 'indiecorp.sqlite3')
    return AppContext(settings, db, Limits(db), InferenceClient(settings), official_addresses(settings))


def test_resignation_rejects_free_text_and_the_roast_agent(tmp_path):
    ctx = app_context(tmp_path)

    async def scenario():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=create_app(ctx)), base_url='http://test') as client:
            issued = (await client.post('/api/session')).json()
            auth = {'sessionId': issued['sessionId'], 'token': issued['token']}

            async def post(change):
                payload = json.loads(json.dumps({**RESIGNATION, **auth}))
                change(payload)
                response = await client.post('/api/requests', json=payload)
                return response.status_code, response.json()

            return [
                await post(lambda p: None),
                await post(lambda p: p['reasons'].update(lastStance='STANCE-MARKER')),
                await post(lambda p: p.update(letter='EXTERNAL-REPLY-MARKER')),
                await post(lambda p: p['reasons'].update(conflictWith=['x' * 41])),
                await post(lambda p: p['reasons'].update(rejectedInARow=11)),
                await post(lambda p: p['reasons'].update(mood=101)),
                await post(lambda p: p.update(agentId='roast')),
            ]

    statuses = asyncio.run(scenario())
    assert statuses[0][0] == 202
    assert statuses[1:] == [(400, {'error': 'bad_request'})] * 6
    ctx.db.close()


@pytest.mark.parametrize('lang', ['zh', 'en', 'ja', 'ko'])
def test_local_sim_resignation_letter_fills_the_length_limit_in_every_language(lang):
    async def scenario(services):
        ctx = request_context(services)
        await run_request(ctx, REQUEST.validate_python({**RESIGNATION, 'lang': lang, 'sessionId': 's1'}), 'req_quit', datetime.now(timezone.utc))
        return await take(ctx.events.stream('s1', None), 2)

    events = run({}, scenario)
    assert events[-1].split('\n')[1] == 'event: agent.text'
    data = json.loads(events[-1].split('data: ', 1)[1])
    assert (data['kind'], data['agentId']) == ('resignation', 'blaze')
    assert data['text'].startswith(LEADS[lang])
    assert len(data['text'].split()) == MAX_EN_WORDS if lang == 'en' else len(data['text']) == MAX_CJK_CHARS
    assert '我支持这个方向' not in data['text'] and 'I back this direction' not in data['text'], '离职信不复用立场的填充文本'
    assert set(data['meta']) == {'messageId', 'address', 'inferenceSource', 'latencyMs', 'ackAt', 'requestedAt', 'lang'}
    assert (data['meta']['inferenceSource'], data['meta']['lang']) == ('local-sim', lang)


def test_external_resignation_is_truncated_and_failures_count_as_unresponsive():
    long_agent = FakeAgent(reply='我不干了' * 500)
    ctx = context(long_agent, Clock())
    listed(ctx)
    payload = {key: value for key, value in RESIGNATION.items() if key not in ('sessionId', 'token', 'agentId')}

    async def letter(client):
        auth = await session(client)
        response = await client.post('/api/requests', json={**payload, **auth, 'agentId': EXTERNAL})
        return await outcome(ctx, auth['sessionId'], response.json()['requestId'])

    events = run_external(ctx, letter)
    text = events[-1][1]
    assert events[-1][0] == 'agent.text' and text['kind'] == 'resignation'
    assert text['external'] is True and text['text'] == ('我不干了' * 500)[:1200]
    prompt = sent_text(long_agent.requests[0])
    assert prompt.startswith('You are Scout, hired as the Growth Hacker') and 'resignation letter' in prompt

    silent = context(FakeAgent(reply=None), Clock())
    listed(silent)

    async def unanswered(client):
        auth = await session(client)
        response = await client.post('/api/requests', json={**payload, **auth, 'agentId': EXTERNAL})
        return await outcome(silent, auth['sessionId'], response.json()['requestId'])

    failed = run_external(silent, unanswered)
    assert failed[-1][0] == 'request.failed' and failed[-1][1]['statusKey'] == 'agent.unresponsive'


def test_crisis_pricing_before_launch_keeps_the_model_price():
    request = REQUEST.validate_python(CRISIS_ASSET)
    assert request.newUserPrice is None
    prompt = build_prompt(request)
    assert 'No price is set yet, so propose a monthlyPrice for every tier.' in prompt
    assert data_of(prompt)['decision']['title'] == 'Cash crunch'
    priced = build_prompt(REQUEST.validate_python({**CRISIS_ASSET, 'newUserPrice': 29}))
    assert 'The game replaces its monthlyPrice with the current price newUserPrice from the data.' in priced

    sample = local_asset('pricing', 'en')
    assert parse_asset('pricing', json.dumps(sample), None)['tiers'][1]['monthlyPrice'] == 29, '没有单价时保留模型给的月价'
    assert parse_asset('pricing', json.dumps(sample), 31.5)['tiers'][1]['monthlyPrice'] == 31.5


@pytest.mark.parametrize(
    ('asset_type', 'title', 'price'),
    [('pricing', 'Cash crunch', None), ('pricing', 'Big client on the line', 29), ('objection_reply', 'Review storm', None), ('objection_reply', 'Outage', None)],
    ids=['cashCrunch', 'bigDeal', 'reviewStorm', 'outage'],
)
def test_local_sim_crisis_assets_parse_with_the_prd_structure(asset_type, title, price):
    payload = {**CRISIS_ASSET, 'sessionId': 's1', 'assetType': asset_type, 'decision': {**CRISIS_ASSET['decision'], 'title': title}}
    if price is not None:
        payload['newUserPrice'] = price

    async def scenario(services):
        ctx = request_context(services)
        await run_request(ctx, REQUEST.validate_python(payload), 'req_crisis', datetime.now(timezone.utc))
        return await take(ctx.events.stream('s1', None), 2)

    data = json.loads(run({}, scenario)[-1].split('data: ', 1)[1])
    assert data['kind'] == 'asset' and data['structureIncomplete'] is False
    if asset_type == 'pricing':
        recommended = next(tier for tier in data['asset']['tiers'] if tier['name'] == data['asset']['recommendedTier'])
        assert recommended['monthlyPrice'] == (price if price is not None else 29)
    else:
        assert len(data['asset']['items']) == 3
