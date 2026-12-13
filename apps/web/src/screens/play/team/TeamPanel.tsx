import { STAFFING } from '@indiecorp/engine';
import { Info, Lock, Store } from 'lucide-react';
import type { ReactNode } from 'react';
import { useI18n } from '../../../app/runtime.tsx';
import { formatMoney, staffName } from '../../../core/index.ts';
import type { GameSnapshot, MessageKey } from '../../../core/index.ts';
import { Button } from '../../../ui/Button.tsx';
import { cx } from '../../../ui/cx.ts';
import { IconButton } from '../../../ui/IconButton.tsx';
import { MoodMeter } from '../../../ui/MoodMeter.tsx';
import { Tooltip } from '../../../ui/Tooltip.tsx';

/** 私聊、员工详情、招聘与人才市场的抽屉在 N16 接上；这里只放入口。 */
export type TeamActions = {
  onChat?: (staffId: string) => void;
  onDetail?: (staffId: string) => void;
  onHire?: () => void;
};

/**
 * 团队栏（UI 3.6）：v1 没有 2D 场景，用文字列出在职员工的岗位、日费率、在线状态和心情；
 * 再列出空工位（招聘）和下一档未解锁的工位（「MRR ≥ $1,000 解锁」）。有空工位时才出现人才市场入口（UI 2.4）。
 */
export function TeamPanel({ snapshot, actions = {} }: { snapshot: GameSnapshot; actions?: TeamActions }) {
  const { t } = useI18n();
  const { state, derived } = snapshot;
  const free = state.seatCap - state.staff.length;
  const nextTier = [...STAFFING.seatTiers].reverse().find((tier) => tier.seats > state.seatCap);
  const chatOpen = derived.chatsLeft > 0 && (state.phase === 'open' || state.phase === 'decision');
  // 引擎只在日历推进时允许雇佣：决策卡打开期间招聘入口不可用，Tooltip 写原因（UI 3.6「决策卡」）。
  const hireLocked = state.phase === 'decision';
  // 行尾操作列固定宽度（按钮 w-28）：状态文字变长只截断，不推按钮；触屏上常显，不靠悬停（护栏 14）。
  const row = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 border-b border-rule py-3';

  return (
    <section aria-labelledby="team-title" className="flex flex-col gap-3">
      <div className="flex h-10 items-center justify-between gap-3">
        <h2 id="team-title" className="text-title font-semibold text-ink-1">
          {t('ui.play.team')}
        </h2>
        <span className="text-meta text-ink-3">{t('ui.play.seats', { used: state.staff.length, cap: state.seatCap })}</span>
      </div>
      <ul className="grid border-t border-rule sm:grid-cols-2 sm:gap-x-6 md:grid-cols-1">
        {state.staff.map((employee) => {
          const id = employee.profile.id;
          const name = staffName(id);
          const role = t(`content.staff.${id}.role` as MessageKey);
          return (
            <li key={id} className={cx(row, 'gap-y-1')}>
              <p className="min-w-0 truncate">
                <span className="text-emph font-medium text-ink-1">{name}</span>
                <span className="text-meta text-ink-2">
                  {' · '}
                  {t('ui.lineup.perDay', { amount: formatMoney(employee.dailyRate) })} ·{' '}
                  <span className={employee.offline ? 'text-warn' : undefined}>{t(employee.offline ? 'ui.play.offline' : 'ui.play.onDuty')}</span>
                </span>
              </p>
              <div className="flex items-center gap-1">
                <Button disabled={!chatOpen || employee.offline} onClick={() => actions.onChat?.(id)} className="w-28">
                  {t('ui.play.chat')}
                </Button>
                <IconButton icon={Info} label={t('ui.play.detail', { name })} onClick={() => actions.onDetail?.(id)} />
              </div>
              <p title={role} className="col-span-2 truncate text-small text-ink-2">
                {role}
              </p>
              <div className="col-span-2">
                <MoodMeter label={t('ui.play.mood')} value={employee.mood} lowLabel={t('ui.play.moodLow')} />
              </div>
            </li>
          );
        })}
        {Array.from({ length: free }, (_, i) => (
          <li key={`free-${i}`} className={row}>
            <span className="text-body text-ink-2">{t('ui.play.emptySeat')}</span>
            <HireButton locked={hireLocked} onClick={actions.onHire} className="w-28">
              {t('ui.play.hire')}
            </HireButton>
          </li>
        ))}
      </ul>
      {nextTier && (
        <p className="flex items-center gap-2 rounded-control border border-dashed border-rule-strong px-3 py-2 text-small text-ink-2">
          <Lock aria-hidden className="shrink-0" />
          <span className="min-w-0 flex-1 truncate">{t('ui.play.locked', { mrr: formatMoney(nextTier.mrr) })}</span>
          <span className="shrink-0 text-meta">{t('ui.play.lockedSeats', { seats: nextTier.seats })}</span>
        </p>
      )}
      {free > 0 && (
        <HireButton locked={hireLocked} onClick={actions.onHire} className="self-start">
          <Store aria-hidden />
          {t('ui.play.market')}
        </HireButton>
      )}
    </section>
  );
}

function HireButton({ locked, onClick, className, children }: { locked: boolean; onClick: (() => void) | undefined; className: string; children: ReactNode }) {
  const { t } = useI18n();
  const button = (
    <Button disabled={locked} focusableWhenDisabled onClick={onClick} className={className}>
      {children}
    </Button>
  );
  return locked ? <Tooltip content={t('ui.decision.hireLocked')}>{button}</Tooltip> : button;
}
