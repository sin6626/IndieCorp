import assert from 'node:assert/strict';
import test from 'node:test';
import { replay } from '@indiecorp/engine';
import type { GameController } from './controller.ts';
import { memoryStorage } from './save.ts';
import { FakeScheduler, newGame } from './testing.ts';

/** 打开当天的决策卡就选 A；等决策后的 1 秒停顿结束。返回此刻的日期。 */
function settleDecision(controller: GameController, scheduler: FakeScheduler): number {
  const { decision } = controller.getSnapshot();
  if (decision) {
    controller.act({ type: decision.source.kind === 'fixed' ? 'decide' : 'decideCrisis', option: 'A' });
    scheduler.advance(1000);
  }
  return controller.getSnapshot().state.day;
}

test('1× 每 2 秒、2× 每 1 秒触发一次日终', () => {
  const { controller, scheduler } = newGame();
  assert.equal(settleDecision(controller, scheduler), 1);
  scheduler.advance(1900);
  assert.equal(controller.getSnapshot().state.day, 1);
  scheduler.advance(100);
  assert.equal(controller.getSnapshot().state.day, 2);
  scheduler.advance(2000);
  assert.equal(controller.getSnapshot().state.day, 3);

  controller.setSpeed(2);
  assert.equal(controller.getSnapshot().clock.dayDurationMs, 1000);
  scheduler.advance(1000);
  assert.equal(settleDecision(controller, scheduler), 4, 'D4 是决策日');
  scheduler.advance(1000);
  assert.equal(controller.getSnapshot().state.day, 5);
  scheduler.advance(1000);
  assert.equal(controller.getSnapshot().state.day, 6);
});

test('决策日暂停在当天开头，决策卡关闭 1 秒后才开始计时', () => {
  const { controller, scheduler } = newGame();
  scheduler.advance(30_000);
  assert.equal(controller.getSnapshot().state.day, 1, '决策卡打开时日历不走');
  assert.equal(controller.getSnapshot().clock.paused, true);
  controller.act({ type: 'decide', option: 'A' });
  scheduler.advance(900);
  assert.equal(controller.clock.progress(), 0);
  scheduler.advance(100);
  assert.equal(controller.getSnapshot().clock.paused, false);
  scheduler.advance(2000);
  assert.equal(controller.getSnapshot().state.day, 2);
});

test('暂停期间不触发日终，继续后进度从暂停点接着走', () => {
  const { controller, scheduler } = newGame();
  settleDecision(controller, scheduler);
  scheduler.advance(1000);
  assert.equal(controller.clock.progress(), 0.5);
  controller.pause();
  scheduler.advance(60_000);
  assert.equal(controller.getSnapshot().state.day, 1);
  assert.equal(controller.clock.progress(), 0.5);
  controller.resume();
  assert.equal(controller.clock.progress(), 0.5);
  scheduler.advance(500);
  assert.equal(controller.clock.progress(), 0.75);
  scheduler.advance(500);
  assert.equal(controller.getSnapshot().state.day, 2);
});

test('面板和页面隐藏的暂停自动恢复，手动暂停保持', () => {
  const { controller, scheduler, visibility } = newGame();
  settleDecision(controller, scheduler);
  const paused = () => controller.getSnapshot().clock.paused;

  controller.openPanel();
  controller.openPanel();
  controller.closePanel();
  assert.equal(paused(), true, '还有面板开着');
  controller.closePanel();
  assert.equal(paused(), false);

  visibility.set(true);
  assert.equal(paused(), true);
  visibility.set(false);
  assert.equal(paused(), false, '回到前台自动恢复');

  controller.pause();
  controller.openPanel();
  controller.closePanel();
  visibility.set(true);
  visibility.set(false);
  assert.equal(paused(), true, '手动暂停不被面板或页面可见性恢复');
  assert.equal(controller.getSnapshot().clock.manualPause, true);
  controller.resume();
  assert.equal(paused(), false);
});

test('控制器只创建一个定时器，dispose 后清掉', () => {
  const { controller, scheduler, visibility } = newGame();
  for (let i = 0; i < 40; i++) {
    settleDecision(controller, scheduler);
    controller.setSpeed(i % 2 ? 1 : 2);
    controller.pause();
    controller.resume();
    visibility.set(true);
    visibility.set(false);
    scheduler.advance(2000);
  }
  assert.equal(scheduler.created, 1);
  controller.dispose();
  const day = controller.getSnapshot().state.day;
  scheduler.advance(60_000);
  assert.equal(controller.getSnapshot().state.day, day);
});

test('用控制器脚本化打完 30 天，结果与引擎 replay 相同；快照只在变化时换引用', () => {
  const storage = memoryStorage();
  const { controller, scheduler } = newGame({ storage }, 11);
  let notified = 0;
  controller.subscribe(() => (notified += 1));
  const first = controller.getSnapshot();
  assert.equal(controller.getSnapshot(), first, '没有变化时快照引用不变');

  while (controller.getSnapshot().state.phase !== 'over') {
    const { state, derived } = controller.getSnapshot();
    if (state.phase === 'decision') settleDecision(controller, scheduler);
    else if (derived.chatsLeft > 0 && state.day % 3 === 0) controller.act({ type: 'chatAnswered', staffId: 'mira' });
    scheduler.advance(100);
  }
  const { state, ending } = controller.getSnapshot();
  assert.equal(state.history.length, 30);
  assert.ok(ending);
  assert.deepEqual(state, replay(state.seed, state.log, state.rules));
  assert.ok(notified > 30);
  assert.ok(storage.items.size === 1, '只留 1 局');
});
