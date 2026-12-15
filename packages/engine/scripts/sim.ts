/**
 * PRD 6.10 批量模拟：用引擎本身跑机器人策略，检查 3 条验收门并报告参考项。任一门不过时退出码为 1。
 *
 *     pnpm --filter @indiecorp/engine sim -- --rules v1
 *     pnpm --filter @indiecorp/engine sim -- --rules v1 --f3-path
 *
 * `--team a,b` 换开局组合（默认 Mira 加 Blaze），`--expert-games N` 改前瞻策略局数。
 */
import { parseArgs } from 'node:util';
import { FIXED_DECISIONS, STAFFING } from '../src/tables.ts';
import type { EndingCode, GameState, Rules } from '../src/types.ts';
import { DEFAULT_TEAM, STRATEGIES, playNew } from './bots.ts';
import type { Strategy } from './bots.ts';

const { values } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: {
    rules: { type: 'string', default: 'v1' },
    'f3-path': { type: 'boolean', default: false },
    team: { type: 'string' },
    'expert-games': { type: 'string' },
  },
});
const rules = values.rules as Rules;
if (!['v1', 'v2', 'v3', 'v4'].includes(rules)) throw new Error(`未知规则版本 ${rules}`);

interface Result {
  code: EndingCode;
  /** 破产局按 $0 计。 */
  finalMrr: number;
  /** 工位上限升到 4、6、8 的日期。 */
  unlocks: Map<number, number>;
  choices: Map<number, number>;
}

function summarize(game: GameState): Result {
  const code = game.ending!.code;
  const unlocks = new Map<number, number>();
  for (const { mrr, seats } of STAFFING.seatTiers) {
    const day = game.history.find((snapshot) => snapshot.mrr >= mrr)?.day;
    if (day !== undefined) unlocks.set(seats, day);
  }
  const choices = new Map<number, number>();
  for (const entry of game.log) if (entry.type === 'decide') choices.set(entry.day, 'ABC'.indexOf(entry.option));
  return { code, finalMrr: code.startsWith('F') ? 0 : game.mrr, unlocks, choices };
}

function run(strategy: Strategy, games: number, team: readonly string[]): Result[] {
  return Array.from({ length: games }, (_, seed) => summarize(playNew(seed, rules, STRATEGIES[strategy](seed), team)));
}

const percent = (results: Result[], test: (result: Result) => boolean) => (100 * results.filter(test).length) / results.length;
const aPlus = (r: Result) => r.code === 'A' || r.code === 'S';
const fmt = (value: number) => `${value.toFixed(1)}%`;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function describe(strategy: string, results: Result[]): string {
  const counts = new Map<string, number>();
  for (const { code } of results) counts.set(code, (counts.get(code) ?? 0) + 1);
  const distribution = [...counts].sort().map(([code, n]) => `${code} ${fmt((100 * n) / results.length)}`).join('，');
  const unlocks = [4, 6, 8]
    .map((seats) => {
      const days = results.flatMap((r) => r.unlocks.get(seats) ?? []);
      return days.length ? `${seats} 人 D${median(days)}（${fmt((100 * days.length) / results.length)} 局）` : `${seats} 人未解锁`;
    })
    .join('，');
  return `${strategy.padEnd(8)} ${results.length} 局 | ${distribution} | 终局 MRR 中位数 $${Math.round(median(results.map((r) => r.finalMrr)))} | 工位解锁中位数 ${unlocks}`;
}

if (values['f3-path']) {
  const team = values.team?.split(',') ?? ['blaze', 'rex'];
  const games = Array.from({ length: 200 }, (_, seed) => playNew(seed, rules, STRATEGIES.grief(seed), team));
  const triggered = games.filter((game) => game.ending?.code === 'F3');
  const rate = (100 * triggered.length) / games.length;
  const first = triggered[0];
  console.log(`F3 参考路径（${rules}，${team.join('+')}，懒散压口碑策略，200 个种子）：F3 触发率 ${fmt(rate)}（门槛 ≥ 90%）${rate >= 90 ? ' PASS' : ' FAIL'}`);
  const byDay = new Map<number, number>();
  for (const game of triggered) byDay.set(game.ending!.day, (byDay.get(game.ending!.day) ?? 0) + 1);
  console.log(`F3 触发日分布：${[...byDay].sort(([a], [b]) => a - b).map(([day, n]) => `D${day} ${n} 局`).join('，') || '无'}`);
  if (first) {
    console.log(`第 1 个触发局：种子 ${first.seed}，D${first.ending!.day} 结束，操作日志 JSON：`);
    console.log(JSON.stringify(first.log));
  }
  process.exit(rate >= 90 ? 0 : 1);
}

