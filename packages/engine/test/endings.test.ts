import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { EngineError, endDay, replay } from '../src/index.ts';
import { grade } from '../src/endings.ts';
import { officialProfile } from '../src/tables.ts';
import type { DailySnapshot, EndingCode, GameState, LogEntry, Rules } from '../src/types.ts';
import { opened } from './play.ts';

/** test/fixtures/endings/*.json：N24 结局页和后续测试直接复用。 */
interface EndingFixture {
  ending: Exclude<EndingCode, 'survived'>;
  endingDay: number;
  rules: Rules;
  seed: number;
  source: string;
  final: Pick<DailySnapshot, 'cash' | 'mrr' | 'nps' | 'onlineHeadcount' | 'profitable'>;
  log: LogEntry[];
}

function company(rules: Rules, team: string[], mrr: number, nps = 60): GameState {
  const game = opened(rules);
  game.staff = team.map((id) => {
    const profile = officialProfile(id)!;
    return { profile, dailyRate: profile.dailyRate, mood: 70, offline: false, returnDay: null };
  });
  game.day = 30;
  game.price = 29;
  game.newUserPrice = 29;
  game.mrr = mrr;
  game.nps = nps;
  return game;
}

const SIX = ['mira', 'blaze', 'atlas', 'juno', 'pip', 'forge'];
const PAIR = ['mira', 'blaze'];

test('S：盈利、MRR ≥ $13,000、口碑 ≥ 55、在线在职员工 ≥ 6，任一不满足降为 A', () => {
  assert.equal(grade(company('v2', SIX, 13000, 55)), 'S');
  assert.equal(grade(company('v2', SIX, 12999.99, 60)), 'A');
  assert.equal(grade(company('v2', SIX, 13000, 54.99)), 'A');
  assert.equal(grade(company('v2', SIX.slice(0, 5), 13000, 60)), 'A');
  const oneOffline = company('v2', SIX, 13000, 60);
  oneOffline.staff[5] = { ...oneOffline.staff[5]!, profile: { ...oneOffline.staff[5]!.profile, id: 'ext', external: true }, offline: true };
  assert.equal(grade(oneOffline), 'A', '失联的外部员工不算在线');
});

test('A、B、C 边界：盈利按 MRR / 30 ≥ 日支出（含等号）', () => {
  assert.equal(grade(company('v2', PAIR, 10000)), 'A');
  assert.equal(grade(company('v2', PAIR, 9999.99)), 'B');
  assert.equal(grade(company('v2', PAIR, 3000)), 'B', '2 人日支出 $100，MRR $3,000 恰好盈利');
  assert.equal(grade(company('v2', PAIR, 2999.99)), 'C');
});

test('MRR 达到 $10,000 但不盈利时判 C', () => {
  const loss = company('v2', PAIR, 12000);
  loss.overheadMultiplier = 20;
  assert.equal(grade(loss), 'C');
});

test('v1 只结算 A 和「存活未达标」：S 计入 A，B、C 为存活未达标', () => {
  assert.equal(grade(company('v1', SIX, 13000, 55)), 'A');
  assert.equal(grade(company('v1', PAIR, 10000)), 'A');
  assert.equal(grade(company('v1', PAIR, 3000)), 'survived');
  const loss = company('v1', PAIR, 12000);
  loss.overheadMultiplier = 20;
  assert.equal(grade(loss), 'survived');
});

test('F1：日终现金不大于 $0 立即结束，写入当天快照', () => {
  const broke = { ...opened('v1'), cash: 50 };
  const over = endDay(broke);
  assert.deepEqual(over.ending, { code: 'F1', day: 1 });
  assert.equal(over.phase, 'over');
  assert.equal(over.history.length, 1);
  assert.ok(over.history[0]!.cash <= 0);
});

test('F3：日终口碑低于 10 立即结束', () => {
  const game = opened('v2');
  game.price = 29;
  game.newUserPrice = 29;
  game.paidUsers = 100000;
  game.nps = 0;
  const over = endDay(game);
  assert.deepEqual(over.ending, { code: 'F3', day: 1 });
  assert.ok(over.nps < 10 && over.cash > 0);
});

test('D30 日终按定级结束；结局后拒绝任何操作', () => {
  const last = company('v2', PAIR, 10000);
  last.cash = 9000;
  const over = endDay(last);
  assert.equal(over.phase, 'over');
  assert.equal(over.ending?.day, 30);
  assert.equal(over.ending?.code, grade(over));
  assert.throws(() => endDay(over));
});

test('结局复现夹具：7 份种子加操作日志分别重放出 S、A、B、C、F1、F2、F3（F2 是 v3 日志，其余是 v2 日志）', () => {
  const dir = new URL('./fixtures/endings/', import.meta.url);
  const v1 = { S: 'A', A: 'A', B: 'survived', C: 'survived', F1: 'F1', F3: 'F3' } as const;
  const names = readdirSync(dir).sort();
  assert.deepEqual(names, ['A.json', 'B.json', 'C.json', 'F1.json', 'F2.json', 'F3.json', 'S.json']);
  for (const name of names) {
    const fixture = JSON.parse(readFileSync(new URL(name, dir), 'utf8')) as EndingFixture;
    const state = replay(fixture.seed, fixture.log, fixture.rules);
    assert.deepEqual(state.ending, { code: fixture.ending, day: fixture.endingDay }, name);
    const last = state.history.at(-1)!;
    assert.deepEqual({ cash: last.cash, mrr: last.mrr, nps: last.nps, onlineHeadcount: last.onlineHeadcount, profitable: last.profitable }, fixture.final, name);
    if (fixture.ending === 'F2') {
      // F2 只能由放手最后 1 名员工触发（PRD 6.9）：v1、v2 没有摊牌，那天日终就进入次日，重放在第一条摊牌处失败。
      assert.equal(fixture.rules, 'v3');
      assert.equal(last.headcount, 0);
      assert.deepEqual(
        fixture.log.filter((entry) => entry.type === 'ultimatum').map((entry) => entry.type === 'ultimatum' && entry.choice),
        ['release', 'release'],
      );
      for (const rules of ['v1', 'v2'] as const) assert.throws(() => replay(fixture.seed, fixture.log, rules), EngineError);
      continue;
    }
    assert.equal(replay(fixture.seed, fixture.log, 'v1').ending?.code, v1[fixture.ending], `${name} 按 v1 结算`);
  }
});
