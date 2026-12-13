/**
 * 引擎与参考模拟器逐日对拍：调用 tools/reference-sim/export.py 导出 3 种核心策略的对局，
 * 用引擎按同一种子和操作日志重放，逐日逐字段比较快照和结局。
 *
 *     pnpm --filter @indiecorp/engine parity -- --rules v1 --seeds 300
 *
 * 加 `--replay-as v2` 时再用 v2 规则重放同一批 v1 日志（不含解雇和失联），要求逐日快照与 v1 重放完全相同（误差 0），
 * 只统计结局判定的差异（v2 结算 S、B、C，v1 只有 A 和「存活未达标」）。
 *
 *     pnpm --filter @indiecorp/engine parity -- --rules v1 --seeds 300 --replay-as v2
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { replay } from '../src/index.ts';
import type { DailySnapshot, EndingCode, LogEntry, Rules } from '../src/index.ts';

const TOLERANCE = 1e-6;
const STRATEGIES = ['random', 'passive', 'sensible'] as const;
const SIM_NO_RUNWAY = 999;
const EXPORT = fileURLToPath(new URL('../../../tools/reference-sim/export.py', import.meta.url));

interface ExportedGame {
  seed: number;
  log: LogEntry[];
  snapshots: DailySnapshot[];
  grade: string;
}

const { values } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: { rules: { type: 'string', default: 'v1' }, seeds: { type: 'string', default: '300' }, 'replay-as': { type: 'string' } },
});
const rules = values.rules as Rules;
const replayAs = values['replay-as'] as Rules | undefined;
for (const value of [rules, replayAs ?? rules]) if (!['v1', 'v2', 'v3'].includes(value)) throw new Error(`未知规则版本 ${value}`);

/** 模拟器只有完整定级；v1 只结算 A 和「存活未达标」。 */
function expectedEnding(grade: string): EndingCode {
  if (rules !== 'v1' || grade.startsWith('F')) return grade as EndingCode;
  return grade === 'S' || grade === 'A' ? 'A' : 'survived';
}

let failed = false;
for (const strategy of STRATEGIES) {
  const output = execFileSync('python3', ['-B', '-I', EXPORT, '--rules', rules, '--strategy', strategy, '--seeds', values.seeds], {
    encoding: 'utf8',
    maxBuffer: 1 << 30,
  });
  const games = (JSON.parse(output) as { games: ExportedGame[] }).games;
  const problems: string[] = [];
  let maxError = 0;
  let worstField = '-';

  for (const game of games) {
    let history: readonly DailySnapshot[];
    let ending: EndingCode | undefined;
    try {
      const state = replay(game.seed, game.log, rules);
      history = state.history;
      ending = state.ending?.code;
    } catch (error) {
      problems.push(`种子 ${game.seed} 重放失败：${(error as Error).message}`);
      continue;
    }
    if (history.length !== game.snapshots.length) problems.push(`种子 ${game.seed} 天数不同：引擎 ${history.length}，模拟器 ${game.snapshots.length}`);
    if (ending !== expectedEnding(game.grade)) problems.push(`种子 ${game.seed} 结局不同：引擎 ${ending}，模拟器 ${game.grade}`);
    game.snapshots.forEach((reference, index) => {
      const snapshot = history[index];
      if (!snapshot) return;
      for (const field of Object.keys(snapshot) as (keyof DailySnapshot)[]) {
        const actual = snapshot[field];
        const expected = field === 'runwayDays' && reference.runwayDays === SIM_NO_RUNWAY ? null : reference[field];
        if (typeof actual === 'number' && typeof expected === 'number') {
          const error = Math.abs(actual - expected);
          if (error > maxError) [maxError, worstField] = [error, `${field}（种子 ${game.seed} D${snapshot.day}）`];
        } else if (actual !== expected) {
          problems.push(`种子 ${game.seed} D${snapshot.day} ${field}：引擎 ${actual}，模拟器 ${expected}`);
        }
      }
    });
  }

  const pass = problems.length === 0 && maxError <= TOLERANCE;
  failed ||= !pass;
  console.log(`${pass ? 'PASS' : 'FAIL'} ${rules} ${strategy.padEnd(8)} 局数 ${games.length}  最大绝对误差 ${maxError}  最大误差字段 ${worstField}`);
  for (const problem of problems.slice(0, 10)) console.log(`  ${problem}`);
  if (problems.length > 10) console.log(`  另有 ${problems.length - 10} 条不一致`);
  if (replayAs) failed = !compareRules(games, strategy) || failed;
}
/** 同一批日志分别按 `rules` 和 `replayAs` 重放：逐日快照必须完全相同，结局判定可以不同。 */
function compareRules(games: readonly ExportedGame[], strategy: string): boolean {
  const as = replayAs as Rules;
  const problems: string[] = [];
  const endings = new Map<string, number>();
  let maxError = 0;
  for (const game of games) {
    const base = replay(game.seed, game.log, rules);
    const other = replay(game.seed, game.log, as);
    if (base.history.length !== other.history.length) problems.push(`种子 ${game.seed} 天数不同：${rules} ${base.history.length}，${as} ${other.history.length}`);
    base.history.forEach((snapshot, index) => {
      const compared = other.history[index];
      if (!compared) return;
      for (const field of Object.keys(snapshot) as (keyof DailySnapshot)[]) {
        const [a, b] = [snapshot[field], compared[field]];
        if (typeof a === 'number' && typeof b === 'number') maxError = Math.max(maxError, Math.abs(a - b));
        else if (a !== b) problems.push(`种子 ${game.seed} D${snapshot.day} ${field}：${rules} ${a}，${as} ${b}`);
      }
    });
    const change = `${base.ending?.code}→${other.ending?.code}`;
    endings.set(change, (endings.get(change) ?? 0) + 1);
  }
  const pass = problems.length === 0 && maxError === 0;
  const summary = [...endings].map(([change, count]) => `${change} ${count}`).join('，');
  console.log(`${pass ? 'PASS' : 'FAIL'} ${rules} 日志按 ${as} 重放 ${strategy.padEnd(8)} 局数 ${games.length}  逐日快照最大绝对误差 ${maxError}  结局 ${rules}→${as}：${summary}`);
  for (const problem of problems.slice(0, 10)) console.log(`  ${problem}`);
  return pass;
}

process.exit(failed ? 1 : 0);
