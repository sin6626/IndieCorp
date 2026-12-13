import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, endDay, replay } from '../src/index.ts';
import type { GameState, LogEntry, Rules } from '../src/index.ts';
import { EngineError } from '../src/types.ts';
import { opened, playScripted } from './play.ts';

const RULES: Rules[] = ['v1', 'v2', 'v3'];

test('同一种子加同一操作日志重放两次，30 天快照与终局状态逐字段相等', () => {
  for (const rules of RULES) {
    for (let seed = 0; seed < 30; seed++) {
      const live = playScripted(seed, rules);
      const first = replay(seed, live.log, rules);
      const second = replay(seed, live.log, rules);
      assert.equal(first.history.length, 30, `${rules} 种子 ${seed} 应打满 30 天`);
      assert.deepEqual(first.history, second.history);
      assert.deepEqual(first, live);
    }
  }
});

test('netCashFlow 逐天从左到右累加，严格等于 D30 现金减 $4,000', () => {
  for (const rules of RULES) {
    for (let seed = 0; seed < 200; seed++) {
      const { history } = playScripted(seed, rules);
      let sum = 0;
      for (const snapshot of history) sum += snapshot.netCashFlow;
      assert.equal(sum, history.at(-1)!.cash - 4000, `${rules} 种子 ${seed}`);
      assert.equal(history[0]!.netCashFlow, history[0]!.cash - 4000, 'D1 以 $4,000 为前一天现金');
    }
  }
});

test('快照字段齐全：日收入不低于日支出的日子跑道为空', () => {
  const { history } = playScripted(3, 'v1');
  assert.deepEqual(Object.keys(history[0]!).sort(), [
    'cash',
    'dailyBurn',
    'dailyIncome',
    'day',
    'headcount',
    'morale',
    'mrr',
    'netCashFlow',
    'nps',
    'onlineHeadcount',
    'paidUsers',
    'profitable',
    'runwayDays',
    'stage',
  ]);
  for (const snapshot of history) {
    assert.equal(snapshot.stage, Math.floor((snapshot.day - 1) / 6) + 1);
    if (snapshot.dailyIncome >= snapshot.dailyBurn) assert.equal(snapshot.runwayDays, null);
  }
});

function chat(state: GameState, times: number): GameState {
  for (let i = 0; i < times; i++) state = applyAction(state, { type: 'chatAnswered', staffId: 'mira' });
  return state;
}

test('同一阶段第 4 条「私聊已答复」使重放失败；下一阶段额度重置为 3', () => {
  const threeChats = endDay(chat(opened('v1'), 3));
  assert.throws(
    () => applyAction(threeChats, { type: 'chatAnswered', staffId: 'blaze' }),
    (error: unknown) => error instanceof EngineError && error.code === 'chatQuotaExceeded',
  );

  const tampered: LogEntry[] = [...threeChats.log, { seq: threeChats.log.length, day: 2, type: 'chatAnswered', staffId: 'blaze' }];
  assert.throws(
    () => replay(0, tampered, 'v1'),
    (error: unknown) => error instanceof EngineError && error.code === 'chatQuotaExceeded' && error.message.startsWith(`log[${threeChats.log.length}]`),
  );

  let state = threeChats;
  while (state.day < 7) state = state.phase === 'decision' ? applyAction(state, { type: 'decide', option: 'B' }) : endDay(state);
  state = chat(applyAction(state, { type: 'decide', option: 'B' }), 3);
  assert.deepEqual(state.chatsUsed, [3, 3, 0, 0, 0]);
  assert.deepEqual(replay(0, state.log, 'v1'), state);
});

test('日志序号或日期与重放进度不符时重放失败', () => {
  const { log } = opened('v1');
  const reorder = (entries: LogEntry[]) => () => replay(0, entries, 'v1');
  const isLogOrder = (error: unknown) => error instanceof EngineError && error.code === 'logOrder';
  assert.throws(reorder([log[1]!, log[0]!, log[2]!]), isLogOrder);
  assert.throws(reorder([log[0]!, log[1]!, { ...log[2]!, day: 2 }]), isLogOrder);
});

test('失联与恢复只能发生在外部员工身上', () => {
  const start = opened('v2');
  assert.throws(
    () => applyAction(start, { type: 'agentOffline', staffId: 'mira' }),
    (error: unknown) => error instanceof EngineError && error.code === 'notExternal',
  );
});
