"""N09 验收 5：7 类资产结构校验、坏 JSON 重试 1 次后标 structureIncomplete、pricing 主推价等于 newUserPrice。"""

import json
import logging
from datetime import datetime, timezone

import pytest
from pydantic import TypeAdapter

from indiecorp.api_requests import AgentRequest, run_request
from indiecorp.assets import GENERATED, SCHEMAS, parse_asset
from indiecorp.bureau import Services
from indiecorp.local_sim_templates import local_asset
from test_requests import IDEA, request_context, take
from test_roundtrip import run

REQUEST = TypeAdapter(AgentRequest)


@pytest.mark.parametrize('lang', ['zh', 'en', 'ja', 'ko'])
def test_every_local_sample_is_a_valid_asset(lang):
    assert set(SCHEMAS) == {'positioning', 'launch_post', 'pricing', 'objection_reply', 'landing_hero', 'competitor_counter', 'chat_note'}
    for asset_type in SCHEMAS:
        sample = json.dumps(local_asset(asset_type, lang), ensure_ascii=False)
        assert parse_asset(asset_type, sample, 29) is not None, (asset_type, lang)


def test_structure_checks():
    good = {'competitor': 'BigCo', 'differentiators': ['fast', 'cheap', 'kind'], 'slogan': 'Ship daily'}
    assert parse_asset('competitor_counter', f'```json\n{json.dumps({**good, "extra": 1})}\n```') == good, '容忍代码块，丢掉多余的键'
    assert parse_asset('competitor_counter', json.dumps({**good, 'differentiators': []})) is None
    assert parse_asset('competitor_counter', json.dumps({**good, 'slogan': '  '})) is None
    assert parse_asset('competitor_counter', json.dumps({**good, 'slogan': 3})) is None
    assert parse_asset('competitor_counter', 'not json at all') is None
    assert parse_asset('objection_reply', json.dumps({'items': [{'objection': 'pricey'}]})) is None


def test_pricing_recommended_tier_takes_the_new_user_price():
    pricing = local_asset('pricing', 'en')
    asset = parse_asset('pricing', json.dumps(pricing), 31.5)
    assert {tier['name']: tier['monthlyPrice'] for tier in asset['tiers']} == {'Starter': 9, 'Pro': 31.5, 'Team': 79}
    assert parse_asset('pricing', json.dumps({**pricing, 'recommendedTier': 'Enterprise'}), 29) is None
    # 定价之前（D2~D6 的现金告急）没有新用户单价：主推档保留模型给的月价。
    assert parse_asset('pricing', json.dumps(pricing), None) == pricing


def asset_request(asset_type: str, **extra):
    payload = {'sessionId': 's1', 'token': 't', 'agentId': 'mira', 'lang': 'en', 'idea': IDEA, 'kind': 'asset', 'assetType': asset_type, **extra}
    return REQUEST.validate_python(payload)


def run_asset(env: dict[str, str], request) -> tuple[dict, list[str]]:
    sent: list[str] = []

    class Sent(logging.Handler):
        def emit(self, record):
            if '"event": "sent"' in record.getMessage():
                sent.append(record.getMessage())

    async def scenario(services: Services):
        ctx = request_context(services)
        await run_request(ctx, request, 'req_asset', datetime.now(timezone.utc))
        frames = await take(ctx.events.stream('s1', None), 2)
        return json.loads(frames[-1].split('data: ', 1)[1])

    logger = logging.getLogger('indiecorp.audit')
    handler, previous = Sent(), logger.level
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)
    try:
        return run(env, scenario), sent
    finally:
        logger.removeHandler(handler)
        logger.setLevel(previous)


def test_bad_json_asset_is_retried_once_then_marked_structure_incomplete():
    text, sent = run_asset({'INDICORP_LOCAL_SIM_BAD_JSON': '1'}, asset_request('landing_hero'))
    assert len(sent) == 2, '结构校验失败后重试 1 次'
    assert text['structureIncomplete'] is True and text['asset'] is None
    assert text['text'].startswith('{"local-sim"'), '保存原始文本'


def test_local_pricing_asset_uses_the_session_price():
    text, sent = run_asset({}, asset_request('pricing', newUserPrice=29))
    assert len(sent) == 1 and text['structureIncomplete'] is False
    recommended = next(tier for tier in text['asset']['tiers'] if tier['name'] == text['asset']['recommendedTier'])
    assert recommended['monthlyPrice'] == 29
    assert GENERATED == ('positioning', 'launch_post', 'pricing', 'objection_reply', 'landing_hero', 'competitor_counter')
