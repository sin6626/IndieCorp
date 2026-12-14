"""决策日立场延迟基准（PRD 16「立场延迟」、21「第 1 条立场延迟」，TASKS N34）。

    uv run python -B scripts/bench_stances.py [--base-url http://127.0.0.1:8000] [--runs 30] [--lang en] [--timeout 30] [--out report.md]

走真实接口：先 POST /api/session 签发 1 个对局会话，开着它的事件流（SSE），再连续模拟 N 个决策日。
每个决策日像网页一样同时给 2~3 名倡议者各发 1 个 stance 请求（3、2、3、2… 交替），记下每个请求的回执、
第 1 条立场到达和全部立场到齐的耗时。30 轮约 75 个请求，在单局 120 次以内，整个基准只开 1 局，不撞每 IP 每小时 6 局的限流。

耗时都从这一轮发出第 1 个请求前开始算，到事件流里收到 agent.text 为止，包含 HTTP、编排服务、uAgent 往返和推理。
P50 / P90 用最近秩法（第 ceil(p × n) 个）。阈值取 config.py 的 FIRST_STANCE_P50_SECONDS、FIRST_STANCE_P90_SECONDS。
"""

import argparse
import asyncio
import json
import math
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path

import httpx

from indiecorp import config

SPEAKERS = ('blaze', 'mira', 'atlas', 'juno', 'lex', 'pip', 'rex', 'nova', 'forge')
IDEA = {'name': 'RelayPost', 'oneLiner': 'Write one product update and post it everywhere.', 'targetUsers': 'indie developers'}
DECISION = {
    'day': 1,
    'title': 'Positioning',
    'options': [{'id': 'A', 'title': 'Go deep on one niche'}, {'id': 'B', 'title': 'Cast a wide net'}, {'id': 'C', 'title': 'Build a tech moat'}],
}
TERMINAL = ('agent.text', 'request.failed')


@dataclass
class Request:
    request_id: str
    speaker: str
    acked_ms: float | None = None
    text_ms: float | None = None
    failed: str | None = None
    source: str | None = None


@dataclass
class Round:
    index: int
    requests: list[Request] = field(default_factory=list)

    @property
    def failures(self) -> int:
        return sum(1 for request in self.requests if request.text_ms is None)

    @property
    def first_ms(self) -> float | None:
        arrived = [request.text_ms for request in self.requests if request.text_ms is not None]
        return min(arrived) if arrived else None

    @property
    def all_ms(self) -> float | None:
        """全部倡议者的立场都到齐的耗时；有失败就没有这个数。"""
        return None if self.failures else max(request.text_ms for request in self.requests)


def percentile(values: list[float], p: float) -> float | None:
    """最近秩法：排序后取第 ceil(p/100 × n) 个；空列表为 None。"""
    if not values:
        return None
    ordered = sorted(values)
    return ordered[max(1, math.ceil(p / 100 * len(ordered))) - 1]


class EventStream:
    """读对局事件流：按 requestId 记下每个事件的到达时间（monotonic），到达时唤醒等待者。"""

    def __init__(self) -> None:
        self.events: dict[str, dict[str, tuple[float, dict]]] = {}
        self.changed = asyncio.Condition()
        #: 连上就会先收到一帧 system.status：连上之后再开始计时，事件到达时间才准
        self.connected = asyncio.Event()

    async def read(self, client: httpx.AsyncClient, url: str) -> None:
        async with client.stream('GET', url, timeout=None) as response:
            response.raise_for_status()
            name, data = None, None
            async for line in response.aiter_lines():
                if line.startswith('event: '):
                    name = line[7:]
                elif line.startswith('data: '):
                    data = json.loads(line[6:])
                elif line == '' and name and data is not None:
                    await self.record(name, data)
                    name, data = None, None

    async def record(self, name: str, data: dict) -> None:
        self.connected.set()
        request_id = data.get('requestId')
        if not request_id:
            return
        async with self.changed:
            self.events.setdefault(request_id, {}).setdefault(name, (time.monotonic(), data))
            self.changed.notify_all()

    async def wait(self, request_ids: list[str], timeout: float) -> None:
        def settled() -> bool:
            return all(any(name in self.events.get(request_id, {}) for name in TERMINAL) for request_id in request_ids)

        async with self.changed:
            await asyncio.wait_for(self.changed.wait_for(settled), timeout)


