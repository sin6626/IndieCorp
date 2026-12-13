import { useState } from 'react';
import { useI18n, useRuntime, useStaffLabels } from '../../../app/runtime.tsx';
import type { Play } from '../../../app/runtime.tsx';
import { VAULT_TYPES, entryMarkdown, useStore, vaultEntries, vaultType } from '../../../core/index.ts';
import type { AiEntry, GameSnapshot, VaultType } from '../../../core/index.ts';
import { Button } from '../../../ui/Button.tsx';
import { cx } from '../../../ui/cx.ts';
import { Receipt, Thinking } from '../../../ui/Receipt.tsx';
import { RichText } from '../../../ui/RichText.tsx';
import { toast } from '../../../ui/Toast.tsx';

type Filter = VaultType | 'all';

/**
 * 知识库（PRD 10.2）：按类型筛选，每行背后衬一条与条数成比例的浅色条，计数右对齐（UI 2.3）。
 * 「生成中」「生成失败」「结构不完整」的条目都列出来，失败的可以重试；每条都能「复制为 Markdown」，内容与导出复盘包里的同一节一致。
 */
export function VaultDrawer({ play, snapshot }: { play: Play; snapshot: GameSnapshot }) {
  const { t } = useI18n();
  const [filter, setFilter] = useState<Filter>('all');
  const entries = vaultEntries(snapshot.texts);
  const count = (type: Filter) => (type === 'all' ? entries.length : entries.filter((entry) => vaultType(entry) === type).length);
  const max = Math.max(1, entries.length);
  const shown = entries.filter((entry) => filter === 'all' || vaultType(entry) === filter).reverse();

  return (
    <div className="flex flex-col gap-4">
      <section aria-label={t('ui.vault.filter')}>
        <ul className="flex flex-col">
          {(['all', ...VAULT_TYPES] as const).map((type) => (
            <li key={type}>
              <button
                type="button"
                aria-pressed={filter === type}
                onClick={() => setFilter(type)}
                className={cx(
                  'relative flex h-10 w-full items-center gap-3 rounded-tag px-2 text-left text-small transition-surface sm:h-8',
                  filter === type ? 'font-medium text-ink-1' : 'text-ink-2 hover:text-ink-1',
                )}
              >
                <span
                  aria-hidden
                  className={cx('absolute inset-y-1 left-0 w-full origin-left rounded-tag', filter === type ? 'bg-accent-soft' : 'bg-paper-2')}
                  style={{ transform: `scaleX(${count(type) / max})` }}
                />
                <span className="relative min-w-0 flex-1 truncate">{type === 'all' ? t('ui.vault.all') : t(`content.assets.${type}`)}</span>
                <span className="relative min-w-[3ch] text-right font-mono">{count(type)}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <ol className="flex flex-col divide-y divide-rule border-y border-rule">
        {shown.length === 0 && <li className="py-3 text-body text-ink-2">{t('ui.vault.empty')}</li>}
        {shown.map((entry) => (
          <VaultEntry key={entry.id} entry={entry} onRetry={() => play.flows.retry(entry.id)} />
        ))}
      </ol>
    </div>
  );
}

function VaultEntry({ entry, onRetry }: { entry: AiEntry; onRetry: () => void }) {
  const { t, lang } = useI18n();
  // 外部员工的作者署名与地址按人才市场写进 Markdown（与导出同一份 market）。
  const labels = useStaffLabels();
  const market = useStore(useRuntime().market);
  const type = vaultType(entry) ?? 'chat_note';
  const incomplete = entry.status === 'arrived' && entry.structureIncomplete;
  const tag =
    entry.status === 'pending'
      ? { text: t('ui.play.assetPending'), tone: 'border-rule-strong text-ink-2' }
      : entry.status === 'failed'
        ? { text: t('content.status.agent.interrupted'), tone: 'border-loss text-loss' }
        : incomplete
          ? { text: t('content.status.agent.structureIncomplete'), tone: 'border-warn-mark text-warn' }
          : { text: t('ui.play.assetSaved'), tone: 'border-rule-strong text-ink-2' };
  // 正文与「复制为 Markdown」同源：去掉标题和来源字段两段，来源由回执行展示。
  const body = entryMarkdown(entry, lang, labels.market).split('\n\n').slice(2).join('\n\n');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(entryMarkdown(entry, lang, labels.market));
      toast({ title: t('ui.vault.copied'), description: `${t(`content.assets.${type}`)} · D${entry.day}` });
    } catch {
      toast({ title: t('ui.vault.copyFailed'), tone: 'warn' });
    }
  };

  return (
    <li data-entry={entry.id} className="flex flex-col gap-2 py-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="min-w-0 truncate">
          <span className="text-emph font-medium text-ink-1">{t(`content.assets.${type}`)}</span>
          <span className="text-meta text-ink-2">
            {' '}
            · D{entry.day} · {labels.name(entry.agentId)}
          </span>
        </p>
        <span className={cx('shrink-0 rounded-tag border px-1 text-meta', tag.tone)}>{tag.text}</span>
      </div>
      {entry.status === 'pending' ? (
        <p className="text-body text-ink-2">
          <Thinking since={entry.requestedAt} />
        </p>
      ) : entry.status === 'failed' ? (
        <Button onClick={onRetry} className="min-w-24 self-start">
          {t('ui.vault.retry')}
        </Button>
      ) : (
        <RichText text={incomplete ? (entry.text ?? '') : body} className="text-body text-ink-1" />
      )}
      <Receipt entry={entry} address={market.agents[entry.agentId]?.address} />
      {entry.status === 'arrived' && (
        <Button onClick={() => void copy()} className="min-w-40 self-start">
          {t('ui.vault.copy')}
        </Button>
      )}
    </li>
  );
}
