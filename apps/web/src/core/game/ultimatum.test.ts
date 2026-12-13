import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, createGame, derived } from '@indiecorp/engine';
import type { GameState } from '@indiecorp/engine';
import { isRequestBody } from '../api/types.ts';
import { exportMarkdown } from '../export/markdown.ts';
import { vaultEntries } from '../vault/vault.ts';
import { AgentFlows, entryId } from './agentFlows.ts';
import { CURRENT_RULES, GameController } from './controller.ts';
import { EXTERNAL, FakeScheduler, FakeServer, IDEA, flush } from './testing.ts';

const NOW = new Date(2026, 11, 14, 9, 5);

function founded(team: readonly (string | { staffId: string; role: 'growth' })[]): GameState {
  let state = createGame(0, 'v3');
  for (const member of team) state = applyAction(state, { type: 'hire', ...(typeof member === 'string' ? { staffId: member } : member) });
  return state;
}

/** D1 拍板 A（两人都落选）后两人心情压到 20 以下，日终进入人事摊牌。 */
function ultimatumDay(team: readonly (string | { staffId: string; role: 'growth' })[], moods: [number, number]): GameState {
  const state = applyAction(founded(team), { type: 'decide', option: 'A' });
  state.staff[0]!.mood = moods[0];
  state.staff[1]!.mood = moods[1];
  return applyAction(state, { type: 'endDay' });
}

/**
 * 定价之前的现金告急：D1 反复解雇再雇外部员工，把现金花到跑道不超过 5 天，日终排定 D2 的现金告急。
 * 每次解雇心情最低的那个，留下的人心情不会被压到摊牌线。全部走引擎操作，日志合法，可以重放（决策卡、资产都要按日志重放）。
 */
function earlyCrunch(): GameState {
  let state = applyAction(founded(['mira', 'blaze']), { type: 'decide', option: 'A' });
  for (let n = 0; derived(state).runwayDays! > 5; n++) {
    const victim = state.staff.reduce((low, employee) => (employee.mood < low.mood ? employee : low)).profile.id;
    state = applyAction(applyAction(state, { type: 'fire', staffId: victim }), { type: 'hire', staffId: `agent1qchurn${n}`, role: 'growth' });
  }
  return applyAction(state, { type: 'endDay' });
}

function setup(t: test.TestContext, state: GameState) {
  const server = new FakeServer();
  const session = server.session();
  const controller = new GameController({ state, idea: IDEA, startedAt: '2026-12-14T13:00:00.000Z', sessionId: 'session-1', texts: [] }, { scheduler: new FakeScheduler() });
  const flows = new AgentFlows({ session, lang: () => 'zh', idea: IDEA });
  flows.attach(controller);
  t.after(() => {
    flows.dispose();
    controller.dispose();
    session.dispose();
  });
  const entry = (id: string) => controller.getSnapshot().texts.find((item) => item.id === id);
  return { server, controller, flows, entry };
}

test('新开的对局按 v3 规则', () => {
  assert.equal(CURRENT_RULES, 'v3');
});

test('人事摊牌：日历暂停；按心情从低到高逐个给摊牌员工发离职信；离职信失败不挡 CEO 选择，可以重试；调解按人计', async (t) => {
  const { server, controller, flows, entry } = setup(t, ultimatumDay(['atlas', 'blaze'], [5, 10]));
  const snapshot = controller.getSnapshot();
  assert.deepEqual([snapshot.state.phase, snapshot.clock.paused, snapshot.ultimatum?.staffId, snapshot.ultimatum?.waiting], ['ultimatum', true, 'atlas', ['blaze']]);
  await flush();

  const letters = () => server.requests.filter((request) => request.kind === 'resignation');
  // D1 拍板后的资产也在路上：先让它到，工位上只剩离职信这一件等待中的事。
  for (const request of server.requests.filter((item) => item.kind === 'asset')) server.reply(request.requestId, '{}');
  assert.equal(letters().length, 1, '只给当前轮到的人发');
  const { requestId, ...atlasLetter } = letters()[0]!;
  assert.ok(isRequestBody(atlasLetter), '离职信请求只有契约字段');
  assert.ok(atlasLetter.kind === 'resignation');
  assert.equal(atlasLetter.agentId, 'atlas');
  assert.deepEqual(atlasLetter.reasons.conflictWith, ['Blaze'], 'Atlas 与 Blaze 是冲突组合');
  assert.equal(atlasLetter.reasons.rejectedInARow, 1, 'D1 Atlas 倡议的 C 没被选中');
  assert.equal(atlasLetter.reasons.mood, Math.round(snapshot.state.staff[0]!.mood * 10) / 10);
  assert.deepEqual(atlasLetter.state, { day: 1, cash: Math.round(snapshot.state.cash), mrr: 0, nps: Math.round(snapshot.state.nps), morale: Math.round(snapshot.derived.morale) });

  const atlasId = entryId.resignation(1, 'atlas');
  server.fail(requestId);
  assert.deepEqual([entry(atlasId)?.status, entry(atlasId)?.statusKey], ['failed', 'agent.undelivered']);
  assert.equal(controller.getSnapshot().studio.seats[0]!.state, 'low', '离职信失败后不再显示思考中，心情 5 显示低落');

  controller.resolveUltimatum('mediate');
  assert.deepEqual([controller.getSnapshot().ultimatum?.staffId, controller.getSnapshot().ultimatum?.canMediate], ['blaze', true], '调解按人计：调解过 Atlas 不影响 Blaze');
  await flush();
  const blazeLetter = letters().at(-1)!;
  assert.deepEqual([blazeLetter.kind, blazeLetter.agentId], ['resignation', 'blaze'], '前一位处理完，自动给下一位发');
  assert.equal(controller.getSnapshot().studio.seats[1]!.state, 'thinking', '等离职信时工位显示思考中');

  assert.ok(flows.retry(atlasId));
  await flush();
  assert.deepEqual([server.requests.at(-1)!.kind, server.requests.at(-1)!.agentId, entry(atlasId)?.status], ['resignation', 'atlas', 'pending']);
  server.reply(blazeLetter.requestId, '老板，我不干了。');
  assert.equal(entry(entryId.resignation(1, 'blaze'))?.text, '老板，我不干了。');

  controller.resolveUltimatum('release');
  const after = controller.getSnapshot();
  assert.deepEqual([after.state.day, after.ultimatum, after.state.departed], [2, null, ['blaze']]);
  assert.equal(after.studio.seats[1]!.state, 'leaving');
  await flush();
  assert.equal(letters().length, 3, '摊牌结束后不再发离职信');
  assert.throws(() => controller.resolveUltimatum('raise'), /没有人事摊牌/);

  const content = exportMarkdown(after, 'zh', NOW).content;
  assert.ok(content.includes('- D1 · 离职 · Blaze'), '放手写进团队变动');
});

