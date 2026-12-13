import assert from 'node:assert/strict';
import test from 'node:test';
import { entryId } from '../game/agentFlows.ts';
import type { AiEntry } from '../game/save.ts';
import { IDEA, newGame } from '../game/testing.ts';
import { exportMarkdown, productSlug } from './markdown.ts';

const META = { messageId: 'm', address: 'agent1qmira', inferenceSource: 'local-sim', latencyMs: 1200, ackAt: null, requestedAt: '2026-12-14T13:00:00.000Z', lang: 'zh' } as const;

function finishedGame() {
  const { controller, scheduler } = newGame();
  while (controller.getSnapshot().state.phase !== 'over') {
    const { decision } = controller.getSnapshot();
    if (decision) controller.act({ type: 'decide', option: 'B' });
    scheduler.advance(100);
  }
  controller.dispose();
  return controller.getSnapshot();
}

test('文件名：产品名「我的产品」的 slug 为 product；英文名转成小写连字符', () => {
  const now = new Date(2026, 11, 14, 9, 5);
  const game = { ...finishedGame(), texts: [] };
  assert.equal(exportMarkdown({ ...game, idea: { ...IDEA, name: '' } }, 'zh', now).filename, 'indiecorp-product-20261214-0905.md');
  assert.equal(exportMarkdown({ ...game, idea: { ...IDEA, name: '我的产品' } }, 'zh', now).filename, 'indiecorp-product-20261214-0905.md');
  assert.equal(productSlug('VetBuddy AI!'), 'vetbuddy-ai');
});

test('包含 v1 的 6 个章节；生成中的资产标注「生成中，未收录」；固定标题用导出语言', () => {
  const game = finishedGame();
  const asset = (day: number, status: AiEntry['status'], extra: Partial<AiEntry> = {}): AiEntry => ({
    id: entryId.asset(day),
    kind: 'asset',
    agentId: 'mira',
    day,
    status,
    request: { kind: 'asset', agentId: 'mira', assetType: day === 1 ? 'positioning' : 'launch_post', choice: 'B' },
    ...extra,
  });
  const texts: AiEntry[] = [
    {
      id: entryId.stance(1, 'A'),
      kind: 'stance',
      agentId: 'mira',
      day: 1,
      status: 'arrived',
      request: { kind: 'stance', agentId: 'mira', option: 'A', decision: { day: 1, title: '产品定位之争', options: [] } },
      text: '我支持死磕细分人群',
      meta: META,
    },
    asset(1, 'arrived', { meta: META, text: '{}', asset: { positioning: '给独立开发者的一键分发', targetUsers: '独立开发者', differentiator: '按平台改写' } }),
    asset(4, 'pending'),
    asset(28, 'failed', { statusKey: 'agent.undelivered' }),
  ];
  const { content } = exportMarkdown({ ...game, texts }, 'zh', new Date(2026, 11, 14, 9, 5));

  const chapters = content.split('\n').filter((line) => line.startsWith('## '));
  assert.deepEqual(chapters, ['## 封面', '## 经营数据复盘', '## 关键决策记录', '## 团队变动', '## 知识库资产', '## 推理来源统计']);
  assert.ok(!content.includes('复盘官毒舌复盘'));
  assert.ok(content.includes('### 冷启动社媒发布帖 · D4\n\n_生成中，未收录_'));
  assert.ok(content.includes('### 冷启动社媒发布帖 · D28\n\n_生成失败_'));
  assert.ok(content.includes('**定位句**：给独立开发者的一键分发'));
  assert.ok(content.includes('### D1 · 产品定位之争'));
  assert.ok(content.includes('- **Mira · A**：我支持死磕细分人群'));
  assert.ok(content.includes('- C · 无人支持'));
  assert.ok(content.includes('**CEO 的选择**：B. 面向大众广撒网'));
  assert.ok(content.includes('- D1 · 雇佣 · Mira · agent1qmira'));
  assert.ok(content.includes('- D1 · 雇佣 · Blaze · —'), '没有发言也没有市场地址表时写「—」');
  const withMarket = exportMarkdown({ ...game, texts }, 'zh', new Date(2026, 11, 14, 9, 5), { blaze: { address: 'agent1qblaze' }, mira: { address: 'agent1qmira' } }).content;
  assert.ok(withMarket.includes('- D1 · 雇佣 · Blaze · agent1qblaze'), '未发言的员工用人才市场地址');
  assert.ok(withMarket.includes('- D1 · 雇佣 · Mira · agent1qmira'));
  assert.ok(content.includes('| local-sim | 2 | 0 |\n| — | 1 | 1 |'));
  assert.equal(content.match(/^\| D\d+ \|/gm)?.length, 30);

  const english = exportMarkdown({ ...game, texts }, 'en', new Date(2026, 11, 14, 9, 5)).content;
  assert.ok(english.includes('## Knowledge vault') && english.includes('_Still generating, not included_'));
  assert.ok(english.includes('我支持死磕细分人群'), 'AI 内容保持生成时的语言');
});
