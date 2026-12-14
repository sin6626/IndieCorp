import assert from 'node:assert/strict';
import test from 'node:test';
import { replay } from '@indiecorp/engine';
import type { HireSpec, StaffId } from '@indiecorp/engine';
import type { Lang } from '../../i18n/runtime.ts';
import { AgentFlows, entryId } from './agentFlows.ts';
import { GameController } from './controller.ts';
import { nextFixedDay, rosterSignature, upcomingDecision } from './prefetch.ts';
import { EXTERNAL, FakeScheduler, FakeServer, IDEA, flush, newGame } from './testing.ts';

type Team = readonly (StaffId | HireSpec)[];

function setup(t: test.TestContext, team: Team = ['mira', 'blaze']) {
  const server = new FakeServer();
  const session = server.session();
  const game = newGame({}, 7, 'v3', team);
  let lang: Lang = 'zh';
  const flows = new AgentFlows({ session, lang: () => lang, idea: IDEA });
  flows.attach(game.controller);
  t.after(() => {
    flows.dispose();
    game.controller.dispose();
    session.dispose();
  });
  const { controller, scheduler } = game;
  const stances = (day: number) => server.requests.filter((request) => request.kind === 'stance' && request.decision.day === day);
  const entry = (id: string) => controller.getSnapshot().texts.find((item) => item.id === id);
  /** 推进到下一张决策卡 */
  const untilDecision = () => {
    while (!controller.getSnapshot().decision) scheduler.advance(100);
  };
  /** D1 拍板 A，D4 的立场预取随即发出 */
  const closeD1 = async () => {
    await flush();
    controller.act({ type: 'decide', option: 'A' });
    await flush();
  };
  return { server, session, flows, controller, scheduler, stances, entry, untilDecision, closeD1, setLang: (next: Lang) => (lang = next) };
}

test('推算下一个固定决策日和那天的倡议者，与到那天时引擎排出的决策卡一致', () => {
  const { controller, scheduler } = newGame({}, 7, 'v3');
  controller.act({ type: 'decide', option: 'A' });
  assert.deepEqual([nextFixedDay(1), nextFixedDay(4), nextFixedDay(28)], [4, 7, null]);
  const predicted = upcomingDecision(controller.getSnapshot().state, 4)!;
  const before = JSON.stringify(controller.getSnapshot().state);
  upcomingDecision(controller.getSnapshot().state, 4);
  assert.equal(JSON.stringify(controller.getSnapshot().state), before, '推算不改原状态');
  while (!controller.getSnapshot().decision) scheduler.advance(100);
  const actual = controller.getSnapshot().decision!;
  assert.deepEqual(
    predicted.options.map((option) => [option.id, option.speaker]),
    actual.options.map((option) => [option.id, option.speaker]),
  );
  assert.equal(predicted.day, 4);
  assert.equal(rosterSignature(controller.getSnapshot().state), 'mira:on,blaze:on');
  controller.dispose();
});

test('预取命中：D1 拍板后在后台给 D4 的倡议者发立场，到了 D4 已到达的立场立刻显示，不再发请求；预取不写日志也不进存档', async (t) => {
  const { server, controller, stances, entry, untilDecision, closeD1 } = setup(t);
  await closeD1();
  const prefetched = stances(4);
  assert.equal(prefetched.length, 2, 'D4 的 2 名倡议者');
  assert.ok(prefetched.every((request) => request.lang === 'zh'));
  const log = controller.getSnapshot().state.log.length;
  for (const request of prefetched) server.reply(request.requestId, `预取的立场 ${request.agentId}`);
  assert.equal(controller.getSnapshot().state.log.length, log, '预取的回复不写操作日志');
  assert.equal(entry(entryId.stance(4, 'A')), undefined, '到 D4 之前不进存档');

  untilDecision();
  await flush();
  const decision = controller.getSnapshot().decision!;
  assert.equal(decision.day, 4);
  for (const option of decision.options.filter((item) => item.speaker !== null)) {
    const stance = entry(entryId.stance(4, option.id))!;
    assert.deepEqual([stance.status, stance.text, stance.agentId], ['arrived', `预取的立场 ${option.speaker}`, option.speaker]);
  }
  assert.equal(stances(4).length, 2, 'D4 没有再发立场请求');
  const { state } = controller.getSnapshot();
  assert.deepEqual(state, replay(state.seed, state.log, state.rules), '引擎状态与重放一致');
});

test('预取仍在途：到了 D4 接着用同一个请求，回复到达后直接落进决策卡', async (t) => {
  const { server, stances, entry, untilDecision, closeD1 } = setup(t);
  await closeD1();
  const prefetched = stances(4);
  untilDecision();
  await flush();
  assert.equal(stances(4).length, 2, '没有重复请求');
  const pendingOption = ['A', 'B', 'C'].find((option) => entry(entryId.stance(4, option as 'A'))?.requestId === prefetched[0]!.requestId)! as 'A';
  assert.equal(entry(entryId.stance(4, pendingOption))?.status, 'pending');
  server.reply(prefetched[0]!.requestId, '迟到但仍然有效的立场');
  assert.deepEqual([entry(entryId.stance(4, pendingOption))?.status, entry(entryId.stance(4, pendingOption))?.text], ['arrived', '迟到但仍然有效的立场']);
});

