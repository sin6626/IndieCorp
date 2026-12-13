import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, createGame, currentDecision, derived, replay } from '@indiecorp/engine';
import type { DailySnapshot, DecisionView, GameState, LogEntry } from '@indiecorp/engine';
import { STRATEGIES, playNew } from '../../../../../packages/engine/scripts/bots.ts';
import type { AiEntry } from './save.ts';
import { memoryStorage, readSave, writeSave } from './save.ts';
import { SEAT_COUNT, seatsFromLog, studioView } from './studio.ts';
import type { StudioInput, StudioView } from './studio.ts';
import { EXTERNAL, IDEA } from './testing.ts';

/** D1 拍板后的营业日（v3，开局 mira + blaze）。 */
function opened(): GameState {
  let state = createGame(0, 'v3');
  for (const staffId of ['mira', 'blaze']) state = applyAction(state, { type: 'hire', staffId });
  return applyAction(state, { type: 'decide', option: 'A' });
}
const view = (state: GameState, extra: Partial<StudioInput> = {}): StudioView =>
  studioView({ state, derived: derived(state), decision: currentDecision(state), texts: [], ...extra });
const seat = (studio: StudioView, staffId: string) => studio.seats.find((item) => item.staffId === staffId)!;
const pending = (agentId: string, requestedAt: string): AiEntry => ({ id: `chat:${requestedAt}`, kind: 'chat', agentId, day: 1, status: 'pending', requestedAt });
const day = (mrr: number, n: number): DailySnapshot => ({ ...opened().history[0]!, day: n, mrr }) as DailySnapshot;

test('8 个固定工位：入职坐最前面的空位，离开留下空位、其他人不挪；未解锁工位带解锁门槛', () => {
  let state = { ...opened(), seatCap: 4, cash: 100000 };
  state = applyAction(state, { type: 'hire', staffId: 'atlas' });
  state = applyAction(state, { type: 'hire', staffId: 'juno' });
  state = applyAction(state, { type: 'fire', staffId: 'blaze' });
  let studio = view(state);
  assert.deepEqual(
    studio.seats.map((item) => [item.staffId, item.state]),
    [['mira', 'working'], ['blaze', 'leaving'], ['atlas', 'joining'], ['juno', 'joining'], [null, null], [null, null], [null, null], [null, null]],
  );
  assert.deepEqual(
    studio.seats.map((item) => [item.locked, item.unlockMrr]),
    [[false, null], [false, null], [false, null], [false, null], [true, 3000], [true, 3000], [true, 6000], [true, 6000]],
  );

  state = applyAction(state, { type: 'endDay' });
  studio = view(state);
  assert.deepEqual([studio.seats[1]!.staffId, studio.seats[1]!.state, studio.seats[1]!.lastLeft], [null, null, { staffId: 'blaze', day: 1 }], '日终后工位变空，写「Blaze 已离开 · D1」');
  state = applyAction(state, { type: 'hire', staffId: 'lex' });
  assert.deepEqual(
    view(state).seats.slice(0, 4).map((item) => item.staffId),
    ['mira', 'lex', 'atlas', 'juno'],
    '新人坐进最前面的空位，Atlas、Juno 不动',
  );
});

test('工位绑定只来自操作日志：随机策略 20 局里每个人入职到离开都坐同一个工位，座位与在职名单一致；存档恢复后不变', () => {
  for (let seed = 0; seed < 20; seed++) {
    const final = playNew(seed, 'v3', STRATEGIES.random(seed));
    const seatOf = new Map<string, number>();
    for (let length = 1; length <= final.log.length; length++) {
      const { seats } = seatsFromLog(final.log.slice(0, length));
      seats.forEach((staffId, index) => {
        if (staffId === null) return;
        const before = seatOf.get(staffId);
        assert.ok(before === undefined || before === index, `种子 ${seed}：${staffId} 换了工位`);
        seatOf.set(staffId, index);
      });
      if (final.log[length - 1]!.type === 'endDay') {
        const state = replay(seed, final.log.slice(0, length), 'v3');
        assert.deepEqual(new Set(seats.filter((id) => id !== null)), new Set(state.staff.map((employee) => employee.profile.id)), `种子 ${seed} 第 ${length} 条`);
      }
    }
  }

  const final = playNew(3, 'v3', STRATEGIES.random(3));
  const storage = memoryStorage();
  writeSave(storage, { state: final, idea: IDEA, startedAt: '2026-12-14T13:00:00.000Z', sessionId: null, texts: [] });
  const restored = readSave(storage);
  assert.ok(restored?.ok);
  assert.deepEqual(view(restored.game.state).seats, view(final).seats);
  assert.deepEqual(seatsFromLog(JSON.parse(JSON.stringify(final.log)) as LogEntry[]).seats, seatsFromLog(final.log).seats);
});

test('工作中：普通日、没有等待中的请求、心情不低', () => {
  const studio = view(opened());
  assert.deepEqual(
    studio.seats.slice(0, 2).map((item) => [item.staffId, item.state, item.low]),
    [
      ['mira', 'working', false],
      ['blaze', 'working', false],
    ],
  );
  assert.deepEqual([studio.alarm, studio.celebration, studio.debates], [null, null, []]);
});

