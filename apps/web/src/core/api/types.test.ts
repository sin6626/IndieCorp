import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { isErrorResponse, isMarketResponse, isRequestBody, isSessionResponse, parseServerEvent } from './types.ts';

const FIXTURES = new URL('../../../../../contracts/fixtures/', import.meta.url);
const read = (name: string): unknown => JSON.parse(readFileSync(new URL(name, FIXTURES), 'utf8'));

test('contracts/fixtures 的全部样例都通过类型守卫', () => {
  // 挂牌握手样例（handshake.*）由 N22 的 core/listings 守卫解析。
  const names = readdirSync(FIXTURES).filter((name) => name.endsWith('.json') && !name.startsWith('handshake.'));
  assert.equal(names.length, 12);
  for (const name of names) {
    const sample = read(name) as { id?: number; event?: string; data?: unknown };
    if (name.startsWith('request.')) assert.ok(isRequestBody(sample), name);
    else if (name === 'response.session.json') assert.ok(isSessionResponse(sample), name);
    else if (name === 'response.error.json') assert.ok(isErrorResponse(sample), name);
    else if (name === 'response.market.json') assert.ok(isMarketResponse(sample), name);
    else if (name.startsWith('event.')) assert.ok(parseServerEvent(sample.event ?? '', sample.data, sample.id ?? null), name);
    else assert.fail(`没有守卫的样例 ${name}`);
  }
});

test('守卫拒绝多余字段、未知 kind、未知错误码和不合契约的事件', () => {
  const stance = read('request.stance.json') as Record<string, unknown>;
  assert.equal(isRequestBody({ ...stance, extra: 1 }), false);
  assert.equal(isRequestBody({ ...stance, kind: 'roast' }), false);
  assert.equal(isRequestBody({ ...stance, kind: 'toString' }), false);
  assert.equal(isRequestBody({ ...stance, lang: 'fr' }), false);
  assert.equal(isErrorResponse({ error: 'teapot' }), false);
  assert.equal(isMarketResponse({ agents: [{ id: 'blaze', address: 'agent1q', official: 'yes', hireable: true }] }), false);
  const text = read('event.agent.text.json') as { data: Record<string, unknown> };
  assert.equal(parseServerEvent('agent.text', { ...text.data, meta: { lang: 'zh' } }, 3), null);
  assert.equal(parseServerEvent('agent.unknown', text.data, 3), null);
});