test('预取作废：期间解雇员工，到 D4 按新名单重新请求；被作废的预取晚到的回复不覆盖决策卡', async (t) => {
  const { server, controller, stances, entry, untilDecision, closeD1 } = setup(t);
  await closeD1();
  const prefetched = stances(4);
  controller.act({ type: 'fire', staffId: 'blaze' });
  untilDecision();
  await flush();
  const fresh = stances(4).filter((request) => !prefetched.includes(request));
  assert.deepEqual(
    fresh.map((request) => request.agentId),
    ['mira'],
    '只剩 Mira，重新请求',
  );
  const option = controller.getSnapshot().decision!.options.find((item) => item.speaker === 'mira')!.id;
  for (const request of prefetched) server.reply(request.requestId, '作废的预取');
  assert.equal(entry(entryId.stance(4, option))?.status, 'pending', '旧回复没有写进来');
  server.reply(fresh[0]!.requestId, '新名单下的立场');
  assert.equal(entry(entryId.stance(4, option))?.text, '新名单下的立场');
});

test('预取作废：期间外部员工失联（外部员工本来就不预取），或切换语言，到 D4 都重新请求', async (t) => {
  const offline = setup(t, ['mira', { staffId: EXTERNAL, role: 'growth' }]);
  await offline.closeD1();
  const prefetched = offline.stances(4);
  assert.ok(prefetched.length > 0 && prefetched.every((request) => request.agentId !== EXTERNAL), '不给外部员工预取');
  offline.controller.act({ type: 'agentOffline', staffId: EXTERNAL });
  offline.untilDecision();
  await flush();
  assert.ok(offline.stances(4).length > prefetched.length, '名单里有人失联，重新请求');

  const relang = setup(t);
  await relang.closeD1();
  const before = relang.stances(4);
  relang.setLang('en');
  relang.untilDecision();
  await flush();
  const fresh = relang.stances(4).filter((request) => !before.includes(request));
  assert.equal(fresh.length, 2);
  assert.ok(fresh.every((request) => request.lang === 'en'));
  for (const request of before) relang.server.reply(request.requestId, '中文预取');
  assert.ok(relang.controller.getSnapshot().texts.every((item) => item.text !== '中文预取'), '旧语言的回复不覆盖');
});

test('读档或重开：重新接上控制器时清空预取，晚到的旧回复不进新的一局', async (t) => {
  const { server, flows, controller, stances, closeD1 } = setup(t);
  await closeD1();
  const prefetched = stances(4);
  const saved = controller.getSnapshot();
  const scheduler = new FakeScheduler();
  const resumed = new GameController({ state: saved.state, idea: saved.idea, startedAt: saved.startedAt, sessionId: saved.sessionId, texts: [...saved.texts] }, { scheduler });
  t.after(() => resumed.dispose());
  flows.attach(resumed);
  for (const request of prefetched) server.reply(request.requestId, '上一次的预取');
  while (!resumed.getSnapshot().decision) scheduler.advance(100);
  await flush();
  assert.equal(stances(4).length, prefetched.length * 2, '读档后到 D4 重新请求');
  assert.ok(resumed.getSnapshot().texts.every((item) => item.text !== '上一次的预取'));
});

test('不预取：开局前、本地种子局、单局额度不够时都不发', async (t) => {
  const server = new FakeServer();
  const session = server.session();
  const flows = new AgentFlows({ session, lang: () => 'zh', idea: IDEA });
  t.after(() => {
    flows.dispose();
    session.dispose();
  });
  flows.interview('atlas', '你会怎么做？');
  await flush();
  assert.deepEqual(
    server.requests.map((request) => request.kind),
    ['interview'],
    '阵容页只有面试，不预取 D1',
  );

  const local = newGame({}, 7, 'v3');
  const offline = new GameController({ ...local.controller.getSnapshot(), sessionId: null, texts: [] }, { scheduler: new FakeScheduler() });
  local.controller.dispose();
  t.after(() => offline.dispose());
  flows.attach(offline);
  await flush();
  offline.act({ type: 'decide', option: 'A' });
  await flush();
  assert.ok(!server.requests.some((request) => request.kind === 'stance' && request.decision.day === 4), '本地种子局不预取');

  const busy = newGame({}, 7, 'v3');
  t.after(() => busy.controller.dispose());
  for (let n = 0; n < 95; n++) busy.controller.upsertText({ id: `chat:${n}`, kind: 'chat', agentId: 'mira', day: 1, status: 'arrived', request: { kind: 'interview', agentId: 'mira', question: 'q' } });
  flows.attach(busy.controller);
  await flush();
  busy.controller.act({ type: 'decide', option: 'A' });
  await flush();
  assert.ok(!server.requests.some((request) => request.kind === 'stance' && request.decision.day === 4), '已用 95 次加 2 次预取超过 120 - 25，不预取');
});