test('思考中：等待该员工的回复，给出最早那个请求的发出时间', () => {
  const studio = view(opened(), { texts: [pending('mira', '2026-12-14T13:00:05.000Z'), pending('mira', '2026-12-14T13:00:01.000Z'), { ...pending('blaze', 'x'), status: 'arrived' }] });
  assert.deepEqual([seat(studio, 'mira').state, seat(studio, 'mira').waitingSince], ['thinking', '2026-12-14T13:00:01.000Z']);
  assert.equal(seat(studio, 'blaze').state, 'working', '已到达的不算');
});

test('争论：关键决策日的倡议者，写出自己支持的选项和对立的倡议者；冲突组合同为倡议者时连线标冲突', () => {
  let state = createGame(0, 'v3');
  for (const staffId of ['atlas', 'blaze']) state = applyAction(state, { type: 'hire', staffId });
  const studio = view(state);
  assert.deepEqual(seat(studio, 'blaze').argument, { option: 'B', against: [{ staffId: 'atlas', option: 'C', conflict: true }] });
  assert.deepEqual([seat(studio, 'atlas').state, seat(studio, 'blaze').state], ['arguing', 'arguing']);
  assert.deepEqual(studio.debates, [{ a: 'blaze', b: 'atlas', conflict: true }]);
  assert.deepEqual(studio.chemistry, [{ kind: 'conflict', a: 'atlas', b: 'blaze' }]);

  let calm = createGame(0, 'v3');
  for (const staffId of ['mira', 'juno']) calm = applyAction(calm, { type: 'hire', staffId });
  const synergy = view(calm);
  assert.deepEqual(synergy.debates, [{ a: 'mira', b: 'juno', conflict: false }]);
  assert.deepEqual(synergy.chemistry, [{ kind: 'synergy', a: 'mira', b: 'juno' }]);
});

test('警报：突发危机日（优先）或跑道不超过 5 天，全场景只有 1 个警报，空闲的人都进入警报状态', () => {
  const tight = { ...opened(), cash: 200 };
  const runway = view(tight);
  assert.equal(runway.alarm?.reason, 'runway');
  assert.ok(runway.alarm && runway.alarm.reason === 'runway' && runway.alarm.runwayDays <= 5);
  assert.deepEqual(
    runway.seats.slice(0, 2).map((item) => item.state),
    ['alarm', 'alarm'],
  );
  assert.equal(view({ ...opened(), cash: 100000 }).alarm, null);

  const crisis = { ...opened(), cash: 100000, crisis: { scheduled: null, count: 1, lastDay: 1, seen: ['outage' as const] } };
  assert.deepEqual(view(crisis).alarm, { reason: 'crisis', crisis: 'outage', runwayDays: derived(crisis).runwayDays });
  assert.deepEqual(view({ ...crisis, cash: 200 }).alarm?.reason, 'crisis', '危机日压过跑道警报');
  assert.equal(view({ ...crisis, crisis: { ...crisis.crisis, lastDay: 0 } }).alarm, null, '危机日过去就解除');
});

test('离职：解雇、协商裁员和放手的人在离开那一刻起到下一次日终前演离职；放手发生在日终之后也算', () => {
  const trio = () => applyAction({ ...opened(), seatCap: 4, cash: 100000 }, { type: 'hire', staffId: 'atlas' });
  const fired = applyAction(trio(), { type: 'fire', staffId: 'atlas' });
  assert.deepEqual([view(fired).seats[2]!.staffId, view(fired).seats[2]!.state], ['atlas', 'leaving']);

  // 心情低于 20 的两人在日终摊牌，放手后已经进入次日，仍演离职。
  const unhappy = trio();
  unhappy.staff[1]!.mood = 5;
  const ultimatum = applyAction(unhappy, { type: 'endDay' });
  assert.equal(ultimatum.phase, 'ultimatum');
  const released = applyAction(ultimatum, { type: 'ultimatum', staffId: 'blaze', choice: 'release' });
  assert.equal(released.day, 2);
  assert.deepEqual([view(released).seats[1]!.staffId, view(released).seats[1]!.state], ['blaze', 'leaving']);
  assert.deepEqual(view(applyAction(released, { type: 'endDay' })).seats[1]!.lastLeft, { staffId: 'blaze', day: 1 });

  const crunch = { ...opened(), day: 2, cash: 450 };
  const crisisDay = applyAction(crunch, { type: 'endDay' });
  const laidOff = applyAction(applyAction(crisisDay, { type: 'decideCrisis', option: 'C' }), { type: 'layoff', staffId: 'blaze' });
  assert.deepEqual([view(laidOff).seats[1]!.staffId, view(laidOff).seats[1]!.state], ['blaze', 'leaving']);
});

