import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { replay } from '@indiecorp/engine';
import { entry, submit, top } from '../../../functions/_lib/leaderboard.ts';
import { NOW, endingFixture, testEnv, tokenFor } from '../../../functions/_lib/testing.ts';
import { logCall } from '../api/client.ts';
import type { ApiCall } from '../api/client.ts';
import { LANGS, translate } from '../../i18n/runtime.ts';
import type { MessageKey } from '../../i18n/runtime.ts';
import { LEADERBOARD_RULES as SERVER_RULES } from '../../../functions/_lib/submission.ts';
import { CURRENT_RULES } from '../game/controller.ts';
import { LEADERBOARD_RULES, LEADERBOARD_STATUS, Leaderboard, LeaderboardError, isLeaderboardEntry, leaderboardSubmission } from './leaderboard.ts';

/** 网页 core 直接对接 Pages Functions 的处理函数（同一个进程里，不起 wrangler）。 */
function setup() {
  const env = testEnv();
  const calls: ApiCall[] = [];
  const leaderboard = new Leaderboard({
    base: 'http://127.0.0.1:8788',
    log: (call) => calls.push(call),
    fetch: async (input, init) => {
      const request = new Request(String(input), { ...init, headers: { ...(init?.headers as Record<string, string>), 'cf-connecting-ip': '203.0.113.9' } });
      const path = new URL(request.url).pathname;
      if (path === '/api/leaderboard') return request.method === 'POST' ? submit(request, env, NOW) : top(env);
      return entry(env, decodeURIComponent(path.split('/').at(-1)!));
    },
  });
  return { leaderboard, calls };
}

async function finishedGame(name: 'A' | 'F2' = 'A') {
  const fixture = endingFixture(name);
  const state = replay(fixture.seed, fixture.log, fixture.rules);
  const credentials = { sessionId: `session-${name}`, token: await tokenFor(`session-${name}`, fixture.seed) };
  return { state, credentials };
}

test('结局页提交：终局指标取自引擎状态，服务端重放通过；空署名存为 null；可以读回前 100 名和单条记录', async () => {
  const { leaderboard } = setup();
  const { state, credentials } = await finishedGame();
  const body = leaderboardSubmission(state, credentials, '  RelayPost ', '   ');
  assert.deepEqual(body.result, { ending: state.ending!.code, survivedDays: state.ending!.day, mrr: state.mrr, cash: state.cash });
  assert.equal(body.signature, null);

  const submitted = await leaderboard.submit(body);
  assert.deepEqual([submitted.rank, submitted.duplicate], [1, false]);
  assert.deepEqual(await leaderboard.submit(body), { ...submitted, duplicate: true }, '重复点击只记 1 次');

  const [first] = await leaderboard.top();
  assert.deepEqual(
    { id: first!.id, product: first!.product, signature: first!.signature, ending: first!.ending },
    { id: submitted.id, product: 'RelayPost', signature: null, ending: state.ending!.code },
  );
  assert.deepEqual(await leaderboard.entry(submitted.id), first);
});

test('失败只带状态键：成绩校验失败、令牌无效、已提交、找不到记录、服务不可达', async () => {
  const { leaderboard } = setup();
  const { state, credentials } = await finishedGame();
  const body = leaderboardSubmission(state, credentials, 'RelayPost', 'Sin');
  const statusOf = async (promise: Promise<unknown>) => promise.then(() => null, (error: unknown) => (error instanceof LeaderboardError ? error.statusKey : String(error)));

  assert.equal(await statusOf(leaderboard.submit({ ...body, result: { ...body.result, mrr: body.result.mrr + 100 } })), 'error.scoreMismatch');
  assert.equal(await statusOf(leaderboard.submit({ ...body, token: body.token.replace(/.$/, (c) => (c === '0' ? '1' : '0')) })), 'error.sessionInvalid');
  await leaderboard.submit(body);
  const other = await finishedGame('F2');
  const sameSession = { sessionId: credentials.sessionId, token: await tokenFor(credentials.sessionId, other.state.seed) };
  assert.equal(await statusOf(leaderboard.submit(leaderboardSubmission(other.state, sameSession, 'RelayPost', 'Sin'))), 'error.alreadySubmitted', '同一会话再交另一局');
  assert.equal(await statusOf(leaderboard.entry('A'.repeat(22))), 'error.entryNotFound');
  const offline = new Leaderboard({ fetch: async () => Promise.reject(new TypeError('fetch failed')) });
  assert.equal(await statusOf(offline.top()), 'service.unavailable');
  assert.throws(() => leaderboardSubmission({ ...state, ending: null }, credentials, 'P', ''), /还没结束/);
});

test('开发日志抹掉会话令牌', async () => {
  const { leaderboard, calls } = setup();
  const { state, credentials } = await finishedGame();
  await leaderboard.submit(leaderboardSubmission(state, credentials, 'RelayPost', 'Sin'));
  const printed: string[] = [];
  logCall(calls[0]!, (text) => printed.push(text));
  assert.ok(!printed[0]!.includes(credentials.token) && printed[0]!.includes('"token": "[redacted]"'));
});

test('每个状态键在 4 种语言里都有文案', () => {
  for (const lang of LANGS) {
    for (const key of new Set([...Object.values(LEADERBOARD_STATUS), 'service.unavailable'])) {
      const text = translate(lang, `content.status.${key}` as MessageKey);
      assert.ok(text && text !== `content.status.${key}`, `${lang} ${key}`);
    }
    assert.notEqual(translate(lang, 'content.leaderboard.anonymous'), 'content.leaderboard.anonymous');
  }
});

test('契约样例：top.response.json 的每一条都通过网页守卫', () => {
  const sample = JSON.parse(readFileSync(new URL('../../../../../contracts/fixtures/leaderboard/top.response.json', import.meta.url), 'utf8')) as { entries: unknown[] };
  assert.ok(sample.entries.length > 0 && sample.entries.every(isLeaderboardEntry));
  assert.equal(isLeaderboardEntry({ ...(sample.entries[0] as object), ending: 'Z' }), false);
});

test('榜单规则与新开对局的规则一致（v3）；旧规则的对局和 survived 结局都不能上榜', async () => {
  assert.deepEqual([LEADERBOARD_RULES, SERVER_RULES], [CURRENT_RULES, CURRENT_RULES]);
  const { state, credentials } = await finishedGame();
  assert.throws(() => leaderboardSubmission({ ...state, rules: 'v2' }, credentials, 'P', ''), /v2 规则的对局不能提交榜单/);
  const sample = JSON.parse(readFileSync(new URL('../../../../../contracts/fixtures/leaderboard/top.response.json', import.meta.url), 'utf8')) as { entries: object[] };
  assert.equal(isLeaderboardEntry({ ...sample.entries[0], ending: 'survived' }), false);
});
