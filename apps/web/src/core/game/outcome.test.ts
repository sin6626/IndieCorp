import assert from 'node:assert/strict';
import test from 'node:test';
import { MOOD, derived, replay } from '@indiecorp/engine';
import { GameController } from './controller.ts';
import { memoryStorage, readSave, writeSave } from './save.ts';
import { FakeScheduler, IDEA, earlyCrunch, newGame } from './testing.ts';

const close = (actual: number, expected: number, message?: string) => assert.ok(Math.abs(actual - expected) < 1e-9, `${message ?? ''} ${actual} ≠ ${expected}`);

test('固定决策：拍板后立刻给出前后真实差值和新挂上的持续效果；不进存档、不写日志，下一张决策卡出现或界面关掉时清空', (t) => {
  const { controller, scheduler } = newGame({}, 7, 'v3', ['mira', 'blaze']);
  t.after(() => controller.dispose());
  const before = controller.getSnapshot();
  const card = before.decision!;
  const picked = card.options.find((option) => option.id === 'A')!;
  assert.equal(before.lastDecisionOutcome, null);

  controller.act({ type: 'decide', option: 'A' });
  const after = controller.getSnapshot();
  const outcome = after.lastDecisionOutcome!;
  assert.deepEqual([outcome.day, outcome.optionId, outcome.decision.source, outcome.laidOff, outcome.generatingAsset], [1, 'A', { kind: 'fixed', event: 'positioning' }, null, true]);
  // D1 产品定位 A：口碑 +10（倡议者加成）、30 天流失 ×0.8，不动现金和 MRR。
  close(outcome.npsDelta, 10 * picked.scale, '口碑');
  close(outcome.npsDelta, after.state.nps - before.state.nps);
  assert.deepEqual([outcome.cashDelta, outcome.mrrDelta], [0, 0]);
  assert.equal(outcome.moraleDelta, derived(after.state).morale - derived(before.state).morale);
  assert.deepEqual(
    outcome.modifiers.map((modifier) => modifier.kind),
    ['churn'],
  );
  close(outcome.modifiers[0]!.value, 1 - 0.2 * picked.scale, '流失倍率');
  assert.equal(outcome.modifiers[0]!.until, 30);
  const mood = new Map(outcome.moodDeltas.map((item) => [item.staffId, item.delta]));
  assert.equal(mood.get(picked.speaker!), MOOD.chosenSpeaker, '被选中的倡议者');
  const rejected = card.options.find((option) => option.speaker !== null && option.id !== 'A')!.speaker!;
  assert.ok(mood.get(rejected)! < 0, '落选的倡议者');

  assert.deepEqual(after.state, replay(after.state.seed, after.state.log, after.state.rules), '回执不碰引擎状态和日志');
  const storage = memoryStorage();
  writeSave(storage, { ...after, texts: [] });
  assert.ok(!storage.getItem('indiecorp.save')!.includes('lastDecisionOutcome'), '不进存档');
  const saved = readSave(storage);
  assert.ok(saved?.ok);
  const resumed = new GameController(saved.game, { scheduler: new FakeScheduler() });
  t.after(() => resumed.dispose());
  assert.equal(resumed.getSnapshot().lastDecisionOutcome, null, '读档后没有回执');

  scheduler.advance(3000);
  assert.equal(controller.getSnapshot().state.day, 2);
  assert.equal(controller.getSnapshot().lastDecisionOutcome, outcome, '切到下一天仍留着，显示多久由界面定');
  controller.dismissDecisionOutcome();
  assert.equal(controller.getSnapshot().lastDecisionOutcome, null, '界面关掉');

  const again = newGame({}, 7, 'v3', ['mira', 'blaze']);
  t.after(() => again.controller.dispose());
  again.controller.act({ type: 'decide', option: 'B' });
  while (!again.controller.getSnapshot().decision) again.scheduler.advance(100);
  assert.equal(again.controller.getSnapshot().decision?.day, 4);
  assert.equal(again.controller.getSnapshot().lastDecisionOutcome, null, '下一张决策卡出现就清掉');
});

test('危机决策：降薪全员心情 -15；协商裁员要等选完对象才出回执，被裁的人记在 laidOff、不在心情列表里', (t) => {
  const crunch = earlyCrunch();
  const open = (state = crunch) => {
    const controller = new GameController({ state, idea: IDEA, startedAt: '2026-12-14T13:00:00.000Z', sessionId: 'session-1', texts: [] }, { scheduler: new FakeScheduler() });
    t.after(() => controller.dispose());
    return controller;
  };

  const wageCut = open();
  assert.deepEqual(wageCut.getSnapshot().decision?.source, { kind: 'crisis', crisis: 'cashCrunch' });
  const team = wageCut.getSnapshot().state.staff.map((employee) => employee.profile.id);
  wageCut.act({ type: 'decideCrisis', option: 'B' });
  const cut = wageCut.getSnapshot().lastDecisionOutcome!;
  assert.deepEqual([cut.day, cut.optionId, cut.decision.source.kind, cut.cashDelta, cut.mrrDelta, cut.laidOff, cut.generatingAsset], [2, 'B', 'crisis', 0, 0, null, true]);
  assert.deepEqual(
    cut.moodDeltas.map((item) => item.staffId),
    team,
    '按入职顺序列出全员',
  );
  assert.ok(cut.moodDeltas.every((item) => item.delta <= -15 + MOOD.chosenSpeaker), '全员 -15，倡议者另有加减');
  assert.ok(cut.moraleDelta < 0);

  const layoff = open();
  layoff.act({ type: 'decideCrisis', option: 'C' });
  assert.equal(layoff.getSnapshot().decision?.awaitingLayoffTarget, true);
  assert.equal(layoff.getSnapshot().lastDecisionOutcome, null, '还没选裁员对象');
  const target = team[0]!;
  layoff.act({ type: 'layoff', staffId: target });
  const fired = layoff.getSnapshot().lastDecisionOutcome!;
  assert.deepEqual([fired.optionId, fired.laidOff, fired.decision.awaitingLayoffTarget], ['C', target, true]);
  assert.ok(!fired.moodDeltas.some((item) => item.staffId === target));
  assert.equal(fired.generatingAsset, true, '还有在线员工执行资产');
});