async def run_round(client: httpx.AsyncClient, stream: EventStream, auth: dict, index: int, lang: str, timeout: float) -> Round:
    count = 3 if index % 2 == 0 else 2
    speakers = [SPEAKERS[(index * 3 + offset) % len(SPEAKERS)] for offset in range(count)]
    started = time.monotonic()

    async def ask(speaker: str, option: str) -> str:
        body = {**auth, 'agentId': speaker, 'lang': lang, 'idea': IDEA, 'kind': 'stance', 'decision': {**DECISION, 'day': index + 1}, 'option': option}
        response = await client.post('/api/requests', json=body)
        response.raise_for_status()
        return response.json()['requestId']

    request_ids = await asyncio.gather(*(ask(speaker, 'ABC'[slot]) for slot, speaker in enumerate(speakers)))
    current = Round(index + 1, [Request(request_id, speaker) for request_id, speaker in zip(request_ids, speakers)])
    try:
        await stream.wait(list(request_ids), timeout)
    except TimeoutError:
        pass
    for request in current.requests:
        events = stream.events.get(request.request_id, {})
        if 'request.acked' in events:
            request.acked_ms = (events['request.acked'][0] - started) * 1000
        if 'agent.text' in events and events['agent.text'][1]['agentId'] != request.speaker:
            request.failed = 'wrongSpeaker'  # 事件流把别人的回复归到了这个请求上
        elif 'agent.text' in events:
            at, data = events['agent.text']
            request.text_ms = (at - started) * 1000
            request.source = data['meta']['inferenceSource']
        else:
            request.failed = events['request.failed'][1]['reason'] if 'request.failed' in events else 'timeout'
    return current


def summarize(rounds: list[Round]) -> dict:
    firsts = [r.first_ms for r in rounds if r.first_ms is not None]
    alls = [r.all_ms for r in rounds if r.all_ms is not None]
    sources: dict[str, int] = {}
    for request in (request for r in rounds for request in r.requests):
        if request.source:
            sources[request.source] = sources.get(request.source, 0) + 1
    p50, p90 = percentile(firsts, 50), percentile(firsts, 90)
    return {
        'rounds': len(rounds),
        'requests': sum(len(r.requests) for r in rounds),
        'roundsWithFirstStance': len(firsts),
        'roundsComplete': len(alls),
        'failedRequests': sum(r.failures for r in rounds),
        'first': {'p50': p50, 'p90': p90, 'max': max(firsts) if firsts else None},
        'all': {'p50': percentile(alls, 50), 'p90': percentile(alls, 90), 'max': max(alls) if alls else None},
        'inferenceSources': sources,
        'thresholds': {'p50': config.FIRST_STANCE_P50_SECONDS * 1000, 'p90': config.FIRST_STANCE_P90_SECONDS * 1000},
        'pass': p50 is not None and p90 is not None and p50 <= config.FIRST_STANCE_P50_SECONDS * 1000 and p90 <= config.FIRST_STANCE_P90_SECONDS * 1000,
    }


def ms(value: float | None) -> str:
    return '—' if value is None else f'{value:.0f}'


