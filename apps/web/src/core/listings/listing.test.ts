import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Api } from '../api/client.ts';
import type { ListingForm } from '../api/types.ts';
import { FakeEventSource, flush } from '../game/testing.ts';
import { ListingFlow, listingFieldErrors } from './listing.ts';

const fixture = (name: string): { id: number; event: string; data: unknown } => JSON.parse(readFileSync(new URL(`../../../../../contracts/fixtures/${name}.json`, import.meta.url), 'utf8'));
const FORM = JSON.parse(readFileSync(new URL('../../../../../contracts/fixtures/handshake.request.json', import.meta.url), 'utf8')) as ListingForm;

function setup(respond: () => Response) {
  const sources: FakeEventSource[] = [];
  const bodies: unknown[] = [];
  let refreshes = 0;
  const api = new Api({
    base: '',
    fetch: async (_input, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      return respond();
    },
  });
  const flow = new ListingFlow({
    api,
    openEvents: (url) => {
      const source = new FakeEventSource(url);
      sources.push(source);
      return source;
    },
    market: {
      refresh: async () => {
        refreshes += 1;
        return { status: 'ready', agents: {} };
      },
    },
  });
  const push = (source: FakeEventSource, name: string) => {
    const { id, event, data } = fixture(name);
    source.emit(event, data, String(id));
  };
  return { flow, sources, bodies, push, refreshes: () => refreshes };
}

test('挂牌：提交表单后读握手事件流，5 步依次更新，handshake.done 上架并关掉事件流', async () => {
  const { flow, sources, bodies, push, refreshes } = setup(() => Response.json({ listingId: 'lst_A1b2C3d4E5f6G7h8I9j0K1' }, { status: 202 }));
  await flow.submit(FORM);
  assert.deepEqual(bodies, [FORM]);
  assert.equal(sources[0]?.url, '/api/listings/lst_A1b2C3d4E5f6G7h8I9j0K1/events');
  assert.equal(flow.getSnapshot().phase, 'verifying');

  push(sources[0]!, 'handshake.step.running');
  push(sources[0]!, 'handshake.step.pass');
  assert.equal(refreshes(), 0, '还没上架时不刷新人才市场');
  const { steps } = flow.getSnapshot();
  assert.equal(steps[3]?.result, 'pass');
  assert.equal(steps[3]?.ackReceived, true);
  push(sources[0]!, 'handshake.done');
  assert.equal(flow.getSnapshot().phase, 'listed');
  assert.equal(flow.getSnapshot().done?.ackCapable, true);
  assert.ok(sources[0]!.closed);
  assert.equal(refreshes(), 1, '上架后刷新人才市场，新 Agent 不用刷新页面就能雇');
});

test('挂牌：某一步失败记下步骤和原因；重新提交从头开始；被限流时为 rejected 且不开事件流', async () => {
  let limited = false;
  const { flow, sources, push, refreshes } = setup(() => (limited ? Response.json({ error: 'ip_listing_rate' }, { status: 429 }) : Response.json({ listingId: 'lst_x' }, { status: 202 })));
  await flow.submit(FORM);
  push(sources[0]!, 'handshake.step.fail');
  sources[0]!.emit('handshake.done', { listed: false, verifiedAt: null, ackCapable: null }, '3');
  assert.deepEqual([flow.getSnapshot().phase, flow.getSnapshot().failure], ['failed', { step: 1, reason: 'format' }]);
  assert.equal(refreshes(), 0, '没上架不刷新');

  limited = true;
  await flow.submit(FORM);
  await flush();
  assert.deepEqual([flow.getSnapshot().phase, flow.getSnapshot().statusKey, flow.getSnapshot().failure], ['rejected', 'error.tooManyListings', null]);
  assert.equal(sources.length, 1);
});

test('挂牌表单即时提示：地址前缀和长度、名字、岗位、人设长度、作者链接只收 https', () => {
  assert.deepEqual(listingFieldErrors(FORM), []);
  assert.deepEqual(
    listingFieldErrors({ ...FORM, address: FORM.address.replace('agent1q', 'agent1p'), name: '', role: 'ceo' as ListingForm['role'], persona: 'too short', author: 'x'.repeat(33), authorLink: 'http://example.dev' }),
    ['address', 'name', 'role', 'persona', 'author', 'authorLink'],
  );
});
