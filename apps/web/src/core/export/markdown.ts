/**
 * Markdown 复盘包（PRD 10.3）。v1 共 6 章：封面、经营数据复盘、关键决策记录、团队变动、知识库资产、推理来源统计；
 * v2 起在推理来源统计之前加第 6 章「复盘官毒舌复盘」，共 7 章。固定标题用导出时的界面语言，AI 生成的内容保持生成时的语言。
 */

import { derived } from '@indiecorp/engine';
import type { GameState } from '@indiecorp/engine';
import { formatMoney, translate } from '../../i18n/runtime.ts';
import type { Lang, MessageKey } from '../../i18n/runtime.ts';
import type { Idea } from '../api/types.ts';
import { ROAST_ID, decisionAt, decisionBody, entryId, pastDecisions } from '../game/agentFlows.ts';
import { teamChanges } from '../game/roast.ts';
import type { AiEntry } from '../game/save.ts';
import { VAULT_TYPES, entryMarkdown, inferenceSource, isExternal, staffName, vaultEntries } from '../vault/vault.ts';
import type { MarketAgents } from '../vault/vault.ts';

/** 控制器快照满足这个接口。 */
export interface ExportGame {
  state: GameState;
  idea: Idea;
  startedAt: string;
  texts: readonly AiEntry[];
}

const NONE = '—';
const pad = (value: number) => String(value).padStart(2, '0');
const localDate = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const table = (rows: readonly (readonly (string | number)[])[]) =>
  rows.map((row, index) => `| ${row.join(' | ')} |${index === 0 ? `\n|${' --- |'.repeat(row.length)}` : ''}`).join('\n');
const indentLines = (text: string) => text.replace(/\n/g, '\n  ');

/** slug 只保留小写英文字母、数字和连字符；什么都不剩时为 product。 */
export function productSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'product'
  );
}

/**
 * `market` 是人才市场（Market 快照的 agents）：团队变动里还没发过言的员工也能写出 uAgent 地址，外部员工写作者填的名字。
 * 外部员工的 id 本身就是 uAgent 地址，市场里没有（未加载或已下架）也照样写出。
 */
