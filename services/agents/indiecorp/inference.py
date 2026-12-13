"""推理客户端（TS 3.4、3.5）：ASI:One 为主、Cloudflare Workers AI 兜底，带全局每日预算、全局并发和按 API key 的 10 分钟降级。

整个进程只建一个 InferenceClient，11 个身份共用，所以降级状态、预算和并发都是进程内全局的；测试每次新建，互不污染。
"""

import asyncio
import json
import random
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Protocol

import httpx

from indiecorp import config
from indiecorp.config import LocalSim, Settings

Message = dict[str, str]

LOCAL_SOURCE = 'local-sim'
CLOUDFLARE_SOURCE = f'cf:{config.CLOUDFLARE_MODEL}'


class CounterStore(Protocol):
    """每日预算计数的存储。生产接 SQLite（N08），实现必须保证 `take` 原子。"""

    def take(self, key: str, limit: int) -> bool:
        """计数小于 `limit` 时加 1 并返回 True，否则不变并返回 False。"""
        ...


@dataclass
class MemoryCounterStore:
    counts: dict[str, int] = field(default_factory=dict)

    def take(self, key: str, limit: int) -> bool:
        if self.counts.get(key, 0) >= limit:
            return False
        self.counts[key] = self.counts.get(key, 0) + 1
        return True


@dataclass(frozen=True)
class InferenceLimits:
    timeout_seconds: float = config.LLM_TIMEOUT_SECONDS
    concurrency: int = config.INFERENCE_CONCURRENCY
    asi1_daily: int = config.ASI1_DAILY_LIMIT
    cloudflare_daily: int = config.CLOUDFLARE_DAILY_LIMIT
    degrade_seconds: float = config.DEGRADE_SECONDS


@dataclass(frozen=True)
class InferenceResult:
    ok: bool
    text: str
    #: asi1-mini、asi1、cf:<模型> 或 local-sim；没有拿到文本时为空
    source: str
    latency_ms: int
    #: 失败原因：timeout、budgetExhausted、upstreamError、localSimFail
    reason: str = ''


class ProviderError(Exception):
    """推理接口返回了非 200、没有文本，或者连接失败。"""


LOCAL_TEXT = {
    'zh': '【本地模拟推理】{speaker}的 {kind} 回复：这是本地自测用的占位文本，不来自任何模型。',
    'en': '[Local simulation] {speaker} {kind} reply: placeholder text for local testing, not produced by any model.',
    'ja': '【ローカル模擬推論】{speaker} の {kind} 返信：ローカルテスト用のプレースホルダーで、どのモデルの出力でもありません。',
    'ko': '[로컬 모의 추론] {speaker}의 {kind} 답변: 로컬 테스트용 자리표시 텍스트이며 어떤 모델도 생성하지 않았습니다.',
}


class LocalSimulator:
    """本地模拟推理：按区间随机延时，按「类型:第几次」注入失败，资产请求可返回非法 JSON。"""

    def __init__(self, settings: LocalSim, rng: random.Random):
        self.settings = settings
        self.rng = rng
        self.counts: dict[str, int] = {}

    async def complete(self, kind: str, lang: str, speaker: str) -> str | None:
        self.counts[kind] = self.counts.get(kind, 0) + 1
        low, high = self.settings.delay_ms
        if high:
            await asyncio.sleep(self.rng.uniform(low, high) / 1000)
        if self.counts[kind] in self.settings.fail.get(kind, ()):
            return None
        text = LOCAL_TEXT.get(lang, LOCAL_TEXT['en']).format(speaker=speaker, kind=kind)
        if kind != 'asset':
            return text
        return '{"title": "local-sim", "body": ' if self.settings.bad_json else json.dumps({'title': 'local-sim', 'body': text}, ensure_ascii=False)


