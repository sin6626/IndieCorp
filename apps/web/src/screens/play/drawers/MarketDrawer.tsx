import { OFFICIAL_STAFF, STAFFING } from '@indiecorp/engine';
import type { Attr } from '@indiecorp/engine';
import { Lock, LockOpen } from 'lucide-react';
import { useI18n, useRuntime } from '../../../app/runtime.tsx';
import type { Play } from '../../../app/runtime.tsx';
import { entryId, formatMoney, staffName, useStore } from '../../../core/index.ts';
import type { GameController, GameSnapshot, MessageKey } from '../../../core/index.ts';
import { Button } from '../../../ui/Button.tsx';
import { cx } from '../../../ui/cx.ts';
import { toast } from '../../../ui/Toast.tsx';
import { AgentLink } from './AgentLink.tsx';

const ATTRS: readonly Attr[] = ['ENG', 'UX', 'GRO', 'RES'];
const INTERVIEW_LABEL = {
  none: 'ui.lineup.interview',
  pending: 'ui.lineup.interviewing',
  failed: 'ui.lineup.retry',
  arrived: 'ui.lineup.interviewed',
} as const;

/**
 * 人才市场（PRD 6.7、7.1）：工位档位（已解锁 / 「MRR ≥ $3,000 解锁」，未解锁的档位衬一条 MRR 进度比例条）和全部未雇佣的官方员工。
 * 雇佣付 1 天日费率的签约费；不能雇时按钮不可用，原因写在按钮下方（触屏也看得到）。
 */
export function MarketDrawer({ play, controller, snapshot, onInterview }: { play: Play; controller: GameController; snapshot: GameSnapshot; onInterview: (staffId: string) => void }) {
  const { t } = useI18n();
  const market = useStore(useRuntime().market);
  const { interviews } = useStore(play.flows);
  const { state } = snapshot;
  const free = state.seatCap - state.staff.length;
  const candidates = OFFICIAL_STAFF.filter((profile) => !state.staff.some((employee) => employee.profile.id === profile.id) && !state.departed.includes(profile.id));
  const tiers = [...STAFFING.seatTiers].reverse();
  const blocked = (fee: number) =>
    state.phase === 'over'
      ? t('ui.market.over')
      : state.phase !== 'open'
        ? t('ui.decision.hireLocked')
        : free <= 0
          ? t('ui.market.noSeat')
          : state.cash < fee
            ? t('ui.market.noCash', { fee: formatMoney(fee) })
            : null;

  const hire = (staffId: string, fee: number) => {
    controller.act({ type: 'hire', staffId });
    toast({ title: t('ui.market.hired', { name: staffName(staffId) }), description: t('ui.market.hiredDetail', { fee: formatMoney(fee) }), tone: 'profit' });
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
          {candidates.map((profile) => {
            const name = staffName(profile.id);
            const fee = profile.dailyRate;
            const reason = blocked(fee);
            const interview = interviews.find((entry) => entry.id === entryId.interview(profile.id));
            return (
              <li key={profile.id} aria-label={name} className="flex flex-col gap-2 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="min-w-0 truncate">
                    <span className="text-emph font-medium text-ink-1">{name}</span>
                    <span className="text-small text-ink-2"> · {t(`content.staff.${profile.id}.role` as MessageKey)}</span>
                  </p>
                  <span className="shrink-0 text-small font-medium text-ink-1">{t('ui.lineup.perDay', { amount: formatMoney(fee) })}</span>
                </div>
                <AgentLink address={market.agents[profile.id]?.address} name={name} />
                <dl className="grid grid-cols-4 gap-2">
                  {ATTRS.map((attr) => (
                    <div key={attr} className="flex min-w-0 flex-col">
                      <dt className="truncate text-meta text-ink-3">{t(`content.attributes.${attr}`)}</dt>
                      <dd className="text-small font-medium text-ink-1">{profile.attrs[attr]}</dd>
                    </div>
                  ))}
                </dl>
                <div className="flex gap-2">
                  <Button onClick={() => onInterview(profile.id)} className="min-w-28">
                    {t(INTERVIEW_LABEL[interview?.status ?? 'none'])}
                  </Button>
                  <Button variant="primary" disabled={reason !== null} onClick={() => hire(profile.id, fee)} className="min-w-32">
                    {t('ui.market.hire', { fee: formatMoney(fee) })}
                  </Button>
                </div>
                {reason && <p className="text-meta text-ink-2">{reason}</p>}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
