import { OFFICIAL_STAFF, STAFFING } from '@indiecorp/engine';
import type { Attr, StaffProfile } from '@indiecorp/engine';
import { Lock, LockOpen } from 'lucide-react';
import { useState } from 'react';
import { useI18n, useStaffLabels } from '../../../app/runtime.tsx';
import type { Play } from '../../../app/runtime.tsx';
import { entryId, formatMoney, hireSpec, useStore } from '../../../core/index.ts';
import type { GameController, GameSnapshot } from '../../../core/index.ts';
import { Button } from '../../../ui/Button.tsx';
import { cx } from '../../../ui/cx.ts';
import { toast } from '../../../ui/Toast.tsx';
import { AgentLink } from './AgentLink.tsx';
import { ExternalHireDialog, externalListings, ExternalMeta, externalProfile, VerifiedBadge } from './External.tsx';
import type { ExternalListing } from './External.tsx';
import { ChemistryTags, prospectiveChemistry } from '../team/Chemistry.tsx';

const ATTRS: readonly Attr[] = ['ENG', 'UX', 'GRO', 'RES'];
const INTERVIEW_LABEL = {
  none: 'ui.lineup.interview',
  pending: 'ui.lineup.interviewing',
  failed: 'ui.lineup.retry',
  arrived: 'ui.lineup.interviewed',
} as const;

type Candidate = { profile: StaffProfile; listing?: ExternalListing };

/**
 * 人才市场（PRD 6.7、7.1、11.3）：工位档位（已解锁 / 「MRR ≥ $3,000 解锁」，未解锁的档位衬一条 MRR 进度比例条），
 * 全部未雇佣的官方员工，以及已通过握手验证的外部 Agent。
 * 雇佣付 1 天日费率的签约费；不能雇时按钮不可用，原因写在按钮下方（触屏也看得到）。外部员工先弹隐私确认框；离线的灰显，不可面试和雇佣。
 */