def markdown(base_url: str, lang: str, rounds: list[Round], summary: dict) -> str:
    first, every, limit = summary['first'], summary['all'], summary['thresholds']
    lines = [
        f'- 编排服务：`{base_url}`，语言 `{lang}`，{summary["rounds"]} 个决策日共 {summary["requests"]} 个 stance 请求（每轮 2~3 名倡议者并发），1 个对局会话',
        f'- 失败请求：{summary["failedRequests"]}；收到第 1 条立场的轮数 {summary["roundsWithFirstStance"]}，全员到齐的轮数 {summary["roundsComplete"]}',
        f'- 推理来源：{", ".join(f"{name} × {count}" for name, count in summary["inferenceSources"].items()) or "—"}',
        '',
        '| 指标 | P50 (ms) | P90 (ms) | Max (ms) | 阈值 |',
        '| --- | --- | --- | --- | --- |',
        f'| 第 1 条立场 | {ms(first["p50"])} | {ms(first["p90"])} | {ms(first["max"])} | P50 ≤ {limit["p50"]:.0f}，P90 ≤ {limit["p90"]:.0f}：{"通过" if summary["pass"] else "未通过"} |',
        f'| 全员立场到齐 | {ms(every["p50"])} | {ms(every["p90"])} | {ms(every["max"])} | 只报告 |',
        '',
        '| 决策日 | 倡议者 | 回执 (ms) | 第 1 条 (ms) | 全员到齐 (ms) | 失败 | 推理来源 |',
        '| --- | --- | --- | --- | --- | --- | --- |',
    ]
    for r in rounds:
        acks = ' / '.join(ms(request.acked_ms) for request in r.requests)
        failed = ', '.join(f'{request.speaker}:{request.failed}' for request in r.requests if request.failed) or '0'
        sources = ' / '.join(sorted({request.source for request in r.requests if request.source})) or '—'
        lines.append(f'| {r.index} | {", ".join(request.speaker for request in r.requests)} | {acks} | {ms(r.first_ms)} | {ms(r.all_ms)} | {failed} | {sources} |')
    return '\n'.join(lines) + '\n'


async def bench(base_url: str, runs: int, lang: str, timeout: float) -> tuple[list[Round], dict]:
    async with httpx.AsyncClient(base_url=base_url, timeout=timeout, trust_env=False) as client:
        issued = (await client.post('/api/session')).raise_for_status().json()
        auth = {'sessionId': issued['sessionId'], 'token': issued['token']}
        stream = EventStream()
        reader = asyncio.create_task(stream.read(client, f'/api/sessions/{issued["sessionId"]}/events?token={issued["token"]}'))
        try:
            await asyncio.wait_for(stream.connected.wait(), timeout)
            rounds = []
            for index in range(runs):
                rounds.append(await run_round(client, stream, auth, index, lang, timeout))
                print(f'决策日 {index + 1:2d}：第 1 条 {ms(rounds[-1].first_ms)} ms，全员到齐 {ms(rounds[-1].all_ms)} ms，失败 {rounds[-1].failures}', flush=True)
        finally:
            reader.cancel()
    return rounds, summarize(rounds)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split('\n', 1)[0])
    parser.add_argument('--base-url', default='http://127.0.0.1:8000')
    parser.add_argument('--runs', type=int, default=30)
    parser.add_argument('--lang', default='en', choices=('zh', 'en', 'ja', 'ko'))
    parser.add_argument('--timeout', type=float, default=30.0, help='每个决策日最多等多少秒')
    parser.add_argument('--out', type=Path, help='报告文件：.json 写 JSON，其他写 Markdown')
    args = parser.parse_args()
    if args.runs * 3 > config.SESSION_REQUEST_LIMIT:
        print(f'--runs {args.runs} 最多要 {args.runs * 3} 个请求，超过单局上限 {config.SESSION_REQUEST_LIMIT}', file=sys.stderr)
        return 2
    rounds, summary = asyncio.run(bench(args.base_url, args.runs, args.lang, args.timeout))
    report = markdown(args.base_url, args.lang, rounds, summary)
    print('\n' + report)
    if args.out:
        rows = [{'day': r.index, 'requests': [vars(request) for request in r.requests], 'firstMs': r.first_ms, 'allMs': r.all_ms} for r in rounds]
        args.out.write_text(json.dumps({'summary': summary, 'rounds': rows}, ensure_ascii=False, indent=2) if args.out.suffix == '.json' else report)
    return 0 if summary['pass'] else 1


if __name__ == '__main__':
    sys.exit(main())
