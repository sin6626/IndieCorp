import type { Attr } from '@indiecorp/engine';
import { BadgeCheck, ExternalLink } from 'lucide-react';
import { useI18n } from '../../app/runtime.tsx';
import { authorDomain, formatMoney } from '../../core/index.ts';
import type { ListingSnapshot } from '../../core/index.ts';
import { cx } from '../../ui/cx.ts';
import { shortAddress } from '../../ui/Receipt.tsx';
import { Stamp } from '../../ui/Stamp.tsx';
import { roleLabel, roleProfile } from './ListingFields.tsx';
import type { Draft } from './ListingFields.tsx';

const ATTRS: readonly Attr[] = ['ENG', 'UX', 'GRO', 'RES'];
const pad = (n: number) => String(n).padStart(2, '0');

/** 验证时间按本地时区写成 `2026-12-14 03:41`（Mono 12）。 */
function stampTime(iso: string): string {
  const date = new Date(iso);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * 人才市场预览卡：随表单实时更新，名称、人设、署名按纯文本显示，作者链接只显示域名（PRD 11.1）。
 * 右上角预留印章位：第 5 步通过后盖 `verified` 色「Verified Live uAgent」章与验证时间，状态变「已上架」（UI 3.8）。
 */
export function PreviewCard({ draft, snapshot }: { draft: Draft; snapshot: ListingSnapshot }) {
  const { t } = useI18n();
  const profile = draft.role && roleProfile(draft.role);
  const link = draft.authorLink.trim();
  const domain = authorDomain(link || null);
  const listed = snapshot.phase === 'listed' && snapshot.done?.verifiedAt;
  const status = listed ? 'listed' : snapshot.phase === 'submitting' || snapshot.phase === 'verifying' ? 'verifying' : 'draft';
  return (
    <section aria-labelledby="preview-title" className="flex flex-col gap-3">
      <h2 id="preview-title" className="text-title font-semibold text-ink-1">
        {t('ui.listAgent.preview')}
      </h2>
      <article data-anchor="preview" className="flex flex-col gap-3 rounded-card border border-rule bg-paper-1 p-4">
        <div className="flex h-12 items-start justify-between gap-3">
          <span aria-live="polite" className={cx('pt-1 text-meta font-medium', listed ? 'text-verified' : 'text-ink-3')}>
            {t(`ui.listAgent.${status}`)}
          </span>
          {listed && (
            <Stamp tone="verified" icon={BadgeCheck}>
              <span className="flex flex-col items-start">
                {t('content.market.verified')}
                <time dateTime={listed} className="font-mono text-meta font-normal">
                  {stampTime(listed)}
                </time>
              </span>
            </Stamp>
          )}
        </div>
        <div className="flex min-w-0 flex-col">
          <p className={cx('text-title font-semibold wrap-break-word', draft.name.trim() ? 'text-ink-1' : 'text-ink-3')}>{draft.name.trim() || t('ui.listAgent.name')}</p>
          <p className={cx('truncate text-small', profile ? 'text-ink-2' : 'text-ink-3')}>
            {profile ? `${t(roleLabel(profile.role))} · ${t('ui.lineup.perDay', { amount: formatMoney(profile.dailyRate) })}` : t('ui.listAgent.rolePlaceholder')}
          </p>
        </div>
        <p title={draft.persona.trim() || undefined} className={cx('line-clamp-3 min-h-[3lh] text-body wrap-break-word', draft.persona.trim() ? 'text-ink-1' : 'text-ink-3')}>
          {draft.persona.trim() || t('ui.listAgent.noPersona')}
        </p>
        <dl className="grid grid-cols-4 gap-2">
          {ATTRS.map((attr) => (
            <div key={attr} className="flex min-w-0 flex-col">
              <dt className="truncate text-meta text-ink-3">{t(`content.attributes.${attr}`)}</dt>
              <dd className="text-small font-medium text-ink-1 tabular-nums">{profile ? profile.attrs[attr] : '—'}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-col gap-1 border-t border-rule pt-3 text-meta">
          <p className="flex flex-wrap items-center gap-x-1 text-ink-2">
            <span className="wrap-break-word">{draft.author.trim() || t('ui.listAgent.noAuthor')}</span>
            {domain && (
              <>
                <span aria-hidden>·</span>
                <a href={link} target="_blank" rel="noopener nofollow" className="inline-flex items-center gap-1 break-all text-accent underline-offset-2 hover:underline">
                  {domain}
                  <ExternalLink aria-hidden size={12} className="shrink-0" />
                </a>
              </>
            )}
          </p>
          <span className="font-mono text-ink-3">{draft.address.trim() ? shortAddress(draft.address.trim()) : '—'}</span>
        </div>
      </article>
    </section>
  );
}
