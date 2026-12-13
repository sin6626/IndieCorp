import type { Attr, StaffProfile } from '@indiecorp/engine';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '../../app/runtime.tsx';
import { formatMoney, staffName } from '../../core/index.ts';
import type { AiEntry, MarketListing, MessageKey } from '../../core/index.ts';
import { Button } from '../../ui/Button.tsx';
import { cx } from '../../ui/cx.ts';
import { IconButton } from '../../ui/IconButton.tsx';
import { shortAddress } from '../../ui/Receipt.tsx';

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
  recommended: boolean;
  selected: boolean;
  /** 两个工位都选满了：没选中的卡不能再选。 */
  full: boolean;
  interview: AiEntry | undefined;
  onToggle: () => void;
  onInterview: () => void;
};

// PRD 7.1 的 v1 字段：姓名、岗位、来源徽章、地址（复制 + Agentverse）、日费率、4 项属性、性格与怪癖、特殊能力、状态。
export function TalentCard({ profile, listing, recommended, selected, full, interview, onToggle, onInterview }: TalentCardProps) {
  const { t } = useI18n();
  const name = staffName(profile.id);
  const staff = (field: 'role' | 'quirk' | 'ability') => t(`content.staff.${profile.id}.${field}` as MessageKey);
  return (
    <article
      aria-label={name}
      className={cx('flex flex-col gap-4 rounded-card border p-4 transition-surface', selected ? 'border-accent bg-accent-soft' : 'border-rule bg-paper-1')}
    >
      <header className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <h3 className="min-w-0 flex-1 text-emph font-medium text-ink-1">{name}</h3>
          {recommended && <span className="text-meta text-ink-2">{t('ui.lineup.recommended')}</span>}
          <span className="rounded-tag border border-rule-strong px-1 text-meta text-ink-1">{t('ui.lineup.official')}</span>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-small text-ink-2">{staff('role')}</p>
          <p className="shrink-0 text-meta text-ink-2">{t('ui.lineup.available')}</p>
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
        <div className="flex flex-col">
          <dt className="text-meta text-ink-3">{t('ui.lineup.quirk')}</dt>
          <dd className="text-small text-ink-2">{staff('quirk')}</dd>
        </div>
        <div className="flex flex-col">
          <dt className="text-meta text-ink-3">{t('ui.lineup.ability')}</dt>
          <dd className="text-small text-ink-2">{staff('ability')}</dd>
        </div>
      </dl>

      {/* 按钮固定宽度：文字在「选择 / 已选 / 工位已满」「面试 / 面试中 / 重试 / 已面试」之间切换时不挪位置。 */}
      <div className="mt-auto flex gap-2">
        <Button variant={selected ? 'primary' : 'secondary'} aria-pressed={selected} disabled={!selected && full} onClick={onToggle} className="min-w-28">
          {selected && <Check aria-hidden />}
          {t(selected ? 'ui.lineup.selected' : full ? 'ui.lineup.full' : 'ui.lineup.select')}
        </Button>
        <Button onClick={onInterview} className="min-w-28">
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
