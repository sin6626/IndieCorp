"""N34：立场延迟基准脚本的统计口径（最近秩 P50/P90、只统计到达的立场、全员到齐要求零失败）。"""

import importlib.util
from pathlib import Path

SPEC = importlib.util.spec_from_file_location('bench_stances', Path(__file__).resolve().parents[1] / 'scripts' / 'bench_stances.py')
bench = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(bench)


def test_percentile_is_nearest_rank():
    values = [float(v) for v in range(1, 31)]
    assert (bench.percentile(values, 50), bench.percentile(values, 90), bench.percentile(values, 100)) == (15.0, 27.0, 30.0)
    assert bench.percentile([5.0], 90) == 5.0
    assert bench.percentile([], 50) is None


def test_summary_counts_first_stance_and_complete_rounds_separately():
    def request(speaker, text_ms=None, failed=None, source='local-sim'):
        return bench.Request(f'req-{speaker}', speaker, acked_ms=1.0, text_ms=text_ms, failed=failed, source=source if text_ms else None)

    rounds = [
        bench.Round(1, [request('blaze', 120.0), request('mira', 300.0), request('atlas', 200.0)]),
        bench.Round(2, [request('juno', 900.0), request('lex', failed='timeout')]),
        bench.Round(3, [request('pip', failed='noReply'), request('rex', failed='noReply')]),
    ]
    assert [(r.first_ms, r.all_ms, r.failures) for r in rounds] == [(120.0, 300.0, 0), (900.0, None, 1), (None, None, 2)]
    summary = bench.summarize(rounds)
    assert summary['first'] == {'p50': 120.0, 'p90': 900.0, 'max': 900.0}
    assert summary['all'] == {'p50': 300.0, 'p90': 300.0, 'max': 300.0}
    assert (summary['roundsWithFirstStance'], summary['roundsComplete'], summary['failedRequests'], summary['requests']) == (2, 1, 3, 7)
    assert summary['inferenceSources'] == {'local-sim': 4}
    assert summary['thresholds'] == {'p50': 8000.0, 'p90': 15000.0} and summary['pass'] is True
    report = bench.markdown('http://127.0.0.1:8000', 'en', rounds, summary)
    assert '| 第 1 条立场 | 120 | 900 | 900 | P50 ≤ 8000，P90 ≤ 15000：通过 |' in report
    assert 'lex:timeout' in report
