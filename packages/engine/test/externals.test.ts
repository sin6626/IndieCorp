import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, currentDecision, derived, endDay, replay } from '../src/index.ts';
import type { Action, GameState, LogEntry } from '../src/index.ts';
import { officialProfile } from '../src/tables.ts';
import { EngineError } from '../src/types.ts';
import { opened } from './play.ts';

const SCOUT = 'agent1qscout';
const BLAZE = officialProfile('blaze')!;

const rejects = (state: GameState, action: Action, code: string) =>
  assert.throws(
    () => applyAction(state, action),
    (error: unknown) => error instanceof EngineError && error.code === code,
  );

/** v2：解雇 Mira 腾出工位后雇一名增长岗位的外部员工，在职为 Blaze 和外部员工。 */
function withScout(): GameState {
  const game = applyAction(opened('v2'), { type: 'fire', staffId: 'mira' });
  return applyAction(game, { type: 'hire', staffId: SCOUT, role: 'growth' });
}

test('外部员工的属性和日费率按所选岗位的官方员工继承；地址或岗位无效时拒绝', () => {
  const seat = applyAction(opened('v2'), { type: 'fire', staffId: 'mira' });
  const scout = withScout().staff.at(-1)!;
  assert.deepEqual(scout.profile, { id: SCOUT, role: 'growth', attrs: BLAZE.attrs, dailyRate: BLAZE.dailyRate, external: true });
  assert.equal(withScout().cash, seat.cash - BLAZE.dailyRate, '签约费为 1 天日费率');

  rejects(seat, { type: 'hire', staffId: SCOUT }, 'invalidProfile');
  rejects(seat, { type: 'hire', staffId: SCOUT, role: 'janitor' as never }, 'invalidProfile');
  rejects(seat, { type: 'hire', staffId: 'roast', role: 'growth' }, 'invalidProfile');
  rejects(seat, { type: 'hire', staffId: 'Agent1qSCOUT', role: 'growth' }, 'invalidProfile');
  const spoofed = applyAction(seat, { type: 'hire', staffId: 'rex', role: 'intern' });
  assert.deepEqual(spoofed.staff.at(-1)!.profile, officialProfile('rex'), '官方 id 一律按数据表档案雇佣');
});

test('伪造日志里的自定义属性和低日费率不起作用：重放仍按岗位模板', () => {
  const honest = withScout();
  const forged = honest.log.map((entry) =>
    entry.type === 'hire' && entry.staffId === SCOUT
      ? { ...entry, profile: { id: SCOUT, role: 'growth', attrs: { ENG: 10, UX: 10, GRO: 10, RES: 10 }, dailyRate: 1, external: true } }
      : entry,
  ) as LogEntry[];
  // 日志原样保留（多出来的字段没人读），其余状态与诚实日志完全相同。
  assert.deepEqual({ ...replay(0, forged, 'v2'), log: honest.log }, honest);
});

test('失联期间不计日费率、不发言、心情不变；恢复从次日起生效', () => {
  const before = withScout();
  const offline = applyAction(before, { type: 'agentOffline', staffId: SCOUT });
  assert.equal(derived(offline).dailyBurn, derived(before).dailyBurn - BLAZE.dailyRate);
  assert.equal(derived(offline).onlineHeadcount, 1);

  let state = endDay(offline);
  assert.equal(state.staff[1]!.mood, 70, '失联员工心情不变');
  while (state.day < 4) state = endDay(state);
  assert.ok(!currentDecision(state)!.options.some((option) => option.speaker === SCOUT), '失联员工不参与发言');

  state = applyAction(state, { type: 'agentOnline', staffId: SCOUT });
  assert.equal(state.staff[1]!.offline, true, '恢复当天仍按失联处理');
  state = endDay(applyAction(state, { type: 'decide', option: 'A' }));
  assert.equal(state.staff[1]!.offline, false);
  assert.deepEqual(replay(0, state.log, 'v2'), state);
});

test('解雇：遣散费为日费率的 3 倍，其余在线员工心情 -8，失联员工心情不变；现金不够时不可解雇', () => {
  // 工位直接放宽到 4 个，凑出 Mira、Blaze 加一名失联的外部员工。
  let team = applyAction({ ...opened('v2'), seatCap: 4 }, { type: 'hire', staffId: SCOUT, role: 'growth' });
  team = applyAction(team, { type: 'agentOffline', staffId: SCOUT });
  const fired = applyAction(team, { type: 'fire', staffId: 'mira' });
  assert.equal(fired.cash, team.cash - 3 * 38);
  assert.deepEqual(
    fired.staff.map((employee) => [employee.profile.id, employee.mood]),
    [
      ['blaze', team.staff[1]!.mood - 8],
      [SCOUT, team.staff[2]!.mood],
    ],
  );

  const online = withScout();
  assert.equal(applyAction(online, { type: 'fire', staffId: SCOUT }).cash, online.cash - 3 * BLAZE.dailyRate, '在线的外部员工照付遣散费');
  rejects({ ...team, cash: 3 * 38 - 1 }, { type: 'fire', staffId: 'mira' }, 'insufficientCash');
  rejects(team, { type: 'fire', staffId: 'nova' }, 'notEmployed');
  rejects(opened('v2'), { type: 'fire', staffId: 'mira', replacement: { staffId: 'atlas' } }, 'invalidAction');
});