class InferenceClient:
    def __init__(
        self,
        settings: Settings,
        *,
        http: httpx.AsyncClient | None = None,
        store: CounterStore | None = None,
        limits: InferenceLimits = InferenceLimits(),
        clock: Callable[[], float] = time.monotonic,
        wall_clock: Callable[[], float] = time.time,
        rng: random.Random | None = None,
    ):
        self.settings = settings
        # 超时由 asyncio 统一控制，排队时间也计入；不跟随重定向。
        self.http = http or httpx.AsyncClient(timeout=None, follow_redirects=False)
        self.store = store or MemoryCounterStore()
        self.limits = limits
        self.clock = clock
        self.wall_clock = wall_clock
        self.local = LocalSimulator(settings.local_sim, rng or random.Random()) if settings.local_sim.enabled else None
        self._slots = asyncio.Semaphore(limits.concurrency)
        self._degraded_until: dict[str, float] = {}

    async def aclose(self) -> None:
        await self.http.aclose()

    def degraded(self) -> bool:
        return self._degraded_until.get(self.settings.asi1_api_key, float('-inf')) > self.clock()

    def _degrade(self) -> None:
        self._degraded_until[self.settings.asi1_api_key] = self.clock() + self.limits.degrade_seconds

    def budget_key(self, provider: str) -> str:
        """每日预算计数的键：推理接口加 UTC 日期。"""
        return f'{provider}:{time.strftime("%Y-%m-%d", time.gmtime(self.wall_clock()))}'

    def _budget(self, provider: str, limit: int) -> bool:
        return self.store.take(self.budget_key(provider), limit)

    async def complete(self, kind: str, messages: list[Message], *, lang: str = 'en', speaker: str = '') -> InferenceResult:
        """生成一段文本。排队、ASI:One 与 Cloudflare 共用一个 12 秒时限；ASI:One 超时或出错都触发 10 分钟降级。"""
        started = time.perf_counter()
        attempt = {'provider': ''}

        def result(text: str | None, source: str = '', reason: str = '') -> InferenceResult:
            latency = int((time.perf_counter() - started) * 1000)
            return InferenceResult(text is not None, text or '', source if text is not None else '', latency, '' if text is not None else reason)

        try:
            async with asyncio.timeout(self.limits.timeout_seconds), self._slots:
                if self.local:
                    return result(await self.local.complete(kind, lang, speaker), LOCAL_SOURCE, 'localSimFail')

                model = config.ASI1_ROAST_MODEL if kind == 'roast' else config.ASI1_STAFF_MODEL
                if not self.degraded() and self._budget('asi1', self.limits.asi1_daily):
                    attempt['provider'] = 'asi1'
                    try:
                        return result(await self._post(config.ASI1_URL, self.settings.asi1_api_key, model, kind, messages), model)
                    except ProviderError:
                        self._degrade()

                attempt['provider'] = 'cloudflare'
                if not self._budget('cloudflare', self.limits.cloudflare_daily):
                    return result(None, reason='budgetExhausted')
                url = config.CLOUDFLARE_URL.format(account_id=self.settings.cf_account_id)
                try:
                    return result(await self._post(url, self.settings.cf_api_token, config.CLOUDFLARE_MODEL, kind, messages), CLOUDFLARE_SOURCE)
                except ProviderError:
                    return result(None, reason='upstreamError')
        except TimeoutError:
            if attempt['provider'] == 'asi1':
                self._degrade()
            return result(None, reason='timeout')

    async def _post(self, url: str, key: str, model: str, kind: str, messages: list[Message]) -> str:
        try:
            response = await self.http.post(
                url,
                headers={'Authorization': f'Bearer {key}'},
                json={'model': model, 'messages': messages, 'max_tokens': config.MAX_OUTPUT_TOKENS[kind]},
            )
        except httpx.HTTPError as error:
            raise ProviderError(type(error).__name__) from error
        if response.status_code != 200:
            raise ProviderError(f'HTTP {response.status_code}')
        try:
            text = response.json()['choices'][0]['message']['content']
        except (ValueError, LookupError, TypeError) as error:
            raise ProviderError('回复不是 OpenAI 兼容格式') from error
        if not isinstance(text, str) or not text.strip():
            raise ProviderError('回复没有文本')
        return text.strip()
