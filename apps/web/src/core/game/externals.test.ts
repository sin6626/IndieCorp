import assert from 'node:assert/strict';
import test from 'node:test';
import { replay } from '@indiecorp/engine';
import { isRequestBody } from '../api/types.ts';
import { exportMarkdown } from '../export/markdown.ts';
import { AgentFlows, ROAST_ID, entryId } from './agentFlows.ts';
import { readSave, memoryStorage } from './save.ts';
import { fireRule } from './staffing.ts';
import { EXTERNAL, FakeServer, IDEA, flush, newGame } from './testing.ts';

const SECRET = 'SECRET';

function setup(t: test.TestContext) {
  const server = new FakeServer();
  const session = server.session();
  const storage = memoryStorage();
  const game = newGame({ storage }, 7, 'v2', ['mira', { staffId: EXTERNAL, role: 'growth' }]);
  const flows = new AgentFlows({ session, lang: () => 'zh', idea: IDEA });
  flows.attach(game.controller);
  t.after(() => {
    flows.dispose();
    game.controller.dispose();
    session.dispose();
  });
  const external = () => game.controller.getSnapshot().state.staff.find((employee) => employee.profile.id === EXTERNAL);
  const logOf = (type: string) => game.controller.getSnapshot().state.log.filter((entry) => entry.type === type);
  const entry = (id: string) => game.controller.getSnapshot().texts.find((item) => item.id === id);
  /** 推进到下一个决策日或结局：日历不会卡住。 */
  const untilDecision = () => {
    while (!game.controller.getSnapshot().decision && game.controller.getSnapshot().state.phase !== 'over') game.scheduler.advance(100);
  };
  return { server, flows, storage, external, logOf, entry, untilDecision, ...game };
}

test('v2 外部员工：没回应记失联写日志，决策位可「重试一次」或「跳过」；下个决策日自动 offline_retry，恢复后次日在线', async (t) => {
  const { server, flows, controller, external, logOf, entry, untilDecision } = setup(t);
  await flush();
  const decision = controller.getSnapshot().decision!;
  const option = decision.options.find((item) => item.speaker === EXTERNAL)!;
  assert.ok(option, '外部员工继承增长岗位，D1 是倡议者');
  const slot = entryId.stance(1, option.id);
  const stanceOf = (agentId: string) => server.requests.filter((request) => request.kind === 'stance' && request.agentId === agentId).at(-1)!.requestId;
  server.reply(stanceOf('mira'), `${SECRET} 立场原文`);

  server.fail(stanceOf(EXTERNAL), 'agent.unresponsive');
  assert.equal(entry(slot)?.statusKey, 'agent.unresponsive');
  assert.deepEqual(logOf('agentOffline').map((item) => [item.day, 'staffId' in item && item.staffId]), [[1, EXTERNAL]]);
  assert.equal(external()?.offline, true);

  assert.ok(flows.retryOnce(slot));
  await flush();
  assert.equal(entry(slot)?.retried, true);
  server.fail(stanceOf(EXTERNAL), 'agent.unresponsive');
  assert.equal(flows.retryOnce(slot), false, '同一位置只能重试 1 次');
  assert.equal(logOf('agentOffline').length, 1, '已经失联不再重复写日志');
  assert.ok(flows.skip(slot));
  assert.equal(entry(slot)?.skipped, true);

  controller.act({ type: 'decide', option: 'A' });
  untilDecision();
  await flush();
  const day = controller.getSnapshot().state.day;
  assert.ok(day > 1, '失联期间日历照常推进');
  const retries = server.requests.filter((request) => request.kind === 'offline_retry');
  assert.deepEqual(
    retries.map((request) => request.agentId),
    [EXTERNAL],
  );
  assert.equal(entry(entryId.retry(day, EXTERNAL))?.status, 'pending');
  server.recover(retries[0]!.requestId);
  assert.equal(entry(entryId.retry(day, EXTERNAL))?.status, 'arrived');
  assert.deepEqual(logOf('agentOnline').map((item) => item.day), [day]);
  assert.equal(external()?.returnDay, day + 1);
  await flush();
  assert.equal(server.requests.filter((request) => request.kind === 'offline_retry').length, 1, '已排定恢复不再重发');

  assert.deepEqual(controller.getSnapshot().state, replay(7, controller.getSnapshot().state.log, 'v2'), '失联与恢复日志重放一致');
  const sources = exportMarkdown(controller.getSnapshot(), 'zh', new Date(2026, 11, 14, 9, 5)).content.split('## 推理来源统计')[1];
  assert.ok(sources?.includes('| local-sim | 1 | 0 |\n| — | 1 | 1 |'), 'offline_retry 不算推理调用');
});

