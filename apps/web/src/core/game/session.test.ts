import assert from 'node:assert/strict';
import test from 'node:test';
import { Api } from '../api/client.ts';
import { AgentFlows } from './agentFlows.ts';
import { GameController } from './controller.ts';
import { memoryStorage } from './save.ts';
import { GameSession, SESSION_KEY } from './session.ts';
import { FakeScheduler, FakeServer, IDEA, SESSION, flush } from './testing.ts';

test('首次面试时签发会话，点击开局复用同一会话', async (t) => {
  const server = new FakeServer();
  const session = server.session();
  t.after(() => session.dispose());
  const flows = new AgentFlows({ session, lang: () => 'zh', idea: IDEA });

  assert.ok(flows.interview('atlas', '如果你加入，第一周你会做什么？'));
  await flush();
  assert.equal(server.sessionCalls, 1);
  assert.equal(server.sources.length, 1);
  assert.ok(server.sources[0]!.url.endsWith(`/api/sessions/${SESSION.sessionId}/events?token=${SESSION.token}`));
  assert.deepEqual(
    server.requests.map((request) => [request.kind, request.agentId, request.sessionId, request.token]),
    [['interview', 'atlas', SESSION.sessionId, SESSION.token]],
  );

  assert.deepEqual(await session.start(), { seed: SESSION.seed, sessionId: SESSION.sessionId });
  assert.equal(server.sessionCalls, 1);
});

test('签发失败：本地种子开局、不可上榜，所有 AI 位置显示发言未送达', async (t) => {
  const server = new FakeServer();
  server.sessionDown = true;
  const session = server.session();
  t.after(() => session.dispose());
  const flows = new AgentFlows({ session, lang: () => 'zh', idea: IDEA });

  flows.interview('atlas', '你觉得最大的风险是什么？');
  await flush();
  assert.deepEqual(
    flows.getSnapshot().interviews.map((entry) => [entry.status, entry.statusKey]),
    [['failed', 'agent.undelivered']],
  );

  const { seed, sessionId } = await session.start();
  assert.deepEqual({ seed, sessionId }, { seed: 42, sessionId: null });
  const controller = GameController.create({ seed, rules: 'v1', sessionId, idea: IDEA, team: ['mira', 'blaze'] }, { scheduler: new FakeScheduler() });
  t.after(() => controller.dispose());
  flows.attach(controller);
  controller.act({ type: 'decide', option: 'B' });
  assert.ok(flows.chat('mira', '现在最担心什么？'));
  await flush();

  const snapshot = controller.getSnapshot();
  assert.equal(snapshot.sessionId, null);
  assert.deepEqual(
    snapshot.texts.map((entry) => [entry.id, entry.status, entry.statusKey]),
    [
      ['stance:1:A', 'failed', 'agent.undelivered'],
      ['stance:1:B', 'failed', 'agent.undelivered'],
      ['asset:1', 'failed', 'agent.undelivered'],
      ['chat:1', 'failed', 'agent.undelivered'],
    ],
  );
  assert.equal(snapshot.derived.chatsLeft, 3);
  assert.equal(session.getSnapshot().statusKey, 'service.unavailable');
  assert.equal(server.sessionCalls, 1);
  assert.equal(server.requests.length, 0);
});

test('事件先于 202 到达也能对上；刷新后按同一会话 ID 取回凭据', async (t) => {
  const server = new FakeServer();
  const storage = memoryStorage();
  const deps = { api: new Api({ base: '', fetch: server.fetch }), openEvents: server.openEvents, storage };
  const session = new GameSession(deps);
  t.after(() => session.dispose());
  await session.ensure();

  const patches: unknown[] = [];
  session.send({ kind: 'interview', agentId: 'mira', question: '?', lang: 'zh', idea: IDEA }, (patch) => patches.push(patch));
  server.sources[0]!.emit('request.accepted', { requestId: 'req-1', kind: 'interview', agentId: 'mira', requestedAt: '2026-12-14T13:00:00.000+00:00' }, '1');
  server.sources[0]!.emit('request.acked', { requestId: 'req-1', ackAt: '2026-12-14T13:00:00.020+00:00' }, '2');
  await flush();
  server.reply('req-1', '第一周先访谈 10 个用户');
  server.reply('req-1', '重复补发的事件被丢弃');
  assert.deepEqual(patches, [
    { requestId: 'req-1' },
    { requestedAt: '2026-12-14T13:00:00.000+00:00' },
    { ackAt: '2026-12-14T13:00:00.020+00:00' },
    {
      status: 'arrived',
      text: '第一周先访谈 10 个用户',
      meta: { messageId: 'm', address: 'agent1qtest', inferenceSource: 'local-sim', latencyMs: 5, ackAt: null, requestedAt: '2026-12-14T13:00:00.000+00:00', lang: 'zh' },
      asset: null,
      structureIncomplete: false,
    },
  ]);

  assert.equal(JSON.parse(storage.getItem(SESSION_KEY)!).token, SESSION.token);
  const resumed = GameSession.resume(deps, SESSION.sessionId);
  t.after(() => resumed.dispose());
  assert.deepEqual(await resumed.start(), { seed: SESSION.seed, sessionId: SESSION.sessionId });
  assert.equal(server.sessionCalls, 1);
  const other = GameSession.resume(deps, 'another-session');
  t.after(() => other.dispose());
  assert.equal(await other.ensure(), null);
});
