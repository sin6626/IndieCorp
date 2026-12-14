import assert from 'node:assert/strict';
import test from 'node:test';
import { Api } from '../api/client.ts';
import { Market } from './market.ts';
import { flush } from './testing.ts';

const BLAZE = { id: 'blaze', address: 'agent1q26uuhpagehpw52nvu5wjalhlapewu9tfpmrrh3qeumly8nd90ppkcna55p', official: true, hireable: true, hireCount: 12 };
const EXTERNAL_ADDRESS = 'agent1qdl7rutl3dc62r55494qkp0353hxnx60fna30hs5qun0ah0ue8z9cwvtd7u';
const EXTERNAL = {
  id: EXTERNAL_ADDRESS,
  address: EXTERNAL_ADDRESS,
  official: false,
  hireable: true,
  status: 'available',
  lastReplyAt: '2026-12-14T08:00:00Z',
  name: 'Quill',
  role: 'growth',
  persona: 'A growth hacker who loves tiny experiments.',
  author: 'sin',
  authorLink: 'https://example.dev/about',
  verifiedAt: '2026-12-14T07:00:00Z',
  ackCapable: true,
  hireCount: 3,
};

test('人才市场地址表：只拉一次并缓存；不可达时为空且不抛错，再调 load() 重试', async () => {
  let calls = 0;
  let online = false;
  const market = new Market(
    new Api({
      base: '',
      fetch: async () => {
        calls += 1;
        if (!online) throw new TypeError('fetch failed');
        return Response.json({ agents: [BLAZE, EXTERNAL] });
      },
    }),
  );
  const seen: string[] = [];
  market.subscribe(() => seen.push(market.getSnapshot().status));

  assert.deepEqual(await market.load(), { status: 'unavailable', agents: {} });
  online = true;
  const [first, second] = await Promise.all([market.load(), market.load()]);
  assert.equal(first, second);
  assert.deepEqual(first.agents.blaze, { ...BLAZE, profileUrl: `https://agentverse.ai/agents/details/${BLAZE.address}/profile`, authorDomain: null });
  // 外部 Agent 的作者链接只显示域名（PRD 11.1）
  assert.equal(first.agents[EXTERNAL_ADDRESS]?.authorDomain, 'example.dev');
  await market.load();
  assert.equal(calls, 2);
  assert.deepEqual(seen, ['loading', 'unavailable', 'loading', 'ready']);
});

test('人才市场刷新：已加载后 refresh() 强制重拉，拿到新上架和下架的外部 Agent；并发复用同一请求；刷新中和失败时保留旧列表', async () => {
  let calls = 0;
  let agents: unknown[] = [BLAZE];
  let fail = false;
  let release = () => {};
  const market = new Market(
    new Api({
      base: '',
      fetch: async () => {
        calls += 1;
        if (fail) throw new TypeError('fetch failed');
        const body = { agents };
        await new Promise<void>((resolve) => (release = resolve));
        return Response.json(body);
      },
    }),
  );
  const loaded = market.load();
  release();
  await loaded;
  agents = [BLAZE, EXTERNAL];
  assert.equal(await market.load(), market.getSnapshot(), 'load() 仍用缓存');
  assert.equal(calls, 1);

  const first = market.refresh();
  const second = market.refresh();
  await flush();
  assert.deepEqual([market.getSnapshot().status, Object.keys(market.getSnapshot().agents)], ['ready', ['blaze']], '刷新中保留旧列表，不闪空');
  release();
  assert.equal(await first, await second);
  assert.equal(calls, 2, '并发的 refresh() 只请求 1 次');
  assert.deepEqual(Object.keys(market.getSnapshot().agents), ['blaze', EXTERNAL_ADDRESS], '新上架的外部 Agent 出现');

  agents = [BLAZE];
  const delisted = market.refresh();
  await flush();
  release();
  assert.deepEqual(Object.keys((await delisted).agents), ['blaze'], '下架后刷新即消失');

  fail = true;
  const failed = await market.refresh();
  assert.deepEqual([failed.status, Object.keys(failed.agents)], ['ready', ['blaze']], '刷新失败保留上一次的列表');
  assert.equal(calls, 4);
});
