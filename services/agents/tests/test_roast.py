"""N22 验收 1、2（服务端）：复盘官 roast 请求只收结构化摘要，提示词里没有立场原文和外部回复；本地模拟下结局后 20 秒内收到复盘。"""

import asyncio
import json
import secrets
import time
from datetime import datetime, timezone
from pathlib import Path

import httpx
from pydantic import TypeAdapter

from indiecorp import IDENTITIES, seed_env_key
from indiecorp.api_requests import AgentRequest, run_request
from indiecorp.bureau import official_addresses
from indiecorp.config import load_settings
from indiecorp.db import Database
from indiecorp.http import AppContext
from indiecorp.inference import InferenceClient
from indiecorp.limits import Limits
from indiecorp.main import create_app
from indiecorp.prompts import build_prompt
from test_requests import request_context, take
from test_roundtrip import run

FIXTURE = json.loads((Path(__file__).resolve().parents[3] / 'contracts' / 'fixtures' / 'request.roast.json').read_text())
REQUEST = TypeAdapter(AgentRequest)


def test_roast_prompt_is_built_only_from_the_structured_summary():
    request = REQUEST.validate_python(FIXTURE)
    prompt = build_prompt(request)
    assert 'post-mortem' in prompt and 'at most 450 characters' in prompt
    assert 'Quote at least 3 specific numbers' in prompt and 'name at least 2 specific decisions' in prompt
    data = json.loads(prompt.split('<data>\n', 1)[1].rsplit('\n</data>', 1)[0])
    assert set(data) == {'idea', 'ending', 'endingDay', 'days', 'decisions', 'team'}
    assert data['decisions'][1] == {'day': 7, 'title': '定价拍板', 'choice': '标准订阅 $29/月'}


def api(tmp_path) -> tuple[AppContext, httpx.AsyncClient]:
    seeds = {seed_env_key(identity): secrets.token_hex(24) for identity in IDENTITIES}
    settings = load_settings(seeds)
    db = Database(tmp_path / 'indiecorp.sqlite3')
    return AppContext(settings, db, Limits(db), InferenceClient(settings), official_addresses(settings))


def test_roast_accepts_no_free_text_and_only_goes_to_the_roast_agent(tmp_path):
    ctx = api(tmp_path)

    async def scenario():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=create_app(ctx)), base_url='http://test') as client:
            issued = (await client.post('/api/session')).json()
            auth = {'sessionId': issued['sessionId'], 'token': issued['token']}

            async def post(change):
                payload = json.loads(json.dumps({**FIXTURE, **auth}))
                change(payload)
                response = await client.post('/api/requests', json=payload)
                return response.status_code, response.json()

            return [
                await post(lambda p: p.update(stances=[{'day': 1, 'text': 'STANCE-MARKER'}])),
                await post(lambda p: p['summary'].update(quotes=['EXTERNAL-REPLY-MARKER'])),
                await post(lambda p: p['summary']['decisions'][0].update(stance='STANCE-MARKER')),
                await post(lambda p: p.update(agentId='blaze')),
                await post(lambda p: p.update(kind='interview', question='Hi?') or p.pop('summary')),
            ]

    assert asyncio.run(scenario()) == [
        (400, {'error': 'bad_request'}),
        (400, {'error': 'bad_request'}),
        (400, {'error': 'bad_request'}),
        (400, {'error': 'bad_request'}),
        (400, {'error': 'bad_request'}),
    ]
    ctx.db.close()


def test_local_sim_roast_arrives_well_within_twenty_seconds():
    async def scenario(services):
        ctx = request_context(services)
        started = time.monotonic()
        await run_request(ctx, REQUEST.validate_python(FIXTURE), 'req_roast', datetime.now(timezone.utc))
        events = await take(ctx.events.stream(FIXTURE['sessionId'], None), 2)
        return events, time.monotonic() - started

    events, elapsed = run({}, scenario)
    data = json.loads(events[-1].split('data: ', 1)[1])
    assert events[-1].split('\n')[1] == 'event: agent.text'
    assert data['kind'] == 'roast' and data['agentId'] == 'roast' and data['text'].startswith('【本地模拟推理】Roast的毒舌复盘：')
    assert data['meta']['inferenceSource'] == 'local-sim'
    assert elapsed < 20
