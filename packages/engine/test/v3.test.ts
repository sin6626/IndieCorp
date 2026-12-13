import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, currentDecision, endDay } from '../src/index.ts';
import type { GameState } from '../src/index.ts';
import { EngineError } from '../src/types.ts';
import { opened } from './play.ts';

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
