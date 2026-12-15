"""N06 验收 1：httpx.MockTransport 覆盖降级、超时、预算、并发排队和推理来源。"""

import asyncio
import json

import httpx
import pytest
from uagents_core.contrib.protocols.chat import MetadataContent

from indiecorp import config
from indiecorp.config import Settings, load_settings
from indiecorp.inference import CLOUDFLARE_SOURCE, LOCAL_SOURCE, InferenceClient, InferenceLimits, MemoryCounterStore
from indiecorp.official_agent import OfficialResponder
from indiecorp.personas import PERSONAS

ORCHESTRATOR = 'agent1qorchestrator'
SETTINGS = Settings(asi1_api_key='asi-key', cf_account_id='acct', cf_api_token='cf-token')
MESSAGES = [{'role': 'user', 'content': 'hi'}]


def ok(text: str) -> httpx.Response:
    return httpx.Response(200, json={'choices': [{'message': {'content': text}}]})


class Upstream:
    """按域名分别回应 ASI:One 和 Cloudflare，记录每次调用。"""

    def __init__(self, asi1=lambda: ok('from asi1'), cloudflare=lambda: ok('from cloudflare')):
        self.respond = {'api.asi1.ai': asi1, 'api.cloudflare.com': cloudflare}
        self.calls: list[str] = []
        self.models: list[str] = []

    async def __call__(self, request: httpx.Request) -> httpx.Response:
        self.calls.append(request.url.host)
        self.models.append(json.loads(request.content)['model'])
        response = self.respond[request.url.host]()
        return await response if asyncio.iscoroutine(response) else response


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def client(upstream: Upstream, **kwargs) -> InferenceClient:
    return InferenceClient(SETTINGS, http=httpx.AsyncClient(transport=httpx.MockTransport(upstream)), **kwargs)


@pytest.mark.parametrize('status', [429, 402, 500, 503])
def test_asi1_error_falls_back_to_cloudflare(status):
    upstream = Upstream(asi1=lambda: httpx.Response(status, json={'error': 'quota'}))

    async def run():
        result = await client(upstream).complete('stance', MESSAGES)
        assert result.ok and result.text == 'from cloudflare'
        assert result.source == CLOUDFLARE_SOURCE == 'cf:@cf/google/gemma-4-26b-a4b-it'
        assert upstream.calls == ['api.asi1.ai', 'api.cloudflare.com']

    asyncio.run(run())


def test_asi1_timeout_fails_without_fallback_and_degrades():
    assert config.LLM_TIMEOUT_SECONDS == 12.0 and InferenceLimits().timeout_seconds == 12.0

    async def slow():
        await asyncio.sleep(5)
        return ok('too late')

    upstream = Upstream(asi1=slow)

    async def run():
        inference = client(upstream, limits=InferenceLimits(timeout_seconds=0.05))
        result = await inference.complete('stance', MESSAGES)
        assert (result.ok, result.reason, result.source, result.text) == (False, 'timeout', '', '')
        assert upstream.calls == ['api.asi1.ai']
        assert inference.degraded()
        assert (await inference.complete('stance', MESSAGES)).source == CLOUDFLARE_SOURCE
        assert upstream.calls == ['api.asi1.ai', 'api.cloudflare.com']

    asyncio.run(run())


def test_degrade_is_shared_by_two_agents_for_ten_minutes_then_asi1_is_retried():
    """Blaze 和 Mira 两个官方 uAgent 共用进程内同一个客户端：Blaze 触发降级后，Mira 直接走 Cloudflare。"""
    failing = {'asi1': True}
    upstream = Upstream(asi1=lambda: httpx.Response(429) if failing['asi1'] else ok('from asi1'))
    clock = Clock()

    async def run():
        inference = client(upstream, clock=clock)
        blaze = OfficialResponder(PERSONAS['blaze'], inference, ORCHESTRATOR)
        mira = OfficialResponder(PERSONAS['mira'], inference, ORCHESTRATOR)

        async def ask(agent: OfficialResponder) -> str:
            reply = await agent.answer_orchestrator('stance please', {'kind': 'stance', 'lang': 'en', 'requestId': 'r'})
            return next(item.metadata for item in reply.content if isinstance(item, MetadataContent))['inferenceSource']

        assert await ask(blaze) == CLOUDFLARE_SOURCE and upstream.calls == ['api.asi1.ai', 'api.cloudflare.com']
        failing['asi1'] = False
        clock.now += config.DEGRADE_SECONDS - 1
        assert await ask(mira) == CLOUDFLARE_SOURCE and upstream.calls[2:] == ['api.cloudflare.com']
        clock.now += 1
        assert await ask(mira) == 'asi1-mini' and upstream.calls[3:] == ['api.asi1.ai']

    asyncio.run(run())