const team = values.team?.split(',') ?? [...DEFAULT_TEAM];
const full = rules === 'v3' || rules === 'v4';
const gates: { strategy: Strategy; games: number; aPlus: [number, number]; maxBankrupt: number; maxF3?: number }[] = [
  { strategy: 'random', games: 2000, aPlus: [3, 25], maxBankrupt: 15 },
  { strategy: 'passive', games: 1000, aPlus: [0, 0], maxBankrupt: 5 },
  full ? { strategy: 'sensible', games: 1000, aPlus: [35, 75], maxBankrupt: 5, maxF3: 2 } : { strategy: 'sensible', games: 1000, aPlus: [25, 70], maxBankrupt: 5 },
];

console.log(`PRD 6.10 批量模拟：规则 ${rules}（按${full ? '完整规则' : ' v1、v2 规则'}的验收门），开局 ${team.join('+')}，种子从 0 起`);
console.log('验收门：');
const runs = new Map<Strategy, Result[]>();
let failed = 0;
for (const gate of gates) {
  const results = run(gate.strategy, gate.games, team);
  runs.set(gate.strategy, results);
  const share = percent(results, aPlus);
  const bankrupt = percent(results, (r) => r.code === 'F1');
  const f3 = percent(results, (r) => r.code === 'F3');
  const pass = share >= gate.aPlus[0] && share <= gate.aPlus[1] && bankrupt <= gate.maxBankrupt && (gate.maxF3 === undefined || f3 <= gate.maxF3);
  if (!pass) failed += 1;
  const f3Gate = gate.maxF3 === undefined ? '' : `，F3 ${fmt(f3)}（≤ ${gate.maxF3}%）`;
  console.log(`  ${pass ? 'PASS' : 'FAIL'} ${describe(gate.strategy, results)}`);
  console.log(`       A 级及以上 ${fmt(share)}（${gate.aPlus[0]}%~${gate.aPlus[1]}%），破产 ${fmt(bankrupt)}（≤ ${gate.maxBankrupt}%）${f3Gate}`);
}

console.log('参考项（只报告，不阻断）：');
const reckless = run('reckless', 1000, team);
console.log(`  ${describe('reckless', reckless)}`);
console.log(`       破产 ${fmt(percent(reckless, (r) => r.code === 'F1'))}（参考 ≥ 40%）`);

const expertGames = Number(values['expert-games'] ?? (full ? 100 : 60));
const expert = run('expert', expertGames, team);
console.log(`  ${describe('expert', expert)}`);
console.log(`       A 级及以上 ${fmt(percent(expert, aPlus))}（参考 ≥ 85%），S ${fmt(percent(expert, (r) => r.code === 'S'))}（参考 3%~35%${rules === 'v1' ? '；v1 不结算 S' : ''}）`);

const random = runs.get('random')!;
const ratios = FIXED_DECISIONS.map(({ day }) => {
  const means = [0, 1, 2].map((option) => {
    const mrrs = random.filter((r) => r.choices.get(day) === option).map((r) => r.finalMrr);
    return mrrs.reduce((sum, mrr) => sum + mrr, 0) / mrrs.length;
  });
  return { day, ratio: Math.max(...means) / Math.min(...means) };
});
const worst = ratios.reduce((a, b) => (b.ratio > a.ratio ? b : a));
console.log(`  选项平衡（随机策略各决策日三个选项终局 MRR 均值的最大/最小）：最大 ${worst.ratio.toFixed(2)}，出现在 D${worst.day}（参考 ≤ 1.30）`);
console.log(`       ${ratios.map(({ day, ratio }) => `D${day} ${ratio.toFixed(2)}`).join('，')}`);

const sensible = runs.get('sensible')!;
const rhythm = [
  { seats: 4, range: [6, 12] },
  { seats: 6, range: [14, 19] },
  { seats: 8, range: [20, 27] },
].map(({ seats, range }) => {
  const days = sensible.flatMap((r) => r.unlocks.get(seats) ?? []);
  return `${seats} 人 ${days.length ? `D${median(days)}` : '未解锁'}（参考 D${range[0]}~D${range[1]}）`;
});
console.log(`  工位节奏（理性策略解锁日中位数）：${rhythm.join('，')}`);

console.log(failed ? `结果：${failed} 条验收门未通过` : '结果：3 条验收门全部通过');
process.exit(failed ? 1 : 0);
