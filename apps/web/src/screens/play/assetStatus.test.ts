import assert from 'node:assert/strict';
import test from 'node:test';
import type { AiEntry } from '../../core/index.ts';
import { assetStatus } from './assetStatus.ts';

const entry = (status: AiEntry['status'], structureIncomplete?: boolean): AiEntry => ({ id: 'asset:4', kind: 'asset', agentId: 'scout', day: 4, status, ...(structureIncomplete === undefined ? {} : { structureIncomplete }) });

test('资产状态：外部员工回了纯文本的已到达资产是「结构不完整」，不是「已收录」（Sweep BUG-07）', () => {
  assert.equal(assetStatus(entry('arrived', true)), 'incomplete');
  assert.equal(assetStatus(entry('arrived', false)), 'saved');
  assert.equal(assetStatus(entry('arrived')), 'saved');
  assert.equal(assetStatus(entry('pending', true)), 'pending');
  assert.equal(assetStatus(entry('failed', true)), 'failed');
});