test('低落：心情低于 35；主状态被更高优先级压住时仍有 low 标记', () => {
  const state = opened();
  state.staff[0]!.mood = 34.9;
  state.staff[1]!.mood = 35;
  const studio = view(state);
  assert.deepEqual([seat(studio, 'mira').state, seat(studio, 'mira').low, seat(studio, 'blaze').state], ['low', true, 'working']);
  const busy = view(state, { texts: [pending('mira', '2026-12-14T13:00:00.000Z')] });
  assert.deepEqual([seat(busy, 'mira').state, seat(busy, 'mira').low], ['thinking', true]);
});

test('庆祝：最近一次日终解锁了工位，或 MRR 首次达到 $10,000；下一次日终后结束', () => {
  const state = opened();
  const at = (history: DailySnapshot[]) => view({ ...state, history }).celebration;
  assert.deepEqual(at([day(500, 1), day(1200, 2)]), { reason: 'seatUnlock', seatCap: 4 });
  assert.deepEqual(at([day(500, 1), day(7000, 2)]), { reason: 'seatUnlock', seatCap: 8 }, '一天跨多档按引擎规则直接到最高档');
  assert.equal(at([day(1200, 1), day(1500, 2)]), null, '解锁是前一天的事');
  assert.deepEqual(at([day(9000, 1), day(10200, 2)]), { reason: 'mrr', mrr: 10200 });
  assert.equal(at([day(10100, 1), day(9000, 2), day(10200, 3)]), null, '只有首次');
  assert.equal(view({ ...state, history: [day(500, 1), day(1200, 2)] }).seats[0]!.state, 'celebrating');
});

test('入职：开局之后雇的人在下一次日终前演入职；开局 2 人不算', () => {
  const hired = applyAction({ ...opened(), seatCap: 4, cash: 100000 }, { type: 'hire', staffId: 'atlas' });
  assert.deepEqual(
    view(hired).seats.slice(0, 3).map((item) => item.state),
    ['working', 'working', 'joining'],
  );
  assert.equal(view(applyAction(hired, { type: 'endDay' })).seats[2]!.state, 'working');
});

test('失联：外部员工失联时演请假', () => {
  let state = applyAction({ ...opened(), cash: 100000 }, { type: 'fire', staffId: 'blaze' });
  state = applyAction(applyAction(state, { type: 'endDay' }), { type: 'hire', staffId: EXTERNAL, role: 'growth' });
  state = applyAction(state, { type: 'agentOffline', staffId: EXTERNAL });
  assert.deepEqual([seat(view(state), EXTERNAL).state, seat(view(state), EXTERNAL).index], ['offline', 1]);
});

test('状态优先级：离职 > 失联 > 入职 > 思考中 > 争论 > 警报 > 庆祝 > 低落 > 工作中', () => {
  // 一个人同时满足全部条件，逐个去掉最高的那个。
  const base = applyAction({ ...opened(), seatCap: 4, cash: 100000 }, { type: 'hire', staffId: 'atlas' });
  base.staff[2]!.mood = 10;
  const decision: DecisionView = { ...currentDecision(createGame(0, 'v3'))!, options: [] };
  const arguing: DecisionView = {
    ...decision,
    options: [
      { id: 'A', lead: 'ENG', speaker: 'atlas', scale: 1, cashCost: 0, directions: {} as DecisionView['options'][number]['directions'], disabled: false },
      { id: 'B', lead: 'GRO', speaker: 'mira', scale: 1, cashCost: 0, directions: {} as DecisionView['options'][number]['directions'], disabled: false },
    ],
  };
  const everything = {
    state: { ...base, history: [day(500, 1), day(1200, 2)] },
    derived: { ...derived(base), runwayDays: 3 },
    decision: arguing,
    texts: [pending('atlas', '2026-12-14T13:00:00.000Z')],
  };
  const atlas = (input: StudioInput) => studioView(input).seats[2]!.state;
  const offline = structuredClone(everything.state);
  offline.staff[2]!.offline = true;
  const afterDayEnd = (state: GameState) => ({ ...state, log: [...state.log, { type: 'endDay' as const, seq: state.log.length, day: state.day }] });

  assert.equal(atlas({ ...everything, state: offline }), 'offline');
  assert.equal(atlas(everything), 'joining');
  const settled = { ...everything, state: afterDayEnd(everything.state) };
  assert.equal(atlas(settled), 'thinking');
  assert.equal(atlas({ ...settled, texts: [] }), 'arguing');
  assert.equal(atlas({ ...settled, texts: [], decision: null }), 'alarm');
  assert.equal(atlas({ ...settled, texts: [], decision: null, derived: derived(base) }), 'celebrating');
  assert.equal(atlas({ ...settled, texts: [], decision: null, derived: derived(base), state: { ...settled.state, history: [] } }), 'low');
  const cheerful = structuredClone(settled.state);
  cheerful.staff[2]!.mood = 70;
  assert.equal(atlas({ ...settled, texts: [], decision: null, derived: derived(base), state: { ...cheerful, history: [] } }), 'working');

  // 离职压过一切：同一个工位上的人刚离开时，不管还有什么条件都演离职。
  const left = applyAction(everything.state, { type: 'fire', staffId: 'atlas' });
  assert.equal(studioView({ ...everything, state: left }).seats[2]!.state, 'leaving');
  assert.equal(SEAT_COUNT, 8);
});