export function exportMarkdown(game: ExportGame, lang: Lang, now: Date, market: MarketAgents = {}): { filename: string; content: string } {
  const t = (key: string, params?: Record<string, string | number>) => translate(lang, key as MessageKey, params);
  const pair = (key: string, value: string | number) => `- ${t('content.vault.labelled', { label: `**${t(`content.export.${key}`)}**`, value })}`;
  const { state, idea, texts } = game;
  const product = idea.name.trim() || t('content.defaults.productName');
  const facts = derived(state);
  const filename = `indiecorp-${productSlug(product)}-${localDate(now).replaceAll('-', '')}-${pad(now.getHours())}${pad(now.getMinutes())}.md`;

  const cover = [
    `## ${t('content.export.cover')}`,
    [
      pair('product', product),
      pair('oneLiner', idea.oneLiner),
      pair('targetUsers', idea.targetUsers.trim() || NONE),
      pair('ending', state.ending ? `${state.ending.code} · ${t(`content.endings.${state.ending.code}.name`)}` : NONE),
      pair('startedAt', localDate(new Date(game.startedAt))),
      pair('seed', state.seed),
      pair('language', lang),
    ].join('\n'),
  ];

  const yesNo = (value: boolean) => t(value ? 'content.export.yes' : 'content.export.no');
  const metrics = [
    `## ${t('content.export.metrics')}`,
    [
      pair('cash', formatMoney(state.cash)),
      pair('mrr', formatMoney(state.mrr)),
      pair('reputation', Math.round(state.nps)),
      pair('morale', Math.round(facts.morale)),
      pair('paidUsers', Math.round(facts.paidUsers)),
      pair('averagePrice', facts.averagePrice === null ? NONE : formatMoney(facts.averagePrice)),
      pair('dailyIncome', formatMoney(facts.dailyIncome)),
      pair('dailyBurn', formatMoney(facts.dailyBurn)),
      pair('profitable', yesNo(facts.profitable)),
    ].join('\n'),
    table([
      ['day', 'cash', 'mrr', 'reputation', 'morale', 'headcount'].map((key) => t(`content.export.${key}`)),
      ...state.history.map((day) => [`D${day.day}`, formatMoney(day.cash), formatMoney(day.mrr), Math.round(day.nps), Math.round(day.morale), day.headcount]),
    ]),
  ];

  const byId = new Map(texts.map((entry) => [entry.id, entry]));
  const stance = (entry: AiEntry | undefined) => {
    if (!entry || entry.status === 'pending') return `_${t('content.export.pending')}_`;
    if (entry.status === 'failed') return `_${t(`content.status.${entry.statusKey ?? 'agent.undelivered'}`)}_`;
    const text = indentLines(entry.text ?? '');
    return isExternal(entry) ? `${text}\n  _${t('content.hints.externalContent')}_` : text;
  };
  const decisions = [
    `## ${t('content.export.decisions')}`,
    ...pastDecisions(state).flatMap((past) => {
      const view = decisionAt(state, past.logIndex);
      if (!view) return [];
      const body = decisionBody(view, lang);
      const options = body.options.map((option) => `- ${option.id}. ${option.title}`).join('\n');
      const stances = view.options
        .map((option) =>
          option.speaker === null
            ? `- ${option.id} · ${t('content.hints.noAdvocate')}`
            : `- ${t('content.vault.labelled', { label: `**${staffName(option.speaker, market)} · ${option.id}**`, value: stance(byId.get(entryId.stance(past.day, option.id))) })}`,
        )
        .join('\n');
      const chosen = body.options.find((option) => option.id === past.option);
      return [
        `### D${past.day} · ${body.title}`,
        `**${t('content.export.options')}**\n${options}`,
        `**${t('content.export.stances')}**\n${stances}`,
        pair('ceoChoice', chosen ? `${chosen.id}. ${chosen.title}` : past.option),
      ];
    }),
  ];

  const spoken = new Map(texts.flatMap((entry) => (entry.meta ? [[entry.agentId, entry.meta.address] as const] : [])));
  const address = (staffId: string) =>
    (Object.hasOwn(market, staffId) ? market[staffId]?.address : undefined) ?? spoken.get(staffId) ?? (staffId.startsWith('agent1q') ? staffId : NONE);
  const change = (day: number, key: string, staffId: string) => `- D${day} · ${t(`content.export.${key}`)} · ${staffName(staffId, market)} · ${address(staffId)}`;
  const team = [`## ${t('content.export.team')}`, teamChanges(state).map((item) => change(item.day, item.change, item.staffId)).join('\n')];

  const vaultItems = VAULT_TYPES.flatMap((type) => vaultEntries(texts, type));
  const vault = [`## ${t('content.export.vault')}`, ...(vaultItems.length ? vaultItems.map((entry) => entryMarkdown(entry, lang, market)) : [NONE])];

  // v2 起第 6 章：复盘官的复盘按生成时的语言原样收录，还没到达的标「生成中，未收录」（PRD 10.3）。
  const roastEntry = byId.get(ROAST_ID);
  const roastBody =
    roastEntry?.status === 'arrived' ? (roastEntry.text ?? '') : `_${t(roastEntry?.status === 'failed' ? 'content.export.failed' : 'content.export.pending')}_`;
  const roast = state.rules === 'v1' ? [] : [`## ${t('content.export.roast')}`, roastBody];

  const counts = new Map<string, { calls: number; failures: number }>();
  for (const entry of texts) {
    // offline_retry 只是在线检查，不经过推理。
    if (!entry.request || entry.status === 'pending' || entry.kind === 'offline_retry') continue;
    const source = entry.status === 'arrived' && entry.meta ? inferenceSource(entry, entry.meta, lang) : NONE;
    const count = counts.get(source) ?? { calls: 0, failures: 0 };
    counts.set(source, { calls: count.calls + 1, failures: count.failures + (entry.status === 'failed' ? 1 : 0) });
  }
  const sources = [
    `## ${t('content.export.sources')}`,
    counts.size
      ? table([[t('content.vault.inferenceSource'), t('content.export.calls'), t('content.export.failures')], ...[...counts].map(([source, count]) => [source, count.calls, count.failures])])
      : NONE,
  ];

  const content = [`# Indie Corp · ${product}`, ...cover, ...metrics, ...decisions, ...team, ...vault, ...roast, ...sources].join('\n\n') + '\n';
  return { filename, content };
}
