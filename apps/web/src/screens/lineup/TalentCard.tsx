import type { Attr, StaffProfile } from '@indiecorp/engine';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n, useStaffLabels } from '../../app/runtime.tsx';
import { formatMoney } from '../../core/index.ts';
import type { AiEntry, MarketListing, MessageKey } from '../../core/index.ts';
import { Button } from '../../ui/Button.tsx';
import { cx } from '../../ui/cx.ts';
import { IconButton } from '../../ui/IconButton.tsx';
import { shortAddress } from '../../ui/Receipt.tsx';
import { ExternalMeta, VerifiedBadge } from '../play/drawers/External.tsx';
import type { ExternalListing } from '../play/drawers/External.tsx';

const ATTRS: readonly Attr[] = ['ENG', 'UX', 'GRO', 'RES'];
const ATTR_MAX = 10;

const INTERVIEW_LABEL = {
  none: 'ui.lineup.interview',
  pending: 'ui.lineup.interviewing',
  failed: 'ui.lineup.retry',
  arrived: 'ui.lineup.interviewed',
} as const;

export type TalentCardProps = {
  profile: StaffProfile;
  /** 人才市场里的地址；编排服务没响应时为空，显示「—」。 */
  listing: MarketListing | undefined;
  /** 外部开发者的 Agent（v2）：徽章、作者与域名、在线状态和一句话人设；离线的灰显，不能选也不能面试。 */
  external?: ExternalListing | undefined;
  recommended: boolean;
  selected: boolean;
  /** 两个工位都选满了：没选中的卡不能再选。 */
  full: boolean;
  interview: AiEntry | undefined;
  onToggle: () => void;
  onInterview: () => void;
};

// PRD 7.1 的字段：姓名、岗位、来源徽章、地址（复制 + Agentverse）、日费率、4 项属性、性格与怪癖、特殊能力、状态。
// 外部员工（PRD 11.1、11.3）把性格与特殊能力换成一句话人设、作者与域名、在线状态；日费率和属性继承所选岗位的官方员工。
export function TalentCard({ profile, listing, external, recommended, selected, full, interview, onToggle, onInterview }: TalentCardProps) {
  const { t } = useI18n();
  const labels = useStaffLabels();
  const name = external?.name ?? labels.name(profile.id);
  const offline = external?.status === 'offline';
  const staff = (field: 'quirk' | 'ability') => t(`content.staff.${profile.id}.${field}` as MessageKey);
  return (
    <article
      aria-label={name}
      data-external={external?.status}
      className={cx(
        'flex flex-col gap-4 rounded-card border p-4 transition-surface',
        // 离线的外部 Agent 灰显：灰底 + 虚线框，不降透明度，文字对比度仍够（护栏 2）。
        selected ? 'border-accent bg-accent-soft' : offline ? 'border-dashed border-rule-strong bg-paper-2' : 'border-rule bg-paper-1',
      )}
    >
      <header className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="min-w-0 text-emph font-medium wrap-break-word text-ink-1">{name}</h3>
          {external ? <VerifiedBadge /> : <span className="flex-1" />}
          {recommended && <span className="text-meta text-ink-2">{t('ui.lineup.recommended')}</span>}
          {!external && <span className="rounded-tag border border-rule-strong px-1 text-meta text-ink-1">{t('ui.lineup.official')}</span>}
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-small text-ink-2">{labels.role(profile.id, profile.role)}</p>
          {!external && <p className="shrink-0 text-meta text-ink-2">{t('ui.lineup.available')}</p>}
        </div>
      </header>

      <Address name={name} listing={listing} />

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        {ATTRS.map((attr) => (
          <div key={attr} className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between gap-2">
              <dt className="text-meta text-ink-3">{t(`content.attributes.${attr}`)}</dt>
              <dd className="text-small font-medium text-ink-1">{profile.attrs[attr]}</dd>
            </div>
            <div aria-hidden className="h-1 overflow-hidden rounded-full bg-paper-3">
              <div className="h-full origin-left bg-ink-2" style={{ transform: `scaleX(${profile.attrs[attr] / ATTR_MAX})` }} />
            </div>
          </div>
        ))}
      </dl>

      <dl className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-meta text-ink-3">{t('ui.lineup.dailyRate')}</dt>
          <dd className="text-small font-medium text-ink-1">{t('ui.lineup.perDay', { amount: formatMoney(profile.dailyRate) })}</dd>
        </div>
        {/* 累计雇佣次数（PRD 14.2）与明星 Agent 雇佣榜同一个数字；人才市场还没拉到时占位「—」，到达后只换数字。 */}
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-meta text-ink-3">{t('ui.lineup.hires')}</dt>
          <dd data-hires className="text-small font-medium text-ink-1 tabular-nums">
            {listing ? listing.hireCount : '—'}
          </dd>
        </div>
        {external ? (
          <>
            <div className="flex flex-col">
              <dt className="text-meta text-ink-3">{t('ui.lineup.persona')}</dt>
              <dd className="text-small wrap-break-word text-ink-2">{external.persona}</dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-meta text-ink-3">{t('ui.lineup.author')}</dt>
              <dd>
                <ExternalMeta listing={external} />
              </dd>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-col">
              <dt className="text-meta text-ink-3">{t('ui.lineup.quirk')}</dt>
              <dd className="text-small text-ink-2">{staff('quirk')}</dd>
            </div>
            <div className="flex flex-col">
              <dt className="text-meta text-ink-3">{t('ui.lineup.ability')}</dt>
              <dd className="text-small text-ink-2">{staff('ability')}</dd>
            </div>
          </>
        )}
      </dl>

      {/* 按钮固定宽度：文字在「选择 / 已选 / 工位已满」「面试 / 面试中 / 重试 / 已面试」之间切换时不挪位置。 */}
      <div className="mt-auto flex gap-2">
        <Button variant={selected ? 'primary' : 'secondary'} aria-pressed={selected} disabled={(!selected && full) || offline} onClick={onToggle} className="min-w-28">
          {selected && <Check aria-hidden />}
          {t(selected ? 'ui.lineup.selected' : full ? 'ui.lineup.full' : 'ui.lineup.select')}
        </Button>
        <Button disabled={offline} onClick={onInterview} className="min-w-28">
          {t(INTERVIEW_LABEL[interview?.status ?? 'none'])}
        </Button>
      </div>
    </article>
  );
}

function Address({ name, listing }: { name: string; listing: MarketListing | undefined }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <div className="flex items-center gap-1">
      <span className="sr-only">{t('ui.lineup.address')}</span>
      <code className="w-[15ch] font-mono text-meta text-ink-2">{listing ? shortAddress(listing.address) : '—'}</code>
      <IconButton
        icon={copied ? Check : Copy}
        label={t(copied ? 'ui.lineup.copied' : 'ui.lineup.copy')}
        disabled={!listing}
        onClick={() => {
          if (listing) void navigator.clipboard.writeText(listing.address).then(() => setCopied(true));
        }}
      />
      {listing && (
        <a
          href={listing.profileUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t('ui.lineup.profileLabel', { name })}
          className="inline-flex h-10 items-center gap-1 rounded-control px-2 text-small text-accent transition-surface hover:bg-paper-2 sm:h-8"
        >
          {t('ui.lineup.profile')}
          <ExternalLink aria-hidden />
        </a>
      )}
    </div>
  );
}
