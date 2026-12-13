import assert from 'node:assert/strict';
import test from 'node:test';
import { applyEffects, directionOf, effectDirections } from '../src/effects.ts';
import { applyAction, currentDecision, derived, endDay } from '../src/game.ts';
import { dailyBurn } from '../src/settle.ts';
import { advocacyScale, assignSpeakers } from '../src/speakers.ts';
import { CRISES, FIXED_DECISIONS, fixedDecisionOn } from '../src/tables.ts';
import { EngineError } from '../src/types.ts';
import type { Attributes, Employee, GameState } from '../src/types.ts';
import { founded, opened } from './play.ts';

const close = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);

function priced(game: GameState, mrr: number): GameState {
  game.price = 29;
  game.newUserPrice = 29;
  game.mrr = mrr;
  game.paidUsers = mrr / 29;
  return game;
}

function external(id: string, attrs: Partial<Attributes> = {}, offline = false): Employee {
  return {
    profile: { id, role: 'growth', attrs: { ENG: 5, UX: 5, GRO: 5, RES: 5, ...attrs }, dailyRate: 30, external: true },
    dailyRate: 30,
    mood: 70,
    offline,
    returnDay: null,
  };
}

test('年付回款：现金增加 MRR × 12 × 0.8 × p，MRR 打折，预付占比上限 0.9，日收入只算未预付部分', () => {
  const game = priced(opened('v1'), 3000);
  game.cash = 1000;
  applyEffects(game, [{ kind: 'annualPrepay', p: 0.04 }], 1);
  close(game.cash, 2152);
  close(game.mrr, 2976);
  close(game.prepaidShare, 0.04);
  close(derived(game).dailyIncome, (2976 * 0.96) / 30);
  assert.equal(derived(game).profitable, 2976 / 30 >= dailyBurn(game), '盈利按 MRR / 30 判断，不扣预付');

  applyEffects(game, [{ kind: 'annualPrepay', p: 0.04 }], 1.25);
  close(game.prepaidShare, 0.09);

  game.prepaidShare = 0.88;
  applyEffects(game, [{ kind: 'annualPrepay', p: 0.06 }], 1);
  assert.equal(game.prepaidShare, 0.9);
});

test('日收入不低于日支出时跑道为空，否则为现金 / (日支出 - 日收入)', () => {
  const game = opened('v1');
  const burn = dailyBurn(game);
  priced(game, 30 * burn);
  assert.equal(derived(game).runwayDays, null);
  priced(game, 30 * burn + 300);
  assert.equal(derived(game).runwayDays, null);
  priced(game, 30 * (burn - 10));
  game.cash = 500;
  close(derived(game).runwayDays ?? NaN, 50);
});

test('同一天跨越两档工位只加 1 次心情 +8', () => {
  const base = priced(opened('v1'), 7000);
  const unlocked = endDay(base);
  const alreadyOpen = endDay({ ...base, seatCap: 8 });
  assert.equal(unlocked.seatCap, 8);
  unlocked.staff.forEach((employee, index) => assert.equal(employee.mood - alreadyOpen.staff[index]!.mood, 8));
});

test('D22 基础事件口碑冲击：Forge 与 Lex 同时在职为 -2.5，各自单独为 -5，都不在为 -10', () => {
  const cases: [string[], number][] = [
    [['forge', 'lex'], -2.5],
    [['forge', 'mira'], -5],
    [['lex', 'mira'], -5],
    [['mira', 'blaze'], -10],
  ];
  for (const [team, shock] of cases) {
    const d21 = { ...opened('v1', team), day: 21 };
    const d22 = endDay(d21);
    assert.equal(d22.day, 22);
    assert.equal(d22.nps - d22.history.at(-1)!.nps, shock, team.join('+'));
    assert.equal(currentDecision(d22)?.variant, 'reviews');
  }
});

test('倡议者分配：按主导属性排序，同分先按选项 A、B、C，再按入职顺序；最多 3 人；失联者不发言', () => {
  const options = fixedDecisionOn(1)!.options;
  const ids = (staff: Employee[]) => assignSpeakers(staff, options);
  assert.deepEqual(ids([external('x1'), external('x2')]), ['x1', 'x2', null]);
  assert.deepEqual(ids([external('x1'), external('x2'), external('x3'), external('x4')]), ['x1', 'x2', 'x3']);
  assert.deepEqual(ids([external('x1'), external('x2', { ENG: 9 })]), ['x1', null, 'x2']);
  assert.deepEqual(ids([external('x1', {}, true), external('x2'), external('x3')]), ['x2', 'x3', null]);
});

