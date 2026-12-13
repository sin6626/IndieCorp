import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { STRATEGIES, playNew } from '../scripts/bots.ts';
import { applyAction, chemistryPairs, currentDecision, currentUltimatum, endDay, replay } from '../src/index.ts';
import type { CrisisId, CrisisTracker, GameState, LogEntry, OptionId } from '../src/index.ts';
import { draw } from '../src/rng.ts';
import { scheduleCrisis } from '../src/settle.ts';
import { EngineError } from '../src/types.ts';
import { founded, opened } from './play.ts';

const isCode = (code: string) => (error: unknown) => error instanceof EngineError && error.code === code;

test('跑道不超过 5 天时排定次日「现金告急」；协商裁员先选选项、再选裁员对象', () => {
  const tight = { ...opened('v3'), day: 2, cash: 450 };
  const crisisDay = endDay(tight);
  assert.equal(crisisDay.day, 3);
  assert.deepEqual(currentDecision(crisisDay)?.source, { kind: 'crisis', crisis: 'cashCrunch' });
  assert.deepEqual(crisisDay.crisis, { scheduled: null, count: 1, lastDay: 3, seen: ['cashCrunch'] });

  const awaiting = applyAction(crisisDay, { type: 'decideCrisis', option: 'C' });
  assert.equal(currentDecision(awaiting)?.awaitingLayoffTarget, true);
  assert.throws(() => applyAction(awaiting, { type: 'endDay' }), isCode('wrongPhase'));
  const laidOff = applyAction(awaiting, { type: 'layoff', staffId: 'blaze' });
  assert.deepEqual(laidOff.departed, ['blaze']);
  assert.equal(laidOff.phase, 'open');
  assert.equal(laidOff.cash, awaiting.cash, '协商裁员免遣散费');
});

test('在职仅 1 人时「协商裁员」不可选', () => {
  const solo = { ...opened('v3'), day: 2, cash: 250 };
  solo.staff = solo.staff.slice(0, 1);
  const crisisDay = endDay(solo);
  assert.equal(currentDecision(crisisDay)?.options[2]?.disabled, true);
  assert.throws(() => applyAction(crisisDay, { type: 'decideCrisis', option: 'C' }), isCode('optionDisabled'));
});

function unhappy(): GameState {
  const game = opened('v3');
  game.staff[0]!.mood = 5;
  game.staff[1]!.mood = 10;
  return endDay(game);
}

test('人事摊牌按心情从低到高逐个处理；调解每人每局 1 次；放手使其余员工心情 -5', () => {
  const pending = unhappy();
  assert.equal(pending.phase, 'ultimatum');
  assert.deepEqual(pending.ultimatumQueue, ['mira', 'blaze']);
  assert.throws(() => applyAction(pending, { type: 'ultimatum', staffId: 'blaze', choice: 'raise' }), isCode('ultimatumOrder'));

  const mediated = applyAction(pending, { type: 'ultimatum', staffId: 'mira', choice: 'mediate' });
  assert.equal(mediated.staff[0]!.mood, pending.staff[0]!.mood + 20);
  const released = applyAction(mediated, { type: 'ultimatum', staffId: 'blaze', choice: 'release' });
  assert.equal(released.day, 2, '摊牌处理完才进入次日');
  assert.deepEqual(released.departed, ['blaze']);
  assert.equal(released.history.at(-1)?.headcount, 1);

  const again = { ...released, phase: 'ultimatum' as const, ultimatumQueue: ['mira'], dayEnd: { income: 0, burn: 0, capacity: 0 } };
  assert.throws(() => applyAction(again, { type: 'ultimatum', staffId: 'mira', choice: 'mediate' }), isCode('mediationUsed'));
});

test('提价留人：日费率 ×1.3、心情设为 70；放手最后 1 人时结局为 F2', () => {
  const raised = applyAction(unhappy(), { type: 'ultimatum', staffId: 'mira', choice: 'raise' });
  assert.equal(raised.staff[0]!.dailyRate, 38 * 1.3);
  assert.equal(raised.staff[0]!.mood, 70);

  const first = applyAction(unhappy(), { type: 'ultimatum', staffId: 'mira', choice: 'release' });
  const over = applyAction(first, { type: 'ultimatum', staffId: 'blaze', choice: 'release' });
  assert.deepEqual(over.ending, { code: 'F2', day: 1 });
});

test('失败检查先于人事摊牌：日终破产时直接结束，不进入摊牌', () => {
  const game = opened('v3');
  game.staff[0]!.mood = 5;
  game.staff[1]!.mood = 10;
  game.cash = 10;
  const over = endDay(game);
  assert.deepEqual(over.ending, { code: 'F1', day: 1 });
  assert.deepEqual([over.phase, over.ultimatumQueue], ['over', []]);
  assert.equal(currentUltimatum(over), null);
});