test('v2 解雇与补招：最后 1 名失联外部员工补招加解雇；结局后发复盘，摘要不含立场原文和外部回复；复盘到达补写存档和导出', async (t) => {
  const { server, flows, controller, storage, external, logOf, entry, untilDecision } = setup(t);
  await flush();
  for (const request of server.requests) server.reply(request.requestId, `${SECRET} 立场原文`);
  controller.act({ type: 'decide', option: 'A' });

  assert.ok(flows.chat(EXTERNAL, '这周拉新怎么做？'));
  await flush();
  server.reply(server.requests.at(-1)!.requestId, `${SECRET} 外部员工的回复`);

  assert.deepEqual(fireRule(controller.getSnapshot().state, 'mira').reason, null);
  controller.act({ type: 'fire', staffId: 'mira' });
  assert.deepEqual(fireRule(controller.getSnapshot().state, EXTERNAL), { allowed: false, severance: 0, needsReplacement: false, reason: 'content.hints.lastEmployee' });

  assert.ok(flows.chat(EXTERNAL, '还在吗？'));
  await flush();
  server.fail(server.requests.at(-1)!.requestId, 'agent.unresponsive');
  assert.equal(external()?.offline, true);
  assert.deepEqual(fireRule(controller.getSnapshot().state, EXTERNAL), { allowed: true, severance: 0, needsReplacement: true, reason: 'content.hints.needsReplacement' });
  const cash = controller.getSnapshot().state.cash;
  controller.act({ type: 'fire', staffId: EXTERNAL, replacement: { staffId: 'juno' } });
  assert.equal(controller.getSnapshot().state.cash, cash, '失联外部员工免遣散费，补招不收签约费');
  assert.deepEqual(
    controller.getSnapshot().state.staff.map((employee) => employee.profile.id),
    ['juno'],
  );
  assert.equal(logOf('fire').length, 2);

  while (controller.getSnapshot().state.phase !== 'over') {
    if (controller.getSnapshot().decision) controller.act({ type: 'decide', option: 'B' });
    untilDecision();
  }
  await flush();
  const { state } = controller.getSnapshot();
  const short = `${EXTERNAL.slice(0, 10)}…${EXTERNAL.slice(-4)}`;
  assert.deepEqual(state, replay(7, state.log, 'v2'), '解雇加补招的日志重放一致');

  const roasts = server.requests.filter((request) => request.kind === 'roast');
  assert.equal(roasts.length, 1);
  const { requestId, ...body } = roasts[0]!;
  assert.ok(isRequestBody(body), '复盘请求只有契约字段');
  assert.ok(!JSON.stringify(body).includes(SECRET), '摘要里没有立场原文和外部员工的回复');
  assert.ok(body.kind === 'roast');
  assert.equal(body.summary.ending, state.ending?.code);
  assert.equal(body.summary.days.length, state.history.length);
  assert.deepEqual(
    body.summary.team.map((change) => [change.change, change.staff]),
    [
      ['hired', 'Mira'],
      ['hired', short],
      ['fired', 'Mira'],
      ['fired', short],
      ['hired', 'Juno'],
    ],
  );

  const exported = () => exportMarkdown({ ...controller.getSnapshot() }, 'zh', new Date(2026, 11, 14, 9, 5)).content;
  assert.ok(exported().includes('## 复盘官毒舌复盘\n\n_生成中，未收录_'));
  server.reply(requestId, '这家公司 30 天烧掉了……');
  assert.equal(entry(ROAST_ID)?.status, 'arrived');
  const saved = readSave(storage);
  assert.ok(saved?.ok && saved.game.texts.some((item) => item.id === ROAST_ID && item.text === '这家公司 30 天烧掉了……'), '复盘到达后补写存档');
  assert.ok(exported().includes('## 复盘官毒舌复盘\n\n这家公司 30 天烧掉了……'));
  await flush();
  assert.equal(server.requests.filter((request) => request.kind === 'roast').length, 1, '一局只发 1 次');
});