test('倡议系数：clamp(属性 / 7, 0.5, 1.3)，无人支持时 0.6', () => {
  const option = fixedDecisionOn(1)!.options[0]!;
  assert.equal(advocacyScale(external('x', { UX: 2 }), option), 0.5);
  assert.equal(advocacyScale(external('x', { UX: 10 }), option), 1.3);
  assert.equal(advocacyScale(external('x', { UX: 7 }), option), 1);
  assert.equal(advocacyScale(undefined, option), 0.6);

  const decision = currentDecision(founded('v1'))!;
  assert.deepEqual(
    decision.options.map((view) => [view.speaker, view.scale]),
    [
      ['mira', 9 / 7],
      ['blaze', 9 / 7],
      [null, 0.6],
    ],
  );
});

test('无人支持的选项仍可选，收益按 0.6 计算', () => {
  const chosen = applyAction(founded('v1'), { type: 'decide', option: 'C' });
  assert.equal(chosen.nps, 50 + 5 * 0.6);
  assert.deepEqual(chosen.modifiers, [{ kind: 'npsTarget', value: 3 * 0.6, until: 30 }]);
});

test('效果方向数据：每个维度内方向一致，抽查 PRD 的典型选项', () => {
  for (const option of [...FIXED_DECISIONS.flatMap((d) => d.options), ...Object.values(CRISES).flat()]) {
    const directions = effectDirections(option.effects);
    for (const effect of option.effects) {
      const found = directionOf(effect);
      if (found) assert.equal(directions[found[0]], found[1]);
    }
  }
  const [d1a] = fixedDecisionOn(1)!.options;
  assert.deepEqual(effectDirections(d1a.effects), { nps: 'up', acquisition: 'none', churn: 'down', mood: 'none' });
  assert.deepEqual(effectDirections(fixedDecisionOn(4)!.options[0].effects), { nps: 'none', acquisition: 'up', churn: 'none', mood: 'down' });
  assert.deepEqual(effectDirections(fixedDecisionOn(22)!.options[2].effects), { nps: 'none', acquisition: 'up', churn: 'up', mood: 'none' });
  assert.deepEqual(effectDirections(CRISES.cashCrunch[2].effects), { nps: 'none', acquisition: 'none', churn: 'none', mood: 'down' });
  assert.deepEqual(effectDirections(CRISES.bigDeal[0].effects), { nps: 'down', acquisition: 'up', churn: 'none', mood: 'down' });
  for (const option of fixedDecisionOn(7)!.options) {
    assert.deepEqual(effectDirections(option.effects), { nps: 'none', acquisition: 'none', churn: 'none', mood: 'none' });
  }
});

test('applyAction 不修改传入的状态；非法操作抛出带状态键的 EngineError', () => {
  const start = founded('v1');
  const snapshot = JSON.stringify(start);
  applyAction(start, { type: 'decide', option: 'B' });
  assert.equal(JSON.stringify(start), snapshot);

  const rejects = (state: GameState, action: Parameters<typeof applyAction>[1], code: string) =>
    assert.throws(() => applyAction(state, action), (error: unknown) => error instanceof EngineError && error.code === code);
  rejects(start, { type: 'hire', staffId: 'atlas' }, 'wrongPhase');
  rejects(start, { type: 'endDay' }, 'wrongPhase');
  rejects(opened('v1'), { type: 'fire', staffId: 'mira' }, 'notInRules');
  rejects(opened('v1'), { type: 'hire', staffId: 'ext', profile: external('ext').profile }, 'notInRules');
  rejects(opened('v1'), { type: 'hire', staffId: 'atlas' }, 'noFreeSeat');

  const team = opened('v2');
  const fired = applyAction(team, { type: 'fire', staffId: 'mira' });
  assert.equal(fired.cash, team.cash - 3 * 38, '遣散费为日费率的 3 倍');
  assert.equal(fired.staff[0]!.mood, team.staff[1]!.mood - 8, '其余员工心情 -8');
  rejects(fired, { type: 'fire', staffId: 'blaze' }, 'lastEmployee');
  rejects(fired, { type: 'hire', staffId: 'mira' }, 'departed');
});