test('D30 日终不触发人事摊牌，直接定级；D29 同样心情会摊牌', () => {
  const late = (day: number) => {
    const game = { ...opened('v3'), day, cash: 100000 };
    game.staff[0]!.mood = 5;
    return endDay(game);
  };
  const last = late(30);
  assert.equal(last.phase, 'over');
  assert.notEqual(last.ending?.code, 'F2');
  assert.deepEqual(last.ultimatumQueue, []);
  assert.equal(late(29).phase, 'ultimatum');
});

test('摊牌视图：当前员工、调解是否可用、提价后日费率和排在后面的人；v1、v2 心情再低也不摊牌', () => {
  const pending = unhappy();
  assert.deepEqual(currentUltimatum(pending), { staffId: 'mira', mood: pending.staff[0]!.mood, canMediate: true, raisedRate: 38 * 1.3, waiting: ['blaze'] });
  const next = applyAction(pending, { type: 'ultimatum', staffId: 'mira', choice: 'mediate' });
  assert.deepEqual(currentUltimatum(next), { staffId: 'blaze', mood: next.staff[1]!.mood, canMediate: true, raisedRate: next.staff[1]!.dailyRate * 1.3, waiting: [] });
  assert.equal(currentUltimatum(applyAction(next, { type: 'ultimatum', staffId: 'blaze', choice: 'raise' })), null);

  for (const rules of ['v1', 'v2'] as const) {
    const game = opened(rules);
    game.staff[0]!.mood = 5;
    const settled = endDay(game);
    assert.deepEqual([settled.phase, settled.day], ['open', 2], rules);
  }
});

test('化学反应：协同组合战力 ×1.03、每日心情 +0.5；冲突组合每日心情 -1.5；v2 不生效', () => {
  const day1 = (rules: 'v2' | 'v3', team: string[]) => endDay(applyAction(founded(rules, team), { type: 'decide', option: team[0] === 'mira' ? 'C' : 'A' }));
  const mood = (state: GameState) => state.staff.map((employee) => employee.mood);

  // Mira（设计师）与 Juno（客户成功）协同；两人都没有被选中，心情变化只差协同项。
  const [synergyV2, synergyV3] = [day1('v2', ['mira', 'juno']), day1('v3', ['mira', 'juno'])];
  assert.ok(Math.abs(synergyV3.waitlist / synergyV2.waitlist - 1.03) < 1e-12);
  mood(synergyV3).forEach((value, index) => assert.ok(Math.abs(value - mood(synergyV2)[index]! - 0.5) < 1e-9));
  assert.deepEqual(chemistryPairs(synergyV3), [{ kind: 'synergy', a: 'mira', b: 'juno' }]);
  assert.deepEqual(chemistryPairs(synergyV2), []);

  // Atlas（架构师）与 Blaze（增长）冲突。
  const [conflictV2, conflictV3] = [day1('v2', ['atlas', 'blaze']), day1('v3', ['atlas', 'blaze'])];
  assert.equal(conflictV3.waitlist, conflictV2.waitlist, '冲突不影响战力');
  mood(conflictV3).forEach((value, index) => assert.ok(Math.abs(value - mood(conflictV2)[index]! + 1.5) < 1e-9));
  assert.deepEqual(chemistryPairs(conflictV3), [{ kind: 'conflict', a: 'atlas', b: 'blaze' }]);
});

test('化学反应：拍板选了冲突对象的选项，落选的倡议者心情 -11（v2 为 -7），选中的倡议者 +6', () => {
  const decided = (rules: 'v2' | 'v3') => applyAction(founded(rules, ['atlas', 'blaze']), { type: 'decide', option: 'C' });
  const v3 = decided('v3');
  assert.deepEqual(
    currentDecision(founded('v3', ['atlas', 'blaze']))!.options.map((option) => option.speaker),
    [null, 'blaze', 'atlas'],
  );
  assert.deepEqual(
    v3.staff.map((employee) => [employee.profile.id, employee.mood]),
    [
      ['atlas', 76],
      ['blaze', 59],
    ],
  );
  assert.equal(decided('v2').staff[1]!.mood, 63);
});

