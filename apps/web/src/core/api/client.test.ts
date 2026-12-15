import assert from 'node:assert/strict';
import test from 'node:test';
import { Api, ApiError, SiteInspectFailure, logCall } from './client.ts';
import type { ApiCall } from './client.ts';
import { wireIdea } from './types.ts';
import type { SiteInspectResult } from './types.ts';

const TOKEN = '1797181948.5f3c9a0e1b7d4c2a8e6f';

test('开发日志按约定格式打印，URL、参数、请求头和响应里都没有 token 的值', () => {
  const lines: string[] = [];
  const call: ApiCall = {
    method: 'POST',
    url: `/api/sessions/s1/events?token=${TOKEN}&x=1`,
    params: { sessionId: 's1', token: TOKEN, idea: { name: 'RelayPost' } },
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    status: 200,
    response: { sessionId: 's1', token: TOKEN, nested: [{ token: TOKEN }] },
  };
  logCall(call, (text) => lines.push(text));
  const output = lines.join('\n');
  assert.ok(!output.includes(TOKEN));
  const printed = JSON.parse(output);
  assert.deepEqual(Object.keys(printed), ['statusCode', 'method', 'url', 'params', 'headers', 'response']);
  assert.equal(printed.statusCode, 200);
  assert.equal(printed.url, '/api/sessions/s1/events?token=[redacted]&x=1');
  assert.equal(printed.params.idea.name, 'RelayPost');
});

test('客户端每次调用都交给日志钩子，错误码映射成状态键', async () => {
  const calls: ApiCall[] = [];
  const responses = [Response.json({ requestId: 'req-1' }, { status: 202 }), Response.json({ error: 'session_quota' }, { status: 429 }), new Response('bad gateway', { status: 502 })];
  const api = new Api({ base: 'https://agents.example', fetch: async () => responses.shift()!, log: (call) => calls.push(call) });
  const body = { kind: 'interview', agentId: 'mira', question: '?', lang: 'zh', idea: { name: '', oneLiner: '0123456789', targetUsers: '' }, sessionId: 's', token: TOKEN } as const;

  assert.equal(await api.submit(body), 'req-1');
  await assert.rejects(api.submit(body), (error: unknown) => error instanceof ApiError && error.statusKey === 'error.sessionQuota');
  await assert.rejects(api.submit(body), (error: unknown) => error instanceof ApiError && error.statusKey === 'service.unavailable');
  assert.deepEqual(
    calls.map((call) => [call.status, call.url]),
    [
      [202, 'https://agents.example/api/requests'],
      [429, 'https://agents.example/api/requests'],
      [502, 'https://agents.example/api/requests'],
    ],
  );

  const offline = new Api({ base: '', fetch: async () => Promise.reject(new TypeError('fetch failed')) });
  await assert.rejects(offline.issueSession(), (error: unknown) => error instanceof ApiError && error.statusKey === 'service.unavailable');
  assert.equal(api.eventsUrl('s 1', 'a+b'), 'https://agents.example/api/sessions/s%201/events?token=a%2Bb');
});

test('人才市场：GET /api/market 经同一个日志钩子，结构不合契约时按服务不可用处理', async () => {
  const calls: ApiCall[] = [];
  const agents = [{ id: 'blaze', address: 'agent1q26uuhpagehpw52nvu5wjalhlapewu9tfpmrrh3qeumly8nd90ppkcna55p', official: true, hireable: true, hireCount: 12 }];
  const responses = [Response.json({ agents }), Response.json({ agents: [{ id: 'blaze' }] })];
  const requests: [string, RequestInit | undefined][] = [];
  const api = new Api({
    base: '',
    fetch: async (input, init) => {
      requests.push([String(input), init]);
      return responses.shift()!;
    },
    log: (call) => calls.push(call),
  });

  assert.deepEqual(await api.market(), { agents });
  assert.deepEqual(requests[0], ['/api/market', { method: 'GET', headers: {}, body: undefined }]);
  assert.deepEqual(calls[0], { method: 'GET', url: '/api/market', params: null, headers: {}, status: 200, response: { agents } });
  await assert.rejects(api.market(), (error: unknown) => error instanceof ApiError && error.statusKey === 'service.unavailable');
});

