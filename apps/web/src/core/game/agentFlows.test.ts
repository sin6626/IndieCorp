import assert from 'node:assert/strict';
import test from 'node:test';
import type { DecisionOptionView } from '@indiecorp/engine';
import { AgentFlows, executorOf } from './agentFlows.ts';
import { isIdea, isRequestBody } from '../api/types.ts';
import { memoryStorage, readSave, writeSave } from './save.ts';
import { EXTERNAL, FakeServer, IDEA, flush, newGame } from './testing.ts';

function setup(t: test.TestContext) {
  const server = new FakeServer();
  const session = server.session();
  const game = newGame();
  const flows = new AgentFlows({ session, lang: () => 'zh', idea: IDEA });
  t.after(() => {
    flows.dispose();
    game.controller.dispose();
    session.dispose();
  });
  return { server, flows, ...game };
}

const requestOf = (server: FakeServer, kind: string, agentId: string) => server.requests.find((request) => request.kind === kind && request.agentId === agentId)!.requestId;

test('决策日并行给倡议者发立场；立场失败不阻塞拍板，拍板后给执行人发资产', async (t) => {
  const { server, flows, controller } = setup(t);
  flows.attach(controller);
  await flush();
  const decision = controller.getSnapshot().decision!;
  assert.deepEqual(
    decision.options.map((option) => option.speaker),
    ['mira', 'blaze', null],
  );
  assert.deepEqual(
    server.requests.map((request) => [request.kind, request.agentId, request.kind === 'stance' && request.option]),
    [
      ['stance', 'mira', 'A'],
      ['stance', 'blaze', 'B'],
    ],
  );
  const stance = server.requests[0]!;
  assert.ok(stance.kind === 'stance');
  assert.deepEqual(stance.decision, { day: 1, title: '产品定位之争', options: [{ id: 'A', title: '死磕一个细分人群' }, { id: 'B', title: '面向大众广撒网' }, { id: 'C', title: '先建技术壁垒' }] });

  server.sources[0]!.emit('request.acked', { requestId: 'req-1', ackAt: '2026-12-14T13:00:00.020+00:00' }, '1');
  server.fail('req-2');
  const slots = () => Object.fromEntries(controller.getSnapshot().texts.map((entry) => [entry.id, [entry.status, entry.ackAt ?? null, entry.statusKey ?? null]]));
  assert.deepEqual(slots(), { 'stance:1:A': ['pending', '2026-12-14T13:00:00.020+00:00', null], 'stance:1:B': ['failed', null, 'agent.undelivered'] });
  assert.ok(controller.getSnapshot().texts.every((entry) => entry.requestedAt));

  // 立场 A 还在思考、B 已失败，CEO 照样拍板选 C（无人支持）：资产交给主导属性 ENG 最高的在线员工。
  controller.act({ type: 'decide', option: 'C' });
  await flush();
  // 拍板后先发资产，随后是下一个固定决策日（D4）的立场预取。
  const asset = server.requests.find((request) => request.kind === 'asset')!;
  assert.ok(asset.kind === 'asset');
  assert.deepEqual([asset.agentId, asset.assetType, asset.choice], ['mira', 'positioning', 'C']);
  assert.equal(controller.getSnapshot().texts.find((entry) => entry.id === 'asset:1')?.status, 'pending');

  server.reply('req-1', '我支持死磕细分人群');
  server.reply(asset.requestId, '{"positioning":"…"}');
  assert.deepEqual(slots()['stance:1:A'], ['arrived', '2026-12-14T13:00:00.020+00:00', null]);
  assert.equal(slots()['asset:1']![0], 'arrived');

  assert.ok(flows.retry('stance:1:B'));
  await flush();
  assert.deepEqual(slots()['stance:1:B'], ['pending', null, null]);
  assert.equal(server.requests.at(-1)!.kind, 'stance');
  assert.equal(server.requests.filter((request) => request.kind === 'asset').length, 1);
});

test('执行人：选中选项的倡议者；没有倡议者时取主导属性最高的在线员工，同分取入职更早的人', () => {
  const { controller } = newGame();
  const { state } = controller.getSnapshot();
  controller.dispose();
  const option = (lead: DecisionOptionView['lead'], speaker: string | null) => ({ id: 'A', lead, speaker }) as DecisionOptionView;
  assert.equal(executorOf(state, option('ENG', 'blaze')), 'blaze');
  const attrs = Object.fromEntries(state.staff.map((employee) => [employee.profile.id, employee.profile.attrs]));
  const top = (lead: 'ENG' | 'UX' | 'GRO' | 'RES') => (attrs.blaze![lead] > attrs.mira![lead] ? 'blaze' : 'mira');
  for (const lead of ['ENG', 'UX', 'GRO', 'RES'] as const) assert.equal(executorOf(state, option(lead, null)), top(lead), lead);
  const tie = { ...state, staff: state.staff.map((employee) => ({ ...employee, profile: { ...employee.profile, attrs: { ENG: 5, UX: 5, GRO: 5, RES: 5 } } })) };
  assert.equal(executorOf(tie, option('UX', null)), 'mira');
  const offline = { ...state, staff: state.staff.map((employee) => ({ ...employee, offline: employee.profile.id === 'blaze' })) };
  assert.equal(executorOf(offline, option('GRO', 'blaze')), 'mira');
});