/** D1 营业中、现金充足的 v3 对局；`patch` 调整日终前的状态。 */
function calm(patch: (game: GameState) => void = () => {}): GameState {
  const game = { ...opened('v3', ['mira', 'rex']), cash: 100000 };
  patch(game);
  return game;
}
/** 直接跑第 12 步：日终第 7 步的服务容量由调用方给出。 */
function scheduled(game: GameState, capacity = 1e9): CrisisTracker {
  const draft = structuredClone(game);
  scheduleCrisis(draft, capacity);
  return draft.crisis;
}
/** 找一个让第 12 步第 1 次抽签落在 [lo, hi) 的随机数状态。 */
function rngWithDraw(lo: number, hi: number): number {
  for (let rng = 0; ; rng++) {
    const probe = calm((game) => (game.rng = rng));
    const value = draw(probe);
    if (value >= lo && value < hi) return rng;
  }
}

test('突发危机排定：按现金告急、服务宕机、差评风暴、大客户来电的顺序取第一个满足的', () => {
  const lucky = rngWithDraw(0, 0.2);
  // 4 个触发条件同时满足（现金告急要日收入低于日支出，所以先把 MRR 置 0）。
  const everything = calm((game) => {
    game.rng = lucky;
    game.nps = 20;
    game.paidUsers = 1000;
    game.mrr = 5000;
  });
  assert.equal(scheduled({ ...everything, cash: 10, mrr: 0 }, 100).scheduled, 'cashCrunch');
  assert.equal(scheduled(everything, 100).scheduled, 'outage');
  assert.equal(scheduled(everything, 1e9).scheduled, 'reviewStorm', '付费用户没超过容量 1.3 倍');
  assert.equal(scheduled({ ...everything, rng: rngWithDraw(0.4, 1) }, 100).scheduled, 'reviewStorm', '宕机抽签没中');
  assert.equal(scheduled({ ...everything, nps: 50 }, 1e9).scheduled, 'bigDeal');
  assert.deepEqual(scheduled(calm()), { scheduled: null, count: 0, lastDay: null, seen: [] });
});

test('突发危机排定的限制：每局最多 2 个、不排在固定决策日、与上一个危机至少隔 3 天、不晚于 D30', () => {
  const crunch = (patch: (game: GameState) => void) => scheduled(calm((game) => ((game.cash = 10), patch(game)))).scheduled;
  assert.equal(crunch(() => {}), 'cashCrunch');
  assert.equal(crunch((game) => (game.crisis = { scheduled: null, count: 2, lastDay: 1, seen: ['outage', 'reviewStorm'] })), null);
  assert.equal(crunch((game) => (game.day = 3)), null, 'D4 是固定决策日');
  assert.equal(crunch((game) => (game.crisis = { scheduled: null, count: 1, lastDay: 0, seen: ['outage'] })), null, '次日 D2 与 D0 只隔 2 天');
  assert.equal(crunch((game) => (game.crisis = { scheduled: null, count: 1, lastDay: -1, seen: ['outage'] })), 'cashCrunch', '隔 3 天');
  assert.equal(crunch((game) => (game.day = 30)), null);
  assert.equal(scheduled({ ...calm((game) => (game.cash = 10)), rules: 'v2' }).scheduled, null, 'v2 没有突发危机');
});

test('大客户来电每局最多 1 次：出现过就不再排定；没有 Rex、MRR 不足 $3,000 时也不排', () => {
  const lucky = rngWithDraw(0, 0.2);
  const ready = calm((game) => {
    game.rng = lucky;
    game.mrr = 5000;
  });
  assert.equal(scheduled(ready).scheduled, 'bigDeal');
  assert.equal(scheduled({ ...ready, crisis: { scheduled: null, count: 1, lastDay: -5, seen: ['bigDeal'] } }).scheduled, null);
  assert.equal(scheduled({ ...ready, mrr: 2999 }).scheduled, null);
  assert.equal(scheduled({ ...ready, staff: ready.staff.filter((employee) => employee.profile.id !== 'rex') }).scheduled, null);
  assert.equal(scheduled({ ...ready, rng: rngWithDraw(0.25, 1) }).scheduled, null, '抽签不小于 0.25');

  // 整局：随机策略 300 局里每局最多出现 1 次大客户来电。
  let games = 0;
  for (let seed = 0; seed < 300; seed++) {
    const state = playNew(seed, 'v3', STRATEGIES.random(seed), ['mira', 'rex']);
    const bigDeals = state.crisis.seen.filter((crisis) => crisis === 'bigDeal').length;
    assert.ok(bigDeals <= 1, `种子 ${seed}`);
    games += bigDeals;
  }
  assert.ok(games > 0, '样本里出现过大客户来电');
});