export function MarketDrawer({ play, controller, snapshot, onInterview }: { play: Play; controller: GameController; snapshot: GameSnapshot; onInterview: (staffId: string) => void }) {
  const { t } = useI18n();
  const labels = useStaffLabels();
  const { interviews } = useStore(play.flows);
  const [confirming, setConfirming] = useState<{ listing: ExternalListing; open: boolean } | null>(null);
  const { state } = snapshot;
  const free = state.seatCap - state.staff.length;
  const available = (id: string) => !state.staff.some((employee) => employee.profile.id === id) && !state.departed.includes(id);
  const candidates: Candidate[] = [
    ...OFFICIAL_STAFF.filter((profile) => available(profile.id)).map((profile) => ({ profile })),
    ...externalListings(labels.market)
      .filter((listing) => available(listing.id))
      .map((listing) => ({ profile: externalProfile(listing), listing })),
  ];
  const tiers = [...STAFFING.seatTiers].reverse();
  const blocked = (fee: number, listing: ExternalListing | undefined) =>
    state.phase === 'over'
      ? t('ui.market.over')
      : listing?.status === 'offline'
        ? t('ui.market.offlineHint')
        : state.phase !== 'open'
          ? t('ui.decision.hireLocked')
          : free <= 0
            ? t('ui.market.noSeat')
            : state.cash < fee
              ? t('ui.market.noCash', { fee: formatMoney(fee) })
              : null;

  const hire = ({ profile, listing }: Candidate) => {
    controller.act({ type: 'hire', ...(listing ? hireSpec(listing) : { staffId: profile.id }) });
    toast({ title: t('ui.market.hired', { name: listing?.name ?? labels.name(profile.id) }), description: t('ui.market.hiredDetail', { fee: formatMoney(profile.dailyRate) }), tone: 'profit' });
  };

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="market-seats" className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-3">
          <h3 id="market-seats" className="text-emph font-medium text-ink-1">
            {t('ui.market.seats')}
          </h3>
          <span className="text-meta text-ink-3">{t('ui.market.seatsUsed', { used: state.staff.length, cap: state.seatCap })}</span>
        </div>
        <ul className="flex flex-col divide-y divide-rule border-y border-rule">
          {tiers.map((tier) => {
            const open = state.seatCap >= tier.seats;
            return (
              <li key={tier.mrr} className="relative flex h-10 items-center gap-2 text-small">
                {!open && (
                  <span
                    aria-hidden
                    className="absolute inset-y-1 left-0 w-full origin-left rounded-tag bg-paper-2"
                    style={{ transform: `scaleX(${Math.min(1, state.mrr / tier.mrr)})` }}
                  />
                )}
                {open ? <LockOpen aria-hidden className="relative shrink-0 text-profit" /> : <Lock aria-hidden className="relative shrink-0 text-ink-2" />}
                <span className="relative min-w-0 flex-1 text-ink-1">{t('ui.market.tier', { mrr: formatMoney(tier.mrr) })}</span>
                <span className="relative text-meta text-ink-2">{t('ui.market.tierSeats', { seats: tier.seats })}</span>
                <span className={cx('relative w-16 text-right text-meta', open ? 'text-profit' : 'text-ink-2')}>{t(open ? 'ui.market.unlocked' : 'ui.market.lockedTier')}</span>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="market-candidates" className="flex flex-col gap-2">
        <h3 id="market-candidates" className="text-emph font-medium text-ink-1">
          {t('ui.market.candidates')}
        </h3>
        {candidates.length === 0 && <p className="text-small text-ink-2">{t('ui.market.allHired')}</p>}
        <ul className="flex flex-col divide-y divide-rule border-y border-rule">
          {candidates.map((candidate) => {
            const { profile, listing } = candidate;
            const name = listing?.name ?? labels.name(profile.id);
            const fee = profile.dailyRate;
            const reason = blocked(fee, listing);
            const offline = listing?.status === 'offline';
            const interview = interviews.find((entry) => entry.id === entryId.interview(profile.id));
            const hires = (listing ?? labels.market[profile.id])?.hireCount;
            return (
              <li key={profile.id} aria-label={name} data-external={listing?.status} className={cx('flex flex-col gap-2 py-3', offline && '-mx-3 bg-paper-2 px-3')}>
                <div className="flex items-baseline justify-between gap-3">
                  <p className="flex min-w-0 flex-wrap items-center gap-x-2">
                    <span className="min-w-0 truncate text-emph font-medium text-ink-1">{name}</span>
                    {listing && <VerifiedBadge />}
                    <span className="text-small text-ink-2">{labels.role(profile.id, profile.role)}</span>
                  </p>
                  <span className="shrink-0 text-small font-medium text-ink-1">{t('ui.lineup.perDay', { amount: formatMoney(fee) })}</span>
                </div>
                {/* 地址与累计雇佣次数同一行（PRD 14.2），不加行高。 */}
                <div className="flex items-baseline justify-between gap-3">
                  <AgentLink address={listing?.address ?? labels.market[profile.id]?.address} name={name} />
                  <span data-hires className="shrink-0 text-meta text-ink-2 tabular-nums">
                    {t('ui.lineup.hires')} {hires ?? '—'}
                  </span>
                </div>
                {listing && <ExternalMeta listing={listing} />}
                <ChemistryTags items={prospectiveChemistry(state, profile.role)} prospective />
                <dl className="grid grid-cols-4 gap-2">
                  {ATTRS.map((attr) => (
                    <div key={attr} className="flex min-w-0 flex-col">
                      <dt className="truncate text-meta text-ink-3">{t(`content.attributes.${attr}`)}</dt>
                      <dd className="text-small font-medium text-ink-1">{profile.attrs[attr]}</dd>
                    </div>
                  ))}
                </dl>
                <div className="flex gap-2">
                  <Button disabled={offline} onClick={() => onInterview(profile.id)} className="min-w-28">
                    {t(INTERVIEW_LABEL[interview?.status ?? 'none'])}
                  </Button>
                  <Button
                    variant="primary"
                    disabled={reason !== null}
                    onClick={() => (listing ? setConfirming({ listing, open: true }) : hire(candidate))}
                    className="min-w-32"
                  >
                    {t('ui.market.hire', { fee: formatMoney(fee) })}
                  </Button>
                </div>
                {reason && <p className="text-meta text-ink-2">{reason}</p>}
              </li>
            );
          })}
        </ul>
      </section>
      <ExternalHireDialog
        name={confirming?.listing.name ?? ''}
        open={confirming?.open ?? false}
        onOpenChange={(open) => setConfirming((value) => value && { ...value, open })}
        onConfirm={() => confirming && hire({ profile: externalProfile(confirming.listing), listing: confirming.listing })}
      />
    </div>
  );
}
