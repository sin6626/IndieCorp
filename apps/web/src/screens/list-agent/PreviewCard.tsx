import type { Attr } from '@indiecorp/engine';
import { BadgeCheck, ExternalLink } from 'lucide-react';
import { shortAddress, useI18n } from '../../app/runtime.tsx';
import { authorDomain, formatMoney } from '../../core/index.ts';
import type { ListingSnapshot } from '../../core/index.ts';
import { cx } from '../../ui/cx.ts';
import { Stamp } from '../../ui/Stamp.tsx';
import { VerifiedBadge } from '../play/drawers/External.tsx';
import { roleLabel, roleProfile } from './ListingFields.tsx';
import type { Draft } from './ListingFields.tsx';

const ATTRS: readonly Attr[] = ['ENG', 'UX', 'GRO', 'RES'];
const ATTR_MAX = 10;
const pad = (n: number) => String(n).padStart(2, '0');

/** 验证时间按本地时区写成 `2026-12-14 03:41`（Mono 12）。 */
function stampTime(iso: string): string {
  const date = new Date(iso);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 「社区」来源标签，和官方员工卡上的「官方」同款。 */
export function CommunityTag() {
  const { t } = useI18n();
  return <span className="shrink-0 rounded-tag border border-rule-strong px-1 text-meta whitespace-nowrap text-ink-1">{t('ui.listAgent.community')}</span>;
}

/**
 * 人才市场预览卡：随表单实时更新，字段和层级对齐阵容页的外部人才卡（名字、来源与徽章、岗位、地址、4 项属性条、日费率、人设、作者）。
 * 日费率和属性取所选岗位的官方员工（引擎 OFFICIAL_STAFF）。名称、人设、署名按纯文本显示，作者链接只显示域名（PRD 11.1）。
 * 徽章在通过前是灰底，第 5 步通过后换成 verified 色；右上角预留印章位，通过后盖「Verified Live uAgent」章与验证时间（UI 3.8）。
 */
export function PreviewCard({ draft, addressValid, snapshot }: { draft: Draft; addressValid: boolean; snapshot: ListingSnapshot }) {
  const { t } = useI18n();
  const profile = draft.role && roleProfile(draft.role);
  const name = draft.name.trim();
  const persona = draft.persona.trim();
  const link = draft.authorLink.trim();
  const domain = authorDomain(link || null);
  const listed = snapshot.phase === 'listed' && snapshot.done?.verifiedAt;
  const status = listed ? 'listed' : snapshot.phase === 'submitting' || snapshot.phase === 'verifying' ? 'verifying' : 'draft';
  return (
    <section aria-labelledby="preview-title" className="flex flex-col gap-3">
      <h2 id="preview-title" className="text-title font-semibold text-ink-1">
        {t('ui.listAgent.preview')}
      </h2>
      <article data-anchor="preview" className="flex flex-col gap-4 rounded-card border border-rule bg-paper-1 p-4">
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
        <header className="flex flex-col gap-1">
          {/* 标签行单独一行：名字变长换行时，徽章不跟着跳到下一行。 */}
          <div className="flex flex-wrap items-center gap-2">
            <CommunityTag />
            {listed ? (
              <VerifiedBadge />
            ) : (
              <span data-badge="pending" className="inline-flex shrink-0 items-center gap-1 rounded-tag bg-paper-2 px-1.5 text-meta font-medium whitespace-nowrap text-ink-2">
                <BadgeCheck aria-hidden size={14} />
                {t('content.market.verified')}
              </span>
            )}
          </div>
          <h3 className={cx('text-emph font-medium wrap-break-word', name ? 'text-ink-1' : 'text-ink-3')}>{name || t('ui.listAgent.name')}</h3>
          <p className={cx('text-small', profile ? 'text-ink-2' : 'text-ink-3')}>{profile ? t(roleLabel(profile.role)) : t('ui.listAgent.rolePlaceholder')}</p>
        </header>

        <p className="flex items-center gap-1">
          <span className="sr-only">{t('ui.lineup.address')}</span>
          <code className={cx('font-mono text-meta', addressValid ? 'text-ink-2' : 'text-ink-3')}>{addressValid ? shortAddress(draft.address.trim()) : 'agent1q…'}</code>
        </p>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          {ATTRS.map((attr) => (
            <div key={attr} className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-2">
                <dt className="text-meta text-ink-3">{t(`content.attributes.${attr}`)}</dt>
                <dd className="text-small font-medium text-ink-1 tabular-nums">{profile ? profile.attrs[attr] : '—'}</dd>
              </div>
              <div aria-hidden className="h-1 overflow-hidden rounded-full bg-paper-3">
                <div className="h-full origin-left bg-ink-2" style={{ transform: `scaleX(${profile ? profile.attrs[attr] / ATTR_MAX : 0})` }} />
              </div>
            </div>
          ))}
        </dl>

        <dl className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-meta text-ink-3">{t('ui.lineup.dailyRate')}</dt>
            <dd className="text-small font-medium text-ink-1 tabular-nums">{profile ? t('ui.lineup.perDay', { amount: formatMoney(profile.dailyRate) }) : '—'}</dd>
          </div>
          <div className="flex flex-col">
            <dt className="text-meta text-ink-3">{t('ui.lineup.persona')}</dt>
            {/* 预留 2 行：占位文字和短人设等高，填写时卡片不跟着一字一跳。 */}
            <dd className={cx('min-h-[2lh] text-small wrap-break-word', persona ? 'text-ink-2' : 'text-ink-3')}>{persona || t('ui.listAgent.noPersona')}</dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="text-meta text-ink-3">{t('ui.lineup.author')}</dt>
            <dd className="flex flex-wrap items-center gap-x-1 text-meta text-ink-2">
              <span className="wrap-break-word">{draft.author.trim() || t('ui.listAgent.noAuthor')}</span>
              {domain && (
                <>
                  <span aria-hidden>·</span>
                  <a href={link} target="_blank" rel="noopener nofollow" className="relative -my-1 inline-flex items-center gap-1 py-1 break-all text-accent underline-offset-2 hover:underline">
                    {domain}
                    <ExternalLink aria-hidden size={12} className="shrink-0" />
                  </a>
                </>
              )}
            </dd>
          </div>
        </dl>
      </article>
    </section>
  );
}