test('4 种突发危机：次日开局出现危机决策卡（服务宕机先扣口碑 8），12 个选项按 PRD 6.6 生效', () => {
  const start = () => {
    const game = { ...opened('v3', ['mira', 'atlas']), cash: 100000, price: 29 as const, newUserPrice: 29, mrr: 2000, paidUsers: 70 };
    return game;
  };
  const crisisDay = (crisis: CrisisId) => endDay({ ...start(), crisis: { scheduled: crisis, count: 1, lastDay: 2, seen: [crisis] } });
  const close = (actual: number, expected: number, label: string) => assert.ok(Math.abs(actual - expected) < 1e-9, `${label}：${actual} ≠ ${expected}`);

  for (const crisis of ['cashCrunch', 'outage', 'reviewStorm', 'bigDeal'] as const) {
    const day = crisisDay(crisis);
    assert.deepEqual([day.day, day.phase, currentDecision(day)?.source], [2, 'decision', { kind: 'crisis', crisis }], crisis);
  }
  close(crisisDay('outage').nps, endDay(start()).nps - 8, '服务宕机的基础冲击');

  const pick = (crisis: CrisisId, option: OptionId) => {
    const before = crisisDay(crisis);
    const scale = currentDecision(before)!.options[['A', 'B', 'C'].indexOf(option)]!.scale;
    const after = applyAction(before, { type: 'decideCrisis', option });
    const modifier = (kind: string) => after.modifiers.filter((item) => item.kind === kind).at(-1);
    return { before, after, scale, modifier };
  };

  let r = pick('cashCrunch', 'A');
  close(r.after.prepaidShare, 0.06 * r.scale, '现金告急 A 年付回款 6%');
  r = pick('cashCrunch', 'B');
  r.after.staff.forEach((employee, index) => close(employee.dailyRate, r.before.staff[index]!.dailyRate * 0.8, '现金告急 B 降薪 20%'));
  assert.equal(currentDecision(applyAction(crisisDay('cashCrunch'), { type: 'decideCrisis', option: 'C' }))?.awaitingLayoffTarget, true, '现金告急 C 等待裁员对象');

  r = pick('outage', 'A');
  close(r.after.cash, r.before.cash - 200, '服务宕机 A 现金');
  close(r.after.nps, r.before.nps + 6 * r.scale, '服务宕机 A 口碑');
  r = pick('outage', 'B');
  close(r.after.cash, r.before.cash - 0.07 * r.before.mrr, '服务宕机 B 补偿');
  assert.deepEqual(r.modifier('churn'), { kind: 'churn', value: 1 - 0.4 * r.scale, until: 7 }, '服务宕机 B 流失 ×0.6，6 天');
  r = pick('outage', 'C');
  close(r.after.nps, r.before.nps + 3 * r.scale, '服务宕机 C 口碑');

  r = pick('reviewStorm', 'A');
  close(r.after.nps, r.before.nps + 10 * r.scale, '差评风暴 A');
  r = pick('reviewStorm', 'B');
  assert.deepEqual(r.modifier('npsTarget'), { kind: 'npsTarget', value: 8 * r.scale, until: 9 }, '差评风暴 B 口碑目标 +8，8 天');
  r = pick('reviewStorm', 'C');
  assert.deepEqual(r.modifier('acquisition'), { kind: 'acquisition', value: 1 + 0.1 * r.scale, until: 7 }, '差评风暴 C 获客 ×1.1，6 天');
  close(r.after.nps, r.before.nps - 5, '差评风暴 C 口碑 -5');

  r = pick('bigDeal', 'A');
  close(r.after.mrr, r.before.mrr + 400 * r.scale, '大客户 A MRR');
  assert.deepEqual(r.modifier('npsTarget'), { kind: 'npsTarget', value: -6, until: 11 }, '大客户 A 口碑目标 -6，10 天');
  r = pick('bigDeal', 'B');
  close(r.after.nps, r.before.nps + 4 * r.scale, '大客户 B');
  r = pick('bigDeal', 'C');
  close(r.after.mrr, r.before.mrr + 200 * r.scale, '大客户 C');
});

test('完整 v3 操作日志重放一致：突发危机、协商裁员、摊牌 3 种选择都在日志里，重放逐字段相等', () => {
  const seen = new Set<string>();
  const check = (state: GameState) => {
    assert.deepEqual(replay(state.seed, state.log, 'v3'), state);
    for (const entry of state.log) seen.add(entry.type === 'ultimatum' ? `ultimatum:${entry.choice}` : entry.type);
  };
  for (let seed = 0; seed < 60; seed++) check(playNew(seed, 'v3', STRATEGIES.random(seed)));
  check(playNew(0, 'v3', STRATEGIES.reckless(0)));
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/endings/F2.json', import.meta.url), 'utf8')) as { seed: number; log: LogEntry[] };
  check(replay(fixture.seed, fixture.log, 'v3'));
  for (const type of ['decideCrisis', 'layoff', 'ultimatum:raise', 'ultimatum:mediate', 'ultimatum:release']) assert.ok(seen.has(type), `样本里没有 ${type}`);
});