const SITE: SiteInspectResult = {
  url: 'https://linear.app/',
  domain: 'linear.app',
  statusCode: 200,
  ttfbMs: 412,
  title: 'Linear | Plan and build products',
  h1: 'Linear is a better way to build products',
  metaDescription: 'Linear is a purpose-built tool for product teams.',
  ctaTexts: ['Get started'],
  pricingHints: ['Free for small teams'],
  hasOgImage: true,
  suggestedName: 'Linear',
  suggestedOneLiner: 'Linear is a purpose-built tool for product teams.',
  suggestedTargetUsers: 'product teams',
  siteBrief: 'Site: linear.app | Title: Linear | H1: Linear is a better way to build products',
  simulated: false,
};

test('官网体检：POST /api/inspect-url 带原始地址，成功返回契约字段，并交给开发日志', async () => {
  const calls: ApiCall[] = [];
  const sent: { url: string; init?: RequestInit }[] = [];
  const api = new Api({
    base: 'https://agents.example',
    fetch: async (url, init) => {
      sent.push({ url: String(url), init });
      return Response.json(SITE);
    },
    log: (call) => calls.push(call),
  });
  assert.deepEqual(await api.inspectUrl('linear.app'), SITE);
  assert.equal(sent[0]!.url, 'https://agents.example/api/inspect-url');
  assert.deepEqual([sent[0]!.init?.method, JSON.parse(String(sent[0]!.init?.body))], ['POST', { url: 'linear.app' }]);
  assert.ok(sent[0]!.init?.signal instanceof AbortSignal, '带超时信号');
  assert.deepEqual(
    calls.map((call) => [call.method, call.url, call.status]),
    [['POST', 'https://agents.example/api/inspect-url', 200]],
  );
});

test('官网体检失败：4 种服务端错误码原样给出（bad_request 按 invalid_url），连不上、超时、5xx 为 offline，响应结构不对为 fetch_failed', async () => {
  const failure = async (respond: () => Promise<Response>, timeoutMs?: number) => {
    const api = new Api({ base: '', fetch: respond });
    try {
      await api.inspectUrl('x.io', { timeoutMs });
    } catch (error) {
      assert.ok(error instanceof SiteInspectFailure);
      return [error.code, error.statusKey];
    }
    throw new Error('应该失败');
  };
  const json = (body: unknown, status: number) => async () => Response.json(body, { status });
  assert.deepEqual(await failure(json({ error: 'invalid_url' }, 400)), ['invalid_url', 'inspect.invalidUrl']);
  assert.deepEqual(await failure(json({ error: 'bad_request' }, 400)), ['invalid_url', 'inspect.invalidUrl']);
  assert.deepEqual(await failure(json({ error: 'fetch_failed' }, 422)), ['fetch_failed', 'inspect.fetchFailed']);
  assert.deepEqual(await failure(json({ error: 'not_html' }, 422)), ['not_html', 'inspect.notHtml']);
  assert.deepEqual(await failure(json({ error: 'ip_inspect_rate' }, 429)), ['ip_inspect_rate', 'inspect.tooManyInspects']);
  assert.deepEqual(await failure(async () => new Response('bad gateway', { status: 502 })), ['offline', 'inspect.offline']);
  assert.deepEqual(
    await failure(async () => {
      throw new TypeError('fetch failed');
    }),
    ['offline', 'inspect.offline'],
  );
  assert.deepEqual(await failure(json({ ...SITE, ctaTexts: 'Get started' }, 200)), ['fetch_failed', 'inspect.fetchFailed'], '结构不对');
  const hanging = (_url: unknown, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
  assert.deepEqual(await failure(hanging as () => Promise<Response>, 20), ['offline', 'inspect.offline'], '超时');
});

test('发给编排服务的点子：只带服务端认的字段，siteUrl 不发，siteBrief 为空时不带、超长时截到 450 字', () => {
  const idea = { name: 'Relay', oneLiner: 'Post one update everywhere.', targetUsers: '' };
  assert.deepEqual(wireIdea(idea), idea);
  assert.deepEqual(wireIdea({ ...idea, siteUrl: 'https://relay.app', siteBrief: '  ' }), idea);
  const long = wireIdea({ ...idea, siteUrl: 'https://relay.app', siteBrief: `Site: relay.app ${'x'.repeat(600)}` });
  assert.deepEqual(Object.keys(long), ['name', 'oneLiner', 'targetUsers', 'siteBrief']);
  assert.equal(long.siteBrief!.length, 450);
});

