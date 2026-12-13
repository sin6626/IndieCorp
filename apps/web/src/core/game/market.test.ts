import assert from 'node:assert/strict';
import test from 'node:test';
import { Api } from '../api/client.ts';
import { Market } from './market.ts';

const BLAZE = { id: 'blaze', address: 'agent1q26uuhpagehpw52nvu5wjalhlapewu9tfpmrrh3qeumly8nd90ppkcna55p', official: true, hireable: true };

test('人才市场地址表：只拉一次并缓存；不可达时为空且不抛错，再调 load() 重试', async () => {
  let calls = 0;
  let online = false;
  const market = new Market(
    new Api({
      base: '',
      fetch: async () => {
        calls += 1;
        if (!online) throw new TypeError('fetch failed');
        return Response.json({ agents: [BLAZE] });
      },
    }),
  );
  const seen: string[] = [];
  market.subscribe(() => seen.push(market.getSnapshot().status));

  assert.deepEqual(await market.load(), { status: 'unavailable', agents: {} });
  online = true;
  const [first, second] = await Promise.all([market.load(), market.load()]);
  assert.equal(first, second);
  assert.deepEqual(first.agents.blaze, { ...BLAZE, profileUrl: `https://agentverse.ai/agents/details/${BLAZE.address}/profile` });
  await market.load();
  assert.equal(calls, 2);
  assert.deepEqual(seen, ['loading', 'unavailable', 'loading', 'ready']);
});