def test_daily_budgets_switch_to_cloudflare_then_refuse():
    upstream = Upstream()
    store = MemoryCounterStore()

    async def run():
        inference = client(upstream, store=store, limits=InferenceLimits(asi1_daily=2, cloudflare_daily=1))
        sources = [(await inference.complete('stance', MESSAGES)).source for _ in range(3)]
        assert sources == ['asi1-mini', 'asi1-mini', CLOUDFLARE_SOURCE]
        refused = await inference.complete('stance', MESSAGES)
        assert (refused.ok, refused.reason) == (False, 'budgetExhausted')
        assert len(upstream.calls) == 3, '两份预算都用完后不再发出请求'
        assert sorted(store.counts.values()) == [1, 2]

    asyncio.run(run())


def test_requests_over_the_concurrency_limit_queue():
    gate = asyncio.Event()
    in_flight = {'now': 0, 'max': 0}

    async def held():
        in_flight['now'] += 1
        in_flight['max'] = max(in_flight['max'], in_flight['now'])
        await gate.wait()
        in_flight['now'] -= 1
        return ok('done')

    upstream = Upstream(asi1=held)

    async def run():
        inference = client(upstream, limits=InferenceLimits(concurrency=2))
        tasks = [asyncio.create_task(inference.complete('stance', MESSAGES)) for _ in range(3)]
        await asyncio.sleep(0.05)
        assert in_flight['now'] == 2 and len(upstream.calls) == 2, '第 3 个请求在排队'
        gate.set()
        results = await asyncio.gather(*tasks)
        assert all(result.ok for result in results) and in_flight['max'] == 2 and len(upstream.calls) == 3

    asyncio.run(run())


def test_inference_source_is_truthful():
    upstream = Upstream()

    async def run():
        inference = client(upstream)
        assert (await inference.complete('stance', MESSAGES)).source == 'asi1-mini'
        assert (await inference.complete('roast', MESSAGES)).source == 'asi1-mini'
        assert upstream.models == ['asi1-mini', 'asi1-mini']

        local = InferenceClient(load_settings({'INDICORP_LOCAL_SIM_INFERENCE': '1'}))
        result = await local.complete('stance', MESSAGES, lang='zh', speaker='Blaze')
        assert result.ok and result.source == LOCAL_SOURCE and '本地模拟推理' in result.text
        assert len(upstream.calls) == 2, '本地模拟不调用外部推理接口'

    asyncio.run(run())


def test_roast_uses_the_fast_staff_model_and_never_degrades_the_site():
    """生产事故回归：复盘官曾用 asi1，800 token 的复盘超过 12 秒时限，4 次全部未送达，还把全站降级到 Cloudflare 10 分钟。"""
    assert config.ASI1_ROAST_MODEL == config.ASI1_STAFF_MODEL == 'asi1-mini'
    bodies: list[dict] = []

    async def asi1(request: httpx.Request) -> httpx.Response:
        bodies.append(json.loads(request.content))
        return ok('这家公司 30 天烧掉了……')

    async def run():
        inference = InferenceClient(SETTINGS, http=httpx.AsyncClient(transport=httpx.MockTransport(asi1)))
        result = await inference.complete('roast', MESSAGES, lang='zh')
        assert (result.ok, result.source, result.reason, result.text) == (True, 'asi1-mini', '', '这家公司 30 天烧掉了……')
        assert not inference.degraded()

    asyncio.run(run())
    assert [(body['model'], body['max_tokens']) for body in bodies] == [('asi1-mini', config.MAX_OUTPUT_TOKENS['roast'])]


def test_unusable_reply_counts_as_upstream_error():
    upstream = Upstream(asi1=lambda: ok('  '), cloudflare=lambda: httpx.Response(200, json={'unexpected': True}))

    async def run():
        result = await client(upstream).complete('stance', MESSAGES)
        assert (result.ok, result.reason) == (False, 'upstreamError')

    asyncio.run(run())


def test_bad_json_only_affects_local_asset_requests():
    async def run():
        inference = InferenceClient(load_settings({'INDICORP_LOCAL_SIM_BAD_JSON': '1'}))
        asset = await inference.complete('asset', MESSAGES)
        stance = await inference.complete('stance', MESSAGES)
        assert asset.ok and asset.source == LOCAL_SOURCE
        with pytest.raises(ValueError):
            json.loads(asset.text)
        assert stance.ok and not stance.text.startswith('{')

    asyncio.run(run())


def test_local_sim_fail_counts_requests_in_arrival_order_even_when_delays_differ():
    class Delays:
        """第 1 个请求延时 60 毫秒，第 2 个 0 毫秒：第 2 个先完成。"""

        def __init__(self):
            self.values = [60, 0]

        def uniform(self, _low, _high):
            return self.values.pop(0)

    async def run():
        settings = load_settings({'INDICORP_LOCAL_SIM_FAIL': 'stance:1', 'INDICORP_LOCAL_SIM_DELAY_MS': '0,60'})
        inference = InferenceClient(settings, rng=Delays())
        first, second = await asyncio.gather(inference.complete('stance', MESSAGES), inference.complete('stance', MESSAGES))
        assert not first.ok
        assert second.ok and second.source == LOCAL_SOURCE

    asyncio.run(run())