test('摊牌对象是外部员工：离职信截不到也不卡流程，CEO 照样能放手', async (t) => {
  const { server, controller, entry } = setup(t, ultimatumDay([{ staffId: EXTERNAL, role: 'growth' }, 'mira'], [5, 40]));
  assert.equal(controller.getSnapshot().ultimatum?.staffId, EXTERNAL);
  await flush();
  const letter = server.requests[0]!;
  assert.deepEqual([letter.kind, letter.agentId], ['resignation', EXTERNAL]);
  server.fail(letter.requestId, 'agent.unresponsive');
  assert.equal(entry(entryId.resignation(1, EXTERNAL))?.statusKey, 'agent.unresponsive');
  assert.equal(controller.getSnapshot().state.log.some((item) => item.type === 'agentOffline'), false, '摊牌中引擎不接受失联，不写日志也不报错');

  controller.resolveUltimatum('release');
  assert.deepEqual([controller.getSnapshot().state.day, controller.getSnapshot().state.staff.map((employee) => employee.profile.id)], [2, ['mira']]);
});

test('突发危机日：倡议者发立场，拍板后给执行人发危机资产；定价之前的现金告急不带单价；资产进知识库和导出', async (t) => {
  const { server, controller } = setup(t, earlyCrunch());
  const decision = controller.getSnapshot().decision!;
  assert.deepEqual([decision.day, decision.source, controller.getSnapshot().state.price], [2, { kind: 'crisis', crisis: 'cashCrunch' }, null]);
  assert.equal(controller.getSnapshot().studio.alarm?.reason, 'crisis');
  await flush();
  const stances = server.requests.filter((request) => request.kind === 'stance');
  assert.equal(stances.length, decision.options.filter((option) => option.speaker !== null).length);
  assert.ok(stances.every((request) => request.kind === 'stance' && request.decision.title === '现金告急'));

  controller.act({ type: 'decideCrisis', option: 'A' });
  await flush();
  const asset = server.requests.at(-1)!;
  assert.ok(asset.kind === 'asset');
  assert.deepEqual([asset.assetType, asset.choice, asset.decision?.title, 'newUserPrice' in asset], ['pricing', 'A', '现金告急', false]);
  const pricing = { tiers: [{ name: 'Annual', monthlyPrice: 24, perks: ['年付 8 折', '优先支持', '路线图投票'] }], recommendedTier: 'Annual', rationale: '先回款' };
  server.reply(asset.requestId, JSON.stringify(pricing), pricing);

  const snapshot = controller.getSnapshot();
  assert.equal(vaultEntries(snapshot.texts, 'pricing').find((item) => item.id === entryId.asset(2))?.status, 'arrived');
  const content = exportMarkdown(snapshot, 'zh', NOW).content;
  assert.ok(content.includes('### D2 · 现金告急'));
  assert.ok(content.includes('### 定价方案 · D2') && content.includes('**主推档**：Annual'));
});

test('协商裁员：先选选项、再选裁员对象，资产在选完对象后发出；裁员写进团队变动', async (t) => {
  const { server, controller } = setup(t, earlyCrunch());
  await flush();
  const before = server.requests.length;
  controller.act({ type: 'decideCrisis', option: 'C' });
  await flush();
  assert.equal(controller.getSnapshot().decision?.awaitingLayoffTarget, true);
  assert.equal(server.requests.length, before, '还没选裁员对象，不发资产');
  const target = controller.getSnapshot().state.staff[0]!.profile.id;
  controller.act({ type: 'layoff', staffId: target });
  await flush();
  assert.equal(server.requests.at(-1)!.kind, 'asset');
  const snapshot = controller.getSnapshot();
  assert.equal(snapshot.studio.seats.find((item) => item.staffId === target)?.state, 'leaving');
  assert.ok(exportMarkdown(snapshot, 'zh', NOW).content.includes(`- D2 · 解雇 · ${target}`));
});
