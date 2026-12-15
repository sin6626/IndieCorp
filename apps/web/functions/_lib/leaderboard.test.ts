import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { applyAction, createGame, currentDecision, replay } from '@indiecorp/engine';
import type { GameState } from '@indiecorp/engine';
import { entry, submit, top } from './leaderboard.ts';
import { Store } from './store.ts';
import { ENDING_NAMES, NOW, SECRET, endingFixture, post, submissionFor, testEnv, tokenFor } from './testing.ts';
import type { EndingFixture } from './testing.ts';
import { verifySessionToken } from './token.ts';

const read = async (response: Response) => ({ status: response.status, body: (await response.json()) as Record<string, unknown> });

test('跨端验签：编排服务（Python sign_token）签出的向量能通过，改 1 个字符、换种子、过期、格式不对都被拒', async () => {
  const vector = JSON.parse(readFileSync(new URL('../../../../contracts/fixtures/leaderboard/token.vector.json', import.meta.url), 'utf8')) as {
    secret: string;
    sessionId: string;
    seed: number;
    expiresAt: number;
    token: string;
  };
  const before = vector.expiresAt - 1;
  const check = (token: string, seed = vector.seed, now = before, secret = vector.secret) => verifySessionToken(secret, vector.sessionId, seed, token, now);
  assert.equal(await check(vector.token), 'ok');
  const last = vector.token.at(-1) === '0' ? '1' : '0';
  assert.equal(await check(vector.token.slice(0, -1) + last), 'session_token', '改 1 个字符');
  assert.equal(await check(vector.token, vector.seed + 1), 'session_token', '种子不是这个会话签发的');
  assert.equal(await check(vector.token, vector.seed, before, `${vector.secret}x`), 'session_token', '密钥不同');
  assert.equal(await check(`${vector.expiresAt + 3600}.${vector.token.split('.')[1]}`), 'session_token', '改过期时间');
  assert.equal(await check(vector.token, vector.seed, vector.expiresAt), 'session_expired');
  for (const garbage of ['', 'garbage', `${vector.token}.x`, `abc.${vector.token.split('.')[1]}`]) assert.equal(await check(garbage), 'session_token', garbage);
});

test('7 种结局的 v3 对局都能提交：服务端重放得到相同的终局指标，返回记录 id 与名次，公开内容可以读回', async () => {
  const env = testEnv();
  for (const name of ENDING_NAMES) {
    const fixture = endingFixture(name);
    const state = replay(fixture.seed, fixture.log, 'v3');
    assert.deepEqual([fixture.rules, state.ending?.code, state.ending?.day, state.mrr, state.cash], ['v3', name, fixture.endingDay, fixture.final.mrr, fixture.final.cash], `${name} 夹具按 v3 重放`);
  }
  for (const [index, name] of ENDING_NAMES.entries()) {
    const response = await read(await submit(post(await submissionFor(endingFixture(name)), `198.51.100.${index}`), env, NOW + index));
    assert.equal(response.status, 201, name);
    assert.match(String(response.body.id), /^[A-Za-z0-9_-]{22}$/);
    assert.equal(response.body.duplicate, false);
  }
  const { body } = await read(await top(env));
  const entries = body.entries as Record<string, unknown>[];
  assert.equal(entries.length, 7);
  assert.deepEqual(
    entries.map((item) => item.rank),
    [1, 2, 3, 4, 5, 6, 7],
  );
  const f1 = endingFixture('F1');
  const row = entries.find((item) => item.ending === 'F1')!;
  assert.deepEqual(
    { ...row, id: 'x', rank: 0 },
    { id: 'x', rank: 0, signature: 'Sin', product: 'RelayPost', ending: 'F1', survivedDays: f1.endingDay, mrr: f1.final.mrr, cash: f1.final.cash, submittedAt: new Date(NOW + 4).toISOString() },
    '只有公开内容',
  );
  const single = await read(await entry(env, row.id as string));
  assert.deepEqual(single.body.entry, row);
  assert.equal((await entry(env, 'not-an-id')).status, 404);
  assert.equal((await entry(env, 'A'.repeat(22))).status, 404);
});

