/**
 * 公司知识库（PRD 10.1、10.2）：从对局的 AI 条目里取出资产和私聊收录，按产生日期排列；
 * 「复制为 Markdown」和导出复盘包共用 `entryMarkdown`。
 */

import { formatMoney, translate } from '../../i18n/runtime.ts';
import type { Lang, MessageKey } from '../../i18n/runtime.ts';
import type { AiMeta, AssetContent, VaultType } from '../api/types.ts';
import type { AiEntry } from '../game/save.ts';

/** PRD 10.1 表格顺序，也是导出时的分组顺序。 */
export const VAULT_TYPES: readonly VaultType[] = ['positioning', 'launch_post', 'pricing', 'objection_reply', 'landing_hero', 'competitor_counter', 'chat_note'];

export function vaultType(entry: AiEntry): VaultType | null {
  if (entry.kind === 'chat_note') return 'chat_note';
  return entry.request?.kind === 'asset' ? entry.request.assetType : null;
}

/** 知识库列表，含「生成中」「生成失败」的条目；可按类型筛选。 */
export function vaultEntries(texts: readonly AiEntry[], type?: VaultType): AiEntry[] {
  return texts
    .filter((entry) => {
      const entryType = vaultType(entry);
      return entryType !== null && (type === undefined || entryType === type);
    })
    .sort((a, b) => a.day - b.day);
}

/** 人才市场的 id → uAgent 地址，外部 Agent 另有作者填的名字；`MarketSnapshot.agents` 满足它。 */
export type MarketAgents = Readonly<Record<string, { address: string; name?: string }>>;

/**
 * 官方员工的姓名就是首字母大写的 id（Atlas、Mira……），4 种语言相同。
 * 外部员工的 id 是 uAgent 地址：用人才市场里作者填的名字；市场没加载或已下架时原样显示地址（bech32 大小写敏感，不能改）。
 */
export function staffName(id: string, market: MarketAgents = {}): string {
  const listed = Object.hasOwn(market, id) ? market[id]?.name : undefined;
  if (listed) return listed;
  return id.startsWith('agent1q') ? id : id.charAt(0).toUpperCase() + id.slice(1);
}

type Translate = (key: string, params?: Record<string, string | number>) => string;

interface Labels {
  pair(field: string, value: string): string;
  heading(field: string): string;
  perMonth(price: number): string;
}

const bullets = (items: readonly string[], indent = '') => items.map((item) => `${indent}- ${item}`).join('\n');

/** 每类资产的正文：段落之间空一行，列表放在加粗的字段名下面。 */
const RENDER: { [K in VaultType]: (asset: AssetContent[K], labels: Labels) => string[] } = {
  positioning: (asset, l) => [l.pair('positioning', asset.positioning), l.pair('targetUsers', asset.targetUsers), l.pair('differentiator', asset.differentiator)],
  launch_post: (asset, l) => [l.pair('platform', asset.platform), l.pair('body', asset.body), l.pair('hashtags', asset.hashtags.join(' '))],
  pricing: (asset, l) => [
    l.pair('recommendedTier', asset.recommendedTier),
    `${l.heading('tiers')}\n${asset.tiers.map((tier) => `- **${tier.name}** · ${l.perMonth(tier.monthlyPrice)}\n${bullets(tier.perks, '  ')}`).join('\n')}`,
    l.pair('rationale', asset.rationale),
  ],
  objection_reply: (asset, l) => [asset.items.map((item, index) => `${index + 1}. ${l.pair('objection', item.objection)}\n   ${l.pair('reply', item.reply)}`).join('\n')],
  landing_hero: (asset, l) => [
    l.pair('headline', asset.headline),
    l.pair('subheadline', asset.subheadline),
    `${l.heading('sellingPoints')}\n${bullets(asset.sellingPoints)}`,
    l.pair('cta', asset.cta),
  ],
  competitor_counter: (asset, l) => [l.pair('competitor', asset.competitor), `${l.heading('differentiators')}\n${bullets(asset.differentiators)}`, l.pair('slogan', asset.slogan)],
  chat_note: (asset, l) => [l.pair('question', asset.question), l.pair('answer', asset.answer)],
};

/** 资产生成完成的时刻：编排服务发出请求的时间加上往返耗时。 */
function generatedAt(meta: AiMeta): string {
  return new Date(Date.parse(meta.requestedAt) + meta.latencyMs).toISOString();
}

/** 外部开发者的 Agent 写的：编排服务在回复里同时给 `external` 和推理来源 `external`（修复前存下的私聊收录只有后者）。 */
export const isExternal = (entry: AiEntry): boolean => Boolean(entry.external || entry.meta?.inferenceSource === 'external');

/** 推理来源：外部开发者的 Agent 没有推理来源，写成本地化的「内容由外部开发者的 Agent 生成」，不写裸的 `external`。 */
export function inferenceSource(entry: AiEntry, meta: AiMeta, lang: Lang): string {
  return isExternal(entry) ? translate(lang, 'content.hints.externalContent') : meta.inferenceSource;
}

/** 一条知识库条目的 Markdown：标题、来源信息和正文。固定标题用 `lang`，AI 内容保持生成时的语言。`market` 给外部作者的名字。 */
export function entryMarkdown(entry: AiEntry, lang: Lang, market: MarketAgents = {}): string {
  const t: Translate = (key, params) => translate(lang, key as MessageKey, params);
  const type = vaultType(entry) ?? 'chat_note';
  const title = `### ${t(`content.assets.${type}`)} · D${entry.day}`;
  if (entry.status !== 'arrived') return `${title}\n\n_${t(entry.status === 'pending' ? 'content.export.pending' : 'content.export.failed')}_`;

  const labelled = (label: string, value: string) => t('content.vault.labelled', { label: `**${label}**`, value });
  const labels: Labels = {
    pair: (field, value) => labelled(t(`content.vault.${field}`), value),
    heading: (field) => `**${t(`content.vault.${field}`)}**`,
    perMonth: (price) => t('content.vault.perMonth', { price: formatMoney(price) }),
  };
  const { meta } = entry;
  const facts = [
    labelled(t('content.vault.author'), meta ? `${staffName(entry.agentId, market)} (${meta.address})` : staffName(entry.agentId, market)),
    labelled(t('content.vault.source'), type === 'chat_note' ? t('content.vault.privateChat') : t('content.vault.decisionDay', { day: entry.day })),
    ...(meta
      ? [labelled(t('content.vault.inferenceSource'), inferenceSource(entry, meta, lang)), labelled(t('content.export.language'), meta.lang), labelled(t('content.vault.generatedAt'), generatedAt(meta))]
      : []),
  ];
  const render = RENDER[type] as (asset: AssetContent[VaultType], labels: Labels) => string[];
  const body = entry.asset && !entry.structureIncomplete ? render(entry.asset, labels) : [`_${t('content.status.agent.structureIncomplete')}_`, entry.text ?? ''];
  return [title, bullets(facts), ...body].join('\n\n');
}
