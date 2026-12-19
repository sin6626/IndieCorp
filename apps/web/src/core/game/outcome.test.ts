import assert from 'node:assert/strict';
import test from 'node:test';
import { MOOD, derived, replay } from '@indiecorp/engine';
import { GameController } from './controller.ts';
import { memoryStorage, readSave, writeSave } from './save.ts';
import { FakeScheduler, IDEA, earlyCrunch, newGame } from './testing.ts';

const close = (actual: number, expected: number, message?: string) => assert.ok(Math.abs(actual - expected) < 1e-9, `${message ?? ''} ${actual} ≠ ${expected}`);

test('固定决策：拍板后立刻给出前后真实差值和新挂上的持续效果；不进存档、不写日志，界面关掉时清空，下一次拍板换成新的', (t) => {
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
  assert.deepEqual(controller.getSnapshot().lastDecisionOutcome, { ...outcome, betweenDays: 1, betweenDaysDeltas: controller.getSnapshot().lastDecisionOutcome!.betweenDaysDeltas }, '切到下一天仍留着、只多了这次日终，显示多久由界面定');
  controller.dismissDecisionOutcome();
  assert.equal(controller.getSnapshot().lastDecisionOutcome, null, '界面关掉');

  const again = newGame({}, 7, 'v3', ['mira', 'blaze']);
  t.after(() => again.controller.dispose());
  again.controller.act({ type: 'decide', option: 'B' });
  while (!again.controller.getSnapshot().decision) again.scheduler.advance(100);
  assert.equal(again.controller.getSnapshot().decision?.day, 4);
  assert.deepEqual([again.controller.getSnapshot().lastDecisionOutcome?.day, again.controller.getSnapshot().lastDecisionOutcome?.betweenDays], [1, 3], '下一张决策卡出现时还留着，带着 D1~D3 三次日终');
  again.controller.act({ type: 'decide', option: 'A' });
  assert.equal(again.controller.getSnapshot().lastDecisionOutcome?.day, 4, '下一张决策卡拍板后换成新的回执');
});

test('拍板之后每次日终都把回执量到最新快照：即时变化加之后几天的变化等于拍板前到最近一次日终的总变化', (t) => {
  // Merry Shipmas 选手反馈：D4 选了 B（口碑 ▲），到 D7 口碑还是 55、指标条写 −2。
  const { controller, scheduler } = newGame({}, 2, 'v4', ['mira', 'blaze']);
  t.after(() => controller.dispose());
  controller.act({ type: 'decide', option: 'A' });
  while (controller.getSnapshot().decision?.day !== 4) scheduler.advance(100);
  const before = controller.getSnapshot().state;
  assert.deepEqual(controller.getSnapshot().decision?.source, { kind: 'fixed', event: 'launch' });

  controller.act({ type: 'decide', option: 'B' });
  const decided = controller.getSnapshot().lastDecisionOutcome!;
  assert.ok(decided.npsDelta > 0, 'B 的口碑 +5 乘倡议系数');
  assert.equal(decided.betweenDays, 0);
  assert.deepEqual(decided.betweenDaysDeltas, { cash: 0, mrr: 0, nps: 0, morale: 0 });
  assert.deepEqual(decided.afterChoice, { cash: before.cash + decided.cashDelta, mrr: before.mrr + decided.mrrDelta, nps: before.nps + decided.npsDelta, morale: derived(before).morale + decided.moraleDelta });

  const seen: number[] = [];
  while (controller.getSnapshot().decision?.day !== 7) {
    scheduler.advance(100);
    const days = controller.getSnapshot().lastDecisionOutcome!.betweenDays;
    if (seen.at(-1) !== days) seen.push(days);
  }
  assert.deepEqual(seen, [0, 1, 2, 3], 'D4、D5、D6 每次日终加 1，D7 出卡时停在 3');

  const after = controller.getSnapshot();
  const outcome = after.lastDecisionOutcome!;
  const [d5, d6] = after.state.history.slice(-2);
  assert.equal(d6!.day, 6);
  assert.equal(outcome.day, 4);
  const choice = { cash: outcome.cashDelta, mrr: outcome.mrrDelta, nps: outcome.npsDelta, morale: outcome.moraleDelta };
  const total = { cash: d6!.cash - before.cash, mrr: d6!.mrr - before.mrr, nps: d6!.nps - before.nps, morale: d6!.morale - derived(before).morale };
  for (const key of ['cash', 'mrr', 'nps', 'morale'] as const) close(choice[key] + outcome.betweenDaysDeltas[key], total[key], key);
  assert.ok(outcome.betweenDaysDeltas.nps < -outcome.npsDelta, '口碑每天向团队质量决定的目标回落 25%，三天吃掉了选择带来的全部涨幅');
  assert.deepEqual([Math.round(before.nps), Math.round(after.state.nps), Math.round(d6!.nps - d5!.nps)], [55, 55, -2], '选手看到的：D4 和 D7 都是 55，指标条 −2');

  assert.deepEqual(after.state, replay(after.state.seed, after.state.log, after.state.rules), '回执不碰引擎状态和日志');
  const storage = memoryStorage();
  writeSave(storage, { ...after, texts: [] });
  assert.ok(!/betweenDays|afterChoice/.test(storage.getItem('indiecorp.save')!), '不进存档');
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
