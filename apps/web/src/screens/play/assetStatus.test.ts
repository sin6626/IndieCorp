import assert from 'node:assert/strict';
import test from 'node:test';
import type { AiEntry } from '../../core/index.ts';
import { assetStage, assetStatus } from './assetStatus.ts';

const entry = (status: AiEntry['status'], structureIncomplete?: boolean): AiEntry => ({ id: 'asset:4', kind: 'asset', agentId: 'scout', day: 4, status, ...(structureIncomplete === undefined ? {} : { structureIncomplete }) });

test('资产状态：外部员工回了纯文本的已到达资产是「结构不完整」，不是「已收录」（Sweep BUG-07）', () => {
  assert.equal(assetStatus(entry('arrived', true)), 'incomplete');
  assert.equal(assetStatus(entry('arrived', false)), 'saved');
  assert.equal(assetStatus(entry('arrived')), 'saved');
  assert.equal(assetStatus(entry('pending', true)), 'pending');
  assert.equal(assetStatus(entry('failed', true)), 'failed');
});

test('回执资产进度按真实事件推进：发出 → 编排服务受理 → uAgent 回执 → 到达或失败', () => {
  assert.equal(assetStage(undefined), 'sending');
  assert.equal(assetStage(entry('pending')), 'sending');
  assert.equal(assetStage({ ...entry('pending'), requestId: 'r1' }), 'queued');
  assert.equal(assetStage({ ...entry('pending'), requestId: 'r1', ackAt: '2026-12-19T00:00:01Z' }), 'writing');
  assert.equal(assetStage({ ...entry('arrived'), requestId: 'r1', ackAt: '2026-12-19T00:00:01Z' }), 'saved');
  assert.equal(assetStage(entry('arrived', true)), 'incomplete');
  assert.equal(assetStage({ ...entry('failed'), requestId: 'r1' }), 'failed');
});