test('成绩校验失败：篡改操作日志、篡改终局数字、违反引擎不变量、对局没打完，都返回 422 score_mismatch', async () => {
  const env = testEnv();
  const fixture = endingFixture('A');
  const valid = await submissionFor(fixture);
  const decide = valid.log.findIndex((item) => item.type === 'decide');
  const chats = valid.log.findIndex((item) => item.type === 'endDay');
  const withEntries = (at: number, added: object[]) => {
    const log = [...valid.log.slice(0, at), ...added, ...valid.log.slice(at)];
    return log.map((item, seq) => ({ ...item, seq }));
  };
  const day = valid.log[chats]!.day;
  const cases: [string, unknown][] = [
    ['改了 1 个决策的选项', { ...valid, log: valid.log.map((item, index) => (index === decide && item.type === 'decide' ? { ...item, option: item.option === 'A' ? 'B' : 'A' } : item)) }],
    ['删掉 1 条日志', { ...valid, log: valid.log.filter((_, index) => index !== chats).map((item, seq) => ({ ...item, seq })) }],
    ['终局 MRR 多报 1 美元', { ...valid, result: { ...valid.result, mrr: valid.result.mrr + 1 } }],
    ['终局现金多报 0.01', { ...valid, result: { ...valid.result, cash: valid.result.cash + 0.01 } }],
    ['结局改成 S', { ...valid, result: { ...valid.result, ending: 'S' } }],
    ['存活天数改成 29', { ...valid, result: { ...valid.result, survivedDays: 29 } }],
    ['同一阶段第 4 次私聊', { ...valid, log: withEntries(chats, [0, 1, 2, 3].map(() => ({ type: 'chatAnswered', staffId: 'mira', seq: 0, day }))) }],
    ['官方员工失联', { ...valid, log: withEntries(chats, [{ type: 'agentOffline', staffId: 'mira', seq: 0, day }]) }],
    ['对局没打完', { ...valid, log: valid.log.slice(0, -1) }],
    ['把规则降成 v2（关掉危机、化学反应和摊牌）', { ...valid, rules: 'v2' }],
  ];
  for (const [index, [label, body]] of cases.entries()) {
    const response = await read(await submit(post(body, `192.0.2.${index}`), env, NOW));
    assert.deepEqual(response, { status: 422, body: { error: 'score_mismatch' } }, label);
  }
  assert.equal(await env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM submissions').get()?.n, 0);
});

test('会话令牌：没有令牌是 400，伪造、换种子、过期是 401；密钥没配置时整个提交接口 503', async () => {
  const env = testEnv();
  const fixture = endingFixture('B');
  const valid = await submissionFor(fixture);
  const { token: _token, ...noToken } = valid;
  const forged = `${valid.token.split('.')[0]}.${'0'.repeat(64)}`;
  const expired = await tokenFor(valid.sessionId, fixture.seed, Math.floor(NOW / 1000));
  const otherSeed = await tokenFor(valid.sessionId, fixture.seed + 1);
  assert.deepEqual(await read(await submit(post(noToken, '192.0.2.1'), env, NOW)), { status: 400, body: { error: 'bad_request' } });
  assert.deepEqual(await read(await submit(post({ ...valid, token: forged }, '192.0.2.2'), env, NOW)), { status: 401, body: { error: 'session_token' } });
  assert.deepEqual(await read(await submit(post({ ...valid, token: otherSeed }, '192.0.2.3'), env, NOW)), { status: 401, body: { error: 'session_token' } }, '令牌签的是另一个种子');
  assert.deepEqual(await read(await submit(post({ ...valid, token: expired }, '192.0.2.4'), env, NOW)), { status: 401, body: { error: 'session_expired' } });
  for (const secret of [undefined, 'short']) {
    assert.deepEqual(await read(await submit(post(valid), { DB: env.DB, INDICORP_SESSION_SECRET: secret }, NOW)), { status: 503, body: { error: 'leaderboard_unconfigured' } });
  }
});

test('去重：同一局重复提交返回同一个 id，只记 1 次；同一会话换一局提交 409', async () => {
  const env = testEnv();
  const fixture = endingFixture('C');
  const valid = await submissionFor(fixture);
  const first = await read(await submit(post(valid, '192.0.2.10'), env, NOW));
  // 换 IP、换署名、日志字段顺序不同：仍是同一局
  const reordered = { ...valid, signature: '另一个标签页', log: valid.log.map((item) => Object.fromEntries(Object.entries(item).reverse())) };
  const again = await read(await submit(post(reordered, '192.0.2.11'), env, NOW + 5));
  assert.equal(first.status, 201);
  assert.deepEqual(again, { status: 200, body: { id: first.body.id, rank: 1, duplicate: true } });
  assert.equal(await env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM submissions').get()?.n, 1);

  const other = endingFixture('S');
  const sameSession = { ...(await submissionFor(other, valid.sessionId)) };
  assert.deepEqual(await read(await submit(post(sameSession, '192.0.2.12'), env, NOW)), { status: 409, body: { error: 'session_submitted' } }, '每个会话最多提交 1 次');
});

test('每 IP 每小时 10 次：第 11 次 429，换 IP 不受影响，一小时后恢复；数据库只存 IP 的带密钥哈希', async () => {
  const env = testEnv();
  const ip = '203.0.113.77';
  for (let n = 1; n <= 10; n++) assert.equal((await submit(post('{not json', ip), env, NOW + n)).status, 400, `第 ${n} 次`);
  assert.deepEqual(await read(await submit(post('{not json', ip), env, NOW + 11)), { status: 429, body: { error: 'ip_submit_rate' } });
  assert.equal((await submit(post('{not json', '203.0.113.78'), env, NOW + 12)).status, 400);
  assert.equal((await submit(post('{not json', ip), env, NOW + 3600_000 + 2)).status, 400, '最早的几次过了一小时');
  const stored = JSON.stringify(env.DB.sqlite.prepare('SELECT * FROM submit_attempts').all());
  assert.ok(!stored.includes(ip) && /[0-9a-f]{64}/.test(stored), '只存哈希');
});

test('排序：存活天数 → 终局 MRR → 终局现金 → 提交时间，四级逐级比较；单条记录的名次与列表一致', async () => {
  const env = testEnv();
  const store = new Store(env.DB);
  const rows: [string, number, number, number, number][] = [
    // id, 存活天数, MRR, 现金, 提交时间
    ['late_same_everything_00', 30, 9000, 500, 3],
    ['early_same_everything_0', 30, 9000, 500, 2],
    ['more_cash_same_mrr_0000', 30, 9000, 800, 9],
    ['more_mrr_less_cash_0000', 30, 9500, 100, 9],
    ['fewer_days_huge_mrr_000', 29, 50000, 99999, 1],
    ['bankrupt_early_00000000', 12, 1000, -5, 0],
  ];
  for (const [id, days, mrr, cash, at] of rows) {
    await store.insert({ id, sessionId: id, gameHash: id, ipHash: 'h', signature: null, product: 'P', rules: 'v3', ending: 'C', survivedDays: days, mrr, cash, submittedMs: NOW + at });
  }
  const order = ['more_mrr_less_cash_0000', 'more_cash_same_mrr_0000', 'early_same_everything_0', 'late_same_everything_00', 'fewer_days_huge_mrr_000', 'bankrupt_early_00000000'];
  const listed = ((await read(await top(env))).body.entries as { id: string; rank: number }[]).map((item) => [item.id, item.rank]);
  assert.deepEqual(
    listed,
    order.map((id, index) => [id, index + 1]),
  );
  for (const [index, id] of order.entries()) assert.equal((await store.entry(id))?.rank, index + 1, id);
});

test('前 100 名：超过 100 条时只返回前 100', async () => {
  const env = testEnv();
  const store = new Store(env.DB);
  for (let n = 0; n < 105; n++) {
    const id = `entry_${String(n).padStart(16, '0')}`;
    await store.insert({ id, sessionId: id, gameHash: id, ipHash: 'h', signature: null, product: 'P', rules: 'v3', ending: 'B', survivedDays: 30, mrr: n, cash: 0, submittedMs: NOW });
  }
  const entries = (await read(await top(env))).body.entries as { mrr: number }[];
  assert.equal(entries.length, 100);
  assert.deepEqual([entries[0]!.mrr, entries[99]!.mrr], [104, 5]);
});

test('公开内容：署名 1~24、产品名 1~40 个字符，合并空白；拒收多余字段、尖括号、控制字符和超大请求体；响应带安全头', async () => {
  const env = testEnv();
  const fixture = endingFixture('A');
  let ip = 0;
  const attempt = async (change: (body: Record<string, unknown>) => Record<string, unknown>) => read(await submit(post(change(await submissionFor(fixture, `s${ip}`)), `10.0.0.${ip++}`), env, NOW));
  const rejected = { status: 400, body: { error: 'bad_request' } };
  assert.deepEqual(await attempt((body) => ({ ...body, extra: 1 })), rejected);
  assert.deepEqual(await attempt((body) => ({ ...body, product: 'x'.repeat(41) })), rejected);
  assert.deepEqual(await attempt((body) => ({ ...body, product: '   ' })), rejected);
  assert.deepEqual(await attempt((body) => ({ ...body, signature: '<script>alert(1)</script>' })), rejected);
  assert.deepEqual(await attempt((body) => ({ ...body, signature: 'Sin\u0007' })), rejected);
  assert.deepEqual(await attempt((body) => ({ ...body, signature: 'Sin‮evil' })), rejected, '双向覆盖字符');
  assert.deepEqual(await attempt((body) => ({ ...body, signature: '名'.repeat(25) })), rejected);
  assert.deepEqual(await attempt((body) => ({ ...body, log: [{ ...(body.log as object[])[0], attrs: { GRO: 99 } }, ...(body.log as object[]).slice(1)] })), rejected, '日志条目不收多余字段');

  const ok = await attempt((body) => ({ ...body, product: '  Relay \n  Post  ', signature: '   ' }));
  assert.equal(ok.status, 201);
  const saved = await read(await entry(env, ok.body.id as string));
  assert.deepEqual([(saved.body.entry as Record<string, unknown>).product, (saved.body.entry as Record<string, unknown>).signature], ['Relay Post', null], '空署名存为 null，界面显示「匿名创始人」');
  const emoji = await submit(post({ ...(await submissionFor(endingFixture('B'))), signature: '👩‍💻 Sin' }, '10.0.2.1'), env, NOW);
  assert.equal(emoji.status, 201, '零宽连接符组成的 emoji 可以用');

  const huge = await submit(post(JSON.stringify({ padding: 'x'.repeat(70 * 1024) }), '10.0.1.1'), env, NOW);
  assert.deepEqual(await read(huge), { status: 413, body: { error: 'payload_too_large' } });
  assert.deepEqual(
    [huge.headers.get('content-type'), huge.headers.get('cache-control'), huge.headers.get('x-content-type-options'), huge.headers.get('x-frame-options'), huge.headers.get('referrer-policy')],
    ['application/json; charset=utf-8', 'no-store', 'nosniff', 'DENY', 'no-referrer'],
  );
  assert.equal(SECRET.length >= 32, true);
});

test('契约样例：contracts/fixtures/leaderboard/submit.request.json 带 Python 签发的令牌，令牌过期前提交成功', async () => {
  const dir = new URL('../../../../contracts/fixtures/leaderboard/', import.meta.url);
  const vector = JSON.parse(readFileSync(new URL('token.vector.json', dir), 'utf8')) as { secret: string; expiresAt: number };
  const body = readFileSync(new URL('submit.request.json', dir), 'utf8');
  const env = { DB: testEnv().DB, INDICORP_SESSION_SECRET: vector.secret };
  const created = await read(await submit(post(body), env, (vector.expiresAt - 600) * 1000));
  assert.deepEqual([created.status, created.body.rank, created.body.duplicate], [201, 1, false]);
  assert.deepEqual(await read(await submit(post(body, '198.51.100.200'), env, vector.expiresAt * 1000)), { status: 401, body: { error: 'session_expired' } });
});

test('[B1] 没有 Content-Length 的流式请求体：累计超过 64 KB 就取消读取并返回 413，不把后面的分块读进内存', async () => {
  const env = testEnv();
  const chunk = new Uint8Array(64 * 1024).fill(0x20);
  let pulled = 0;
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        pulled += 1;
        controller.enqueue(chunk);
        if (pulled === 20) controller.close();
      },
      cancel() {
        cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  const request = new Request('http://127.0.0.1:8788/api/leaderboard', { method: 'POST', body, duplex: 'half', headers: { 'cf-connecting-ip': '10.9.9.9' } } as RequestInit);
  assert.equal(request.headers.get('content-length'), null);
  assert.deepEqual(await read(await submit(request, env, NOW)), { status: 413, body: { error: 'payload_too_large' } });
  assert.ok(pulled <= 3 && cancelled, `只读了 ${pulled} 块就取消（共 20 块）`);
  const bogus = new Request('http://127.0.0.1:8788/api/leaderboard', { method: 'POST', body: '{}', headers: { 'content-length': 'abc' } });
  assert.equal((await submit(bogus, env, NOW)).status, 413, 'Content-Length 不是数字');
  const invalidUtf8 = new Request('http://127.0.0.1:8788/api/leaderboard', { method: 'POST', body: new Uint8Array([0x7b, 0xff, 0x7d]), headers: { 'cf-connecting-ip': '10.9.9.10' } });
  assert.deepEqual(await read(await submit(invalidUtf8, env, NOW)), { status: 400, body: { error: 'bad_request' } }, '不是合法 UTF-8');
});

test('[B2] 榜单只收 v3 和 v4：v1、v2 的提交返回 422；结局只有 7 种，survived 不收', async () => {
  const env = testEnv();
  const v2 = JSON.parse(readFileSync(new URL('../../../../packages/engine/test/fixtures/endings/A.json', import.meta.url), 'utf8')) as EndingFixture;
  assert.equal(v2.rules, 'v2');
  for (const [index, rules] of (['v1', 'v2'] as const).entries()) {
    const body = { ...(await submissionFor({ ...v2, rules }, `downgrade-${rules}`)) };
    assert.deepEqual(await read(await submit(post(body, `10.8.0.${index}`), env, NOW)), { status: 422, body: { error: 'score_mismatch' } }, rules);
  }
  const survived = { ...(await submissionFor({ ...v2, rules: 'v1' }, 'survived')), result: { ending: 'survived', survivedDays: 30, mrr: 1, cash: 1 } };
  assert.deepEqual(await read(await submit(post(survived, '10.8.0.9'), env, NOW)), { status: 400, body: { error: 'bad_request' } });
  assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM submissions').get()?.n, 0);
});

/** 打完一局：决策选第一个可选项，摊牌提价留人，其余日子直接结束。 */
function playThrough(seed: number, rules: 'v3' | 'v4'): GameState {
  let state = createGame(seed, rules);
  for (const staffId of ['mira', 'blaze']) state = applyAction(state, { type: 'hire', staffId });
  while (state.phase !== 'over') {
    const decision = currentDecision(state);
    if (decision?.awaitingLayoffTarget) state = applyAction(state, { type: 'layoff', staffId: state.staff[0]!.profile.id });
    else if (decision) state = applyAction(state, { type: decision.source.kind === 'fixed' ? 'decide' : 'decideCrisis', option: decision.options.find((option) => !option.disabled)!.id });
    else if (state.phase === 'ultimatum') state = applyAction(state, { type: 'ultimatum', staffId: state.ultimatumQueue[0]!, choice: 'raise' });
    else state = applyAction(state, { type: 'endDay' });
  }
  return state;
}

test('v4 动态事件的对局也能上榜：服务端按 v4 重放得到相同的终局；同一份日志冒充 v3 提交返回 422', async () => {
  const env = testEnv();
  const state = playThrough(4242, 'v4');
  assert.ok(state.drawnEvents?.length, '抽过动态事件');
  const fixture = { ending: state.ending!.code, endingDay: state.ending!.day, rules: 'v4' as const, seed: state.seed, final: { cash: state.cash, mrr: state.mrr }, log: state.log };
  const accepted = await read(await submit(post(await submissionFor(fixture, 'v4-session'), '10.7.0.1'), env, NOW));
  assert.equal(accepted.status, 201, JSON.stringify(accepted.body));
  const replayed = replay(state.seed, state.log, 'v3');
  const mismatch = replayed.phase !== 'over' || replayed.mrr !== state.mrr || replayed.cash !== state.cash;
  assert.ok(mismatch, '同一份日志按 v3 重放的结果不同');
  const posing = await read(await submit(post(await submissionFor({ ...fixture, rules: 'v3' }, 'v4-as-v3'), '10.7.0.2'), env, NOW));
  assert.deepEqual(posing, { status: 422, body: { error: 'score_mismatch' } });
});

test('[B3] 被 429 拒绝的请求不计数：第 11~15 次都是 429，最初 10 次满 1 小时后立刻恢复', async () => {
  const env = testEnv();
  const ip = '10.7.7.7';
  for (let n = 1; n <= 10; n++) assert.equal((await submit(post('{', ip), env, NOW + n * 1000)).status, 400);
  for (let n = 11; n <= 15; n++) assert.equal((await submit(post('{', ip), env, NOW + 30 * 60_000 + n * 1000)).status, 429, `第 ${n} 次`);
  assert.equal((await submit(post('{', ip), env, NOW + 3600_000 + 999)).status, 429, '第 1 次差 1 毫秒满 1 小时');
  assert.equal((await submit(post('{', ip), env, NOW + 3600_000 + 1000)).status, 400, '第 1 次满 1 小时，名额空出 1 个（没有被第 11~15 次续期）');
  assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM submit_attempts').get()?.n, 10, '表里只有放行的请求：第 2~10 次和刚放行的这次');
});

test('[B3] 限流计数和过期清理都走索引，不扫全表', () => {
  const { DB } = testEnv();
  const plan = (sql: string) => (DB.sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map((row) => row.detail).join(' | ');
  assert.match(plan("SELECT COUNT(*) FROM submit_attempts WHERE ip_hash = 'x' AND at_ms > 0"), /USING (COVERING )?INDEX submit_attempts_ip/);
  assert.match(plan('DELETE FROM submit_attempts WHERE at_ms <= 0'), /USING (COVERING )?INDEX submit_attempts_at/);
});
