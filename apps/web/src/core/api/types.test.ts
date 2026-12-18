import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { asi1ProfileUrl, isErrorResponse, isListingForm, isMarketResponse, isRequestBody, isSessionResponse, parseAsi1Handle, parseHandshakeEvent, parseServerEvent } from './types.ts';

const FIXTURES = new URL('../../../../../contracts/fixtures/', import.meta.url);
const read = (name: string): unknown => JSON.parse(readFileSync(new URL(name, FIXTURES), 'utf8'));

test('contracts/fixtures 的全部样例都通过类型守卫', () => {
  const names = readdirSync(FIXTURES).filter((name) => name.endsWith('.json'));
  assert.equal(names.length, 22);
  for (const name of names) {
    const sample = read(name) as { id?: number; event?: string; data?: unknown };
    if (name === 'handshake.request.json') assert.ok(isListingForm(sample), name);
    else if (name.startsWith('handshake.')) assert.ok(parseHandshakeEvent(sample.event ?? '', sample.data, sample.id ?? null), name);
    else if (name.startsWith('request.')) assert.ok(isRequestBody(sample), name);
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
  const roast = read('request.roast.json') as { summary: Record<string, unknown> };
  assert.equal(isRequestBody({ ...roast, summary: { ...roast.summary, quotes: ['立场原文'] } }), false, '复盘摘要不收多余字段');
  assert.equal(isRequestBody({ ...roast, agentId: 'blaze' }), false, 'roast 只发给复盘官');
  const resignation = read('request.resignation.json') as { reasons: Record<string, unknown> };
  assert.equal(isRequestBody({ ...resignation, reasons: { ...resignation.reasons, lastStance: '立场原文' } }), false, '离职信原因不收多余字段');
  assert.equal(isRequestBody({ ...resignation, letter: '外部回复' }), false);
  assert.equal(isRequestBody({ ...resignation, reasons: { ...resignation.reasons, conflictWith: Array(8).fill('Atlas') } }), false, '冲突对象最多 7 个');
  assert.equal(isRequestBody({ ...stance, kind: 'toString' }), false);
  assert.equal(isRequestBody({ ...stance, lang: 'fr' }), false);
  const team = [{ name: 'Mira', role: 'designer' }];
  assert.ok(isRequestBody({ ...stance, team }), 'v4 带在职名单');
  assert.equal(isRequestBody({ ...stance, team: [{ ...team[0], mood: 80 }] }), false, '名单成员不收多余字段');
  assert.equal(isRequestBody({ ...stance, team: [{ name: 'Mira', role: 'ceo' }] }), false);
  assert.equal(isRequestBody({ ...stance, team: Array(11).fill(team[0]) }), false, '名单最多 10 人');
  const rival = { option: 'A', name: 'Mira' };
  assert.ok(isRequestBody({ ...stance, against: [rival] }), 'v6 立场带反驳对象');
  assert.equal(isRequestBody({ ...stance, against: [{ ...rival, conflict: true }] }), false, '反驳对象不收多余字段');
  assert.equal(isRequestBody({ ...stance, against: [{ ...rival, option: 'D' }] }), false);
  assert.equal(isRequestBody({ ...stance, against: [rival, rival, rival] }), false, '最多 2 个反驳对象');
  assert.equal(isRequestBody({ ...(read('request.chat.json') as Record<string, unknown>), against: [rival] }), false, '只有立场请求带 against');
  assert.equal(isErrorResponse({ error: 'teapot' }), false);
  assert.equal(isMarketResponse({ agents: [{ id: 'blaze', address: 'agent1q', official: 'yes', hireable: true }] }), false);
  const text = read('event.agent.text.json') as { data: Record<string, unknown> };
  assert.equal(parseServerEvent('agent.text', { ...text.data, meta: { lang: 'zh' } }, 3), null);
  assert.equal(parseServerEvent('agent.unknown', text.data, 3), null);
});

test('ASI:One handle：去空白和 1 个前导 @，合法的拼出直达链接；为空或含空格、斜杠、协议等一律为 null', () => {
  assert.equal(parseAsi1Handle('blaze'), 'blaze');
  assert.equal(parseAsi1Handle('  @indie-corp.blaze_01\n'), 'indie-corp.blaze_01');
  assert.equal(asi1ProfileUrl('@blaze'), 'https://asi1.ai/ai/blaze');
  assert.equal(parseAsi1Handle('a'.repeat(64)), 'a'.repeat(64));
  const invalid = [undefined, null, '', '   ', '@', 'b', '@@blaze', 'a'.repeat(65), 'bl aze', 'blaze/../admin', 'https://evil.example', 'javascript:alert(1)', 'blaze?x=1', 'blaze#top', '<blaze>', '布雷兹', 'bla\nze'];
  for (const raw of invalid) {
    assert.equal(parseAsi1Handle(raw), null, JSON.stringify(raw));
    assert.equal(asi1ProfileUrl(raw), null, JSON.stringify(raw));
  }
});