test('私聊：答复到达才扣额度，失败不扣；在途也占额度；第 4 次被拒', async (t) => {
  const { server, flows, controller } = setup(t);
  flows.attach(controller);
  controller.act({ type: 'decide', option: 'A' });
  const chatsLeft = () => controller.getSnapshot().derived.chatsLeft;

  const first = flows.chat('mira', '现在最担心什么？');
  assert.equal(first, 'chat:1');
  assert.ok(flows.chat('blaze', '下周怎么拉新？'));
  assert.ok(flows.chat('mira', '定价怎么看？'));
  assert.equal(flows.chat('mira', '第 4 个问题'), null, '3 条在途时占满额度');
  assert.equal(flows.chat('juno', '不在职'), null);
  await flush();

  server.fail(requestOf(server, 'chat', 'blaze'));
  assert.equal(chatsLeft(), 3, '失败不扣额度');
  assert.ok(flows.chat('blaze', '换个问题：下周怎么拉新？'));
  await flush();
  for (const request of server.requests.filter((item) => item.kind === 'chat')) server.reply(request.requestId, '答复');
  assert.equal(chatsLeft(), 0);
  assert.equal(controller.getSnapshot().state.log.filter((entry) => entry.type === 'chatAnswered').length, 3);
  assert.equal(flows.chat('mira', '第 4 次私聊'), null);
  assert.equal(flows.retry('chat:2'), false, '额度用完时失败的私聊也不能重试');

  const mira = server.requests.filter((request) => request.kind === 'chat' && request.agentId === 'mira').at(-1)!;
  assert.ok(mira.kind === 'chat');
  assert.deepEqual(mira.history, []);
  assert.deepEqual(mira.recentDecisions, [{ day: 1, title: '产品定位之争', choice: '死磕一个细分人群' }]);
  assert.equal(mira.state.day, 1);

  flows.saveChatNote('chat:1');
  const note = controller.getSnapshot().texts.find((entry) => entry.id === 'note:chat:1');
  assert.deepEqual(note?.asset, { question: '现在最担心什么？', answer: '答复' });
});

test('面试：失败不扣次数可以重试；成功后不能再面试同一人', async (t) => {
  const { server, flows } = setup(t);
  assert.ok(flows.interview('atlas', '如果你加入，第一周你会做什么？'));
  assert.equal(flows.interview('atlas', '重复点击'), false, '面试中');
  await flush();
  server.fail('req-1');
  assert.equal(flows.getSnapshot().interviews[0]?.status, 'failed');
  assert.ok(flows.retry('interview:atlas'));
  await flush();
  server.reply('req-2', '先把测试覆盖补到 80%');
  assert.deepEqual(
    flows.getSnapshot().interviews.map((entry) => [entry.id, entry.status, entry.text]),
    [['interview:atlas', 'arrived', '先把测试覆盖补到 80%']],
  );
  assert.equal(flows.interview('atlas', '再问一次'), false);
  assert.equal(server.requests.length, 2);
});

test('点子带官网信息：发给编排服务的请求只带 siteBrief，siteUrl 留在网页；存档读回时两个可选字段都保留', async (t) => {
  const server = new FakeServer();
  const session = server.session();
  const idea = { ...IDEA, siteUrl: 'https://relay.app', siteBrief: 'Site: relay.app | H1: Post once, publish everywhere' };
  const storage = memoryStorage();
  const game = newGame({ storage }, 7, 'v4');
  const flows = new AgentFlows({ session, lang: () => 'zh', idea });
  flows.attach(game.controller);
  t.after(() => {
    flows.dispose();
    game.controller.dispose();
    session.dispose();
  });
  await flush();
  const stance = server.requests.find((request) => request.kind === 'stance')!;
  assert.deepEqual(stance.idea, { name: IDEA.name, oneLiner: IDEA.oneLiner, targetUsers: IDEA.targetUsers, siteBrief: idea.siteBrief });

  const snapshot = game.controller.getSnapshot();
  writeSave(storage, { state: snapshot.state, startedAt: snapshot.startedAt, sessionId: snapshot.sessionId, texts: [...snapshot.texts], idea });
  const restored = readSave(storage);
  assert.ok(restored?.ok);
  assert.deepEqual(restored.game.idea, idea);
  assert.equal(isIdea({ ...idea, siteBrief: 'x'.repeat(451) }), false, 'siteBrief 不超过 450 字');
});

test('每个请求都带当前在职名单（@cheenfan：只雇了 Mira 和 Blaze，发言却提到 Nova 和 Atlas）；开局前的面试名单为空；外部员工只写缩写地址', async (t) => {
  const { server, flows, controller } = setup(t);
  flows.interview('atlas', '你第一周做什么？');
  flows.attach(controller);
  await flush();
  controller.act({ type: 'decide', option: 'A' });
  await flush();
  const team = (kind: string) => server.requests.find((request) => request.kind === kind)!.team;
  assert.deepEqual(team('interview'), [], '还没开局，没有在职员工');
  const miraBlaze = [
    { name: 'Mira', role: 'designer' },
    { name: 'Blaze', role: 'growth' },
  ];
  assert.deepEqual(team('stance'), miraBlaze);
  assert.deepEqual(team('asset'), miraBlaze);
  for (const { requestId, ...body } of server.requests) assert.ok(isRequestBody(body), `${body.kind} 只有契约字段`);

  const external = newGame({}, 7, 'v2', ['mira', { staffId: EXTERNAL, role: 'growth' }]);
  const externalSession = server.session();
  const externalFlows = new AgentFlows({ session: externalSession, lang: () => 'zh', idea: IDEA });
  t.after(() => {
    externalFlows.dispose();
    external.controller.dispose();
    externalSession.dispose();
  });
  externalFlows.attach(external.controller);
  await flush();
  assert.deepEqual(server.requests.at(-1)!.team, [
    { name: 'Mira', role: 'designer' },
    { name: `${EXTERNAL.slice(0, 10)}…${EXTERNAL.slice(-4)}`, role: 'growth' },
  ]);
});