test('解雇失联外部员工免遣散费，其余员工心情仍 -8', () => {
  const offline = applyAction(withScout(), { type: 'agentOffline', staffId: SCOUT });
  const fired = applyAction(offline, { type: 'fire', staffId: SCOUT });
  assert.equal(fired.cash, offline.cash);
  assert.equal(fired.staff[0]!.mood, offline.staff[0]!.mood - 8);
  assert.ok(fired.departed.includes(SCOUT));
});

test('免遣散费的解雇不看现金：日内现金为负时仍可解雇失联外部员工，也可以补招替换最后 1 名失联员工', () => {
  const offline = applyAction(withScout(), { type: 'agentOffline', staffId: SCOUT });
  const broke = { ...offline, cash: -50 };
  const fired = applyAction(broke, { type: 'fire', staffId: SCOUT });
  assert.equal(fired.cash, -50);
  assert.ok(fired.departed.includes(SCOUT));
  rejects(broke, { type: 'fire', staffId: 'blaze' }, 'insufficientCash');

  const alone = { ...applyAction(applyAction(withScout(), { type: 'fire', staffId: 'blaze' }), { type: 'agentOffline', staffId: SCOUT }), cash: -50 };
  const replaced = applyAction(alone, { type: 'fire', staffId: SCOUT, replacement: { staffId: 'atlas' } });
  assert.deepEqual([replaced.cash, replaced.staff.map((employee) => employee.profile.id)], [-50, ['atlas']]);
});

test('最后 1 人：在线的不可解雇；失联外部员工须同时补招，补招免签约费，两步一起生效', () => {
  const lastOnline = applyAction(withScout(), { type: 'fire', staffId: 'blaze' });
  rejects(lastOnline, { type: 'fire', staffId: SCOUT }, 'lastEmployee');
  rejects(lastOnline, { type: 'fire', staffId: SCOUT, replacement: { staffId: 'atlas' } }, 'lastEmployee');

  const alone = applyAction(lastOnline, { type: 'agentOffline', staffId: SCOUT });
  rejects(alone, { type: 'fire', staffId: SCOUT }, 'lastEmployee');
  const replaced = applyAction(alone, { type: 'fire', staffId: SCOUT, replacement: { staffId: 'atlas' } });
  assert.deepEqual(
    replaced.staff.map((employee) => [employee.profile.id, employee.mood]),
    [['atlas', 70]],
  );
  assert.equal(replaced.cash, alone.cash, '免遣散费、免签约费');
  assert.deepEqual(replay(0, replaced.log, 'v2'), replaced);
  assert.deepEqual(replaced.log.at(-1), { type: 'fire', staffId: SCOUT, replacement: { staffId: 'atlas' }, seq: replaced.log.length - 1, day: alone.day });

  // 补招不成立时整步作废：失联员工仍在职，状态不变，不会出现 0 人。
  const snapshot = JSON.stringify(alone);
  rejects(alone, { type: 'fire', staffId: SCOUT, replacement: { staffId: 'blaze' } }, 'departed');
  rejects(alone, { type: 'fire', staffId: SCOUT, replacement: { staffId: SCOUT, role: 'growth' } }, 'departed');
  rejects(alone, { type: 'fire', staffId: SCOUT, replacement: { staffId: 'agent1qother' } }, 'invalidProfile');
  assert.equal(JSON.stringify(alone), snapshot);
  assert.equal(alone.staff.length, 1);
});

test('重放不变量：官方员工的失联或恢复事件使重放失败', () => {
  const start = opened('v2');
  rejects(start, { type: 'agentOffline', staffId: 'mira' }, 'notExternal');
  const forge = (type: 'agentOffline' | 'agentOnline') => [...start.log, { type, staffId: 'mira', seq: start.log.length, day: start.day }] as LogEntry[];
  for (const type of ['agentOffline', 'agentOnline'] as const) {
    assert.throws(
      () => replay(0, forge(type), 'v2'),
      (error: unknown) => error instanceof EngineError && error.code === 'notExternal',
      type,
    );
  }
});
