import { OFFICIAL_STAFF } from '@indiecorp/engine';
import type { StaffProfile } from '@indiecorp/engine';
import { BadgeCheck, ExternalLink, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '../../../app/runtime.tsx';
import { ROLE_STAFF } from '../../../core/index.ts';
import type { GameSnapshot, MarketListing } from '../../../core/index.ts';
import { Button } from '../../../ui/Button.tsx';
import { cx } from '../../../ui/cx.ts';
import { Dialog, DialogClose } from '../../../ui/Dialog.tsx';

export type ExternalListing = Extract<MarketListing, { official: false }>;

/** 人才市场里已通过握手验证的外部 Agent，按服务端顺序（上架先后）。 */
export function externalListings(market: Readonly<Record<string, MarketListing>>): ExternalListing[] {
  return Object.values(market).filter((listing): listing is ExternalListing => !listing.official);
}

/** 外部员工的档案：属性和日费率继承所选岗位的官方员工（PRD 11.1），id 是 uAgent 地址。 */
export function externalProfile(listing: ExternalListing): StaffProfile {
  const official = OFFICIAL_STAFF.find((profile) => profile.id === ROLE_STAFF[listing.role]) as StaffProfile;
  return { id: listing.id, role: listing.role, attrs: official.attrs, dailyRate: official.dailyRate, external: true };
}

const pad = (n: number) => String(n).padStart(2, '0');
/** 本地时区的 `MM-DD HH:mm`。 */
function localTime(iso: string): string {
  const date = new Date(iso);
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** `Verified Live uAgent` 徽章：verified 色，紧贴在名字旁边（UI 2.2）。 */
export function VerifiedBadge() {
  const { t } = useI18n();
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-tag bg-verified-soft px-1.5 text-meta font-medium whitespace-nowrap text-verified">
      <BadgeCheck aria-hidden size={14} />
      {t('content.market.verified')}
    </span>
  );
}

/**
 * 外部人才卡的来源信息（PRD 11.1、11.3）：作者署名与只显示域名的作者链接，在线状态「可雇佣 / 离线 / 在线状态未知」。
 * 在线状态未知的 Agent 不发回执，附最近一次成功回复的时间。作者填的文字一律按纯文本显示。
 * 员工详情里不写人才市场的在线状态（`status={false}`）：在职员工的在线与否以对局里的失联为准。
 */
export function ExternalMeta({ listing, status: showStatus = true }: { listing: ExternalListing; status?: boolean }) {
  const { t } = useI18n();
  const status =
    listing.status === 'unknown' && listing.lastReplyAt
      ? `${t('content.market.unknown')} · ${t('content.market.lastReply', { time: localTime(listing.lastReplyAt) })}`
      : t(`content.market.${listing.status}`);
  return (
    <div className="flex flex-col gap-1 text-meta">
      <p className="flex flex-wrap items-center gap-x-1 text-ink-2">
        <span className="wrap-break-word">{listing.author ?? '—'}</span>
        {listing.authorDomain && listing.authorLink && (
          <>
            <span aria-hidden>·</span>
            <a href={listing.authorLink} target="_blank" rel="noopener nofollow" className="relative -my-1 inline-flex items-center gap-1 py-1 break-all text-accent underline-offset-2 hover:underline">
              {listing.authorDomain}
              <ExternalLink aria-hidden size={12} className="shrink-0" />
            </a>
          </>
        )}
      </p>
      {showStatus && (
        <p data-status={listing.status} className={cx('flex items-center gap-1', listing.status === 'offline' ? 'text-ink-3' : 'text-ink-2')}>
          {listing.status === 'offline' && <WifiOff aria-hidden size={14} className="shrink-0" />}
          {status}
        </p>
      )}
    </div>
  );
}

/** 雇佣外部员工前的确认框（PRD 11.3）：写明点子和提问会发送给该 Agent 的开发者。阵容页选人与人才市场雇佣共用。 */
export function ExternalHireDialog({ name, open, onOpenChange, onConfirm }: { name: string; open: boolean; onOpenChange: (open: boolean) => void; onConfirm: () => void }) {
  const { t } = useI18n();
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('ui.hireConfirm.title', { name })}
      description={t('content.hints.externalHireConfirm')}
      closeLabel={t('ui.close')}
      footer={
        <>
          <DialogClose render={<Button className="min-w-28" />}>{t('ui.cancel')}</DialogClose>
          <Button
            data-anchor="hire-confirm"
            variant="primary"
            onClick={() => {
              onConfirm();
              onOpenChange(false);
            }}
            className="min-w-28"
          >
            {t('ui.hireConfirm.confirm')}
          </Button>
        </>
      }
    />
  );
}

/**
 * 失联外部员工的提示（PRD 11.4）：warn 色 + `wifi-off` 图标 +「{姓名} 的 uAgent 未响应 · Ns」，
 * 秒数从最近一次以「未响应」失败的请求发出时起算，每秒跳一次；已排定恢复的写「已恢复，次日起在线」。
 */
export function OfflineNote({ snapshot, staffId, name }: { snapshot: GameSnapshot; staffId: string; name: string }) {
  const { t } = useI18n();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const employee = snapshot.state.staff.find((item) => item.profile.id === staffId);
  if (!employee?.offline) return null;
  if (employee.returnDay !== null) return <span className="text-ink-2">{t('content.status.agent.recovered')}</span>;
  const since = snapshot.texts.findLast((entry) => entry.agentId === staffId && entry.status === 'failed' && entry.statusKey === 'agent.unresponsive')?.requestedAt;
  return (
    <span data-offline className="inline-flex min-w-0 items-center gap-1 text-warn">
      <WifiOff aria-hidden size={14} className="shrink-0 text-warn-mark" />
      <span className="truncate">
        {since ? t('content.hints.unresponsive', { name, seconds: Math.max(0, Math.round((now - Date.parse(since)) / 1000)) }) : t('content.status.agent.unresponsive')}
      </span>
    </span>
  );
}
