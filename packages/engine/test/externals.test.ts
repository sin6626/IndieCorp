import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, currentDecision, derived, endDay, replay } from '../src/index.ts';
import type { GameState, StaffProfile } from '../src/index.ts';
import { EngineError } from '../src/types.ts';
import { opened } from './play.ts';

const scout: StaffProfile = { id: 'agent1qscout', role: 'growth', attrs: { ENG: 3, UX: 4, GRO: 8, RES: 5 }, dailyRate: 30, external: true };

/** v2：解雇 Mira 腾出工位后雇外部员工，在职为 Blaze 和外部员工。 */
function withScout(): GameState {
  const game = applyAction(opened('v2'), { type: 'fire', staffId: 'mira' });
  return applyAction(game, { type: 'hire', staffId: scout.id, profile: scout });
}

test('外部员工按档案雇佣，档案无效或与官方 id 冲突时拒绝', () => {
  const seat = applyAction(opened('v2'), { type: 'fire', staffId: 'mira' });
  assert.equal(withScout().cash, seat.cash - 30, '签约费为 1 天日费率');
  const invalid = (profile: StaffProfile) =>
    assert.throws(
      () => applyAction(seat, { type: 'hire', staffId: profile.id, profile }),
      (error: unknown) => error instanceof EngineError && error.code === 'invalidProfile',
    );
  invalid({ ...scout, attrs: { ...scout.attrs, GRO: 11 } });
  invalid({ ...scout, dailyRate: 0 });
  invalid({ ...scout, external: false });
  const spoofed = applyAction(seat, { type: 'hire', staffId: 'rex', profile: { ...scout, id: 'rex' } });
  assert.equal(spoofed.staff.at(-1)!.profile.attrs.GRO, 9, '官方 id 一律按数据表档案雇佣');
});

test('失联期间不计日费率、不发言、心情不变；恢复从次日起生效', () => {
  const before = withScout();
  const offline = applyAction(before, { type: 'agentOffline', staffId: scout.id });
  assert.equal(derived(offline).dailyBurn, derived(before).dailyBurn - 30);
  assert.equal(derived(offline).onlineHeadcount, 1);

  let state = endDay(offline);
  assert.equal(state.staff[1]!.mood, 70, '失联员工心情不变');
  while (state.day < 4) state = endDay(state);
  assert.ok(!currentDecision(state)!.options.some((option) => option.speaker === scout.id), '失联员工不参与发言');

  state = applyAction(state, { type: 'agentOnline', staffId: scout.id });
  assert.equal(state.staff[1]!.offline, true, '恢复当天仍按失联处理');
  state = endDay(applyAction(state, { type: 'decide', option: 'A' }));
  assert.equal(state.staff[1]!.offline, false);
  assert.deepEqual(replay(0, state.log, 'v2'), state);
});

test('解雇失联外部员工免遣散费；最后 1 名是失联外部员工时须同时补招，补招免签约费', () => {
  const offline = applyAction(withScout(), { type: 'agentOffline', staffId: scout.id });
  const fired = applyAction(offline, { type: 'fire', staffId: scout.id });
  assert.equal(fired.cash, offline.cash);

  let alone = applyAction(withScout(), { type: 'fire', staffId: 'blaze' });
  alone = applyAction(alone, { type: 'agentOffline', staffId: scout.id });
  assert.throws(
    () => applyAction(alone, { type: 'fire', staffId: scout.id }),
    (error: unknown) => error instanceof EngineError && error.code === 'lastEmployee',
  );
  const replaced = applyAction(alone, { type: 'fire', staffId: scout.id, replacement: { staffId: 'atlas' } });
  assert.deepEqual(
    replaced.staff.map((employee) => [employee.profile.id, employee.mood]),
    [['atlas', 70]],
  );
  assert.equal(replaced.cash, alone.cash);
});
