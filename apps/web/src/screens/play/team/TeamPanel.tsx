import { MOOD, STAFFING } from '@indiecorp/engine';
import { Info, Lock, LockOpen, Store, TriangleAlert, WifiOff } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n, useStaffLabels } from '../../../app/runtime.tsx';
import { formatMoney } from '../../../core/index.ts';
import type { GameSnapshot } from '../../../core/index.ts';
import { Button } from '../../../ui/Button.tsx';
import { cx } from '../../../ui/cx.ts';
import { IconButton } from '../../../ui/IconButton.tsx';
import { MoodMeter } from '../../../ui/MoodMeter.tsx';
import { spring } from '../../../ui/motion.ts';
import { toast } from '../../../ui/Toast.tsx';
import { Tooltip } from '../../../ui/Tooltip.tsx';
import { OfflineNote } from '../drawers/External.tsx';
import { activeChemistry, ChemistryTags } from './Chemistry.tsx';

/** 私聊、员工详情、人才市场三个抽屉的入口。 */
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
  const labels = useStaffLabels();
  const { state, derived } = snapshot;
  const free = state.seatCap - state.staff.length;
  const nextTier = [...STAFFING.seatTiers].reverse().find((tier) => tier.seats > state.seatCap);
  const chatOpen = derived.chatsLeft > 0 && (state.phase === 'open' || state.phase === 'decision');
  // 引擎只在日历推进时允许雇佣：决策卡打开期间招聘入口不可用，Tooltip 写原因（UI 3.6「决策卡」）。
  const hireLocked = state.phase === 'decision';
  // 行尾操作列固定宽度（按钮 w-28）：状态文字变长只截断，不推按钮；触屏上常显，不靠悬停（护栏 14）。
  const row = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 border-b border-rule py-3';
  const reduced = useReducedMotion();
  // 进页面时已在职的员工不做入场动画；之后新雇的人从下方升入，名单用 layout 平滑重排（UI 3.8「雇佣 / 离开」）。
  const staffAtMount = useRef(new Set(state.staff.map((employee) => employee.profile.id)));
  const fresh = (id: string) => !staffAtMount.current.has(id);
  // 工位解锁（UI 3.8）：日终 MRR 跨档时，新增的空工位上锁头翻开（unlock 弹簧），同时弹 Toast。
  const capSeen = useRef(state.seatCap);
  const [unlockedFrom, setUnlockedFrom] = useState<number | null>(null);
  useEffect(() => {
    const before = capSeen.current;
    capSeen.current = state.seatCap;
    if (state.seatCap <= before) return;
    setUnlockedFrom(before);
    const tier = STAFFING.seatTiers.find((item) => item.seats === state.seatCap);
    toast({ title: t('ui.unlock.title', { seats: state.seatCap - before }), description: t('ui.unlock.description', { mrr: formatMoney(tier?.mrr ?? state.mrr) }), tone: 'profit' });
  }, [state.seatCap]);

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
          const name = labels.name(id);
          const role = labels.role(id, employee.profile.role);
          return (
            <motion.li
              key={id}
              layout
              initial={fresh(id) ? (reduced ? { opacity: 0 } : { opacity: 0, y: 8 }) : false}
              animate={{ opacity: 1, y: 0 }}
              transition={spring.enter}
              className={cx(row, 'gap-y-1')}
            >
              <p className="min-w-0 truncate">
                <button type="button" onClick={() => actions.onDetail?.(id)} className="relative -mx-1 -my-2 rounded-tag px-1 py-2 text-emph font-medium text-ink-1 underline-offset-4 hover:underline">
                  {name}
                </button>
                <span className="text-meta text-ink-2">
                  {' · '}
                  {t('ui.lineup.perDay', { amount: formatMoney(employee.dailyRate) })} ·{' '}
                  {/* 状态符号贴在文字旁（UI 2.2）：失联是 warn 色 + wifi-off 图标 + 文字，不只靠颜色。 */}
                  <span data-status={employee.offline ? 'offline' : 'online'} className={employee.offline ? 'text-warn' : undefined}>
                    {employee.offline && <WifiOff aria-hidden size={12} className="mr-0.5 inline align-[-1px] text-warn-mark" />}
                    {t(employee.offline ? 'ui.play.offline' : 'ui.play.onDuty')}
                  </span>
                </span>
              </p>
              <div className="flex items-center gap-1">
                <Button disabled={!chatOpen || employee.offline} onClick={() => actions.onChat?.(id)} className="w-28">
                  {t('ui.play.chat')}
                </Button>
                <IconButton icon={Info} label={t('ui.play.detail', { name })} onClick={() => actions.onDetail?.(id)} />
              </div>
              {/* 失联时这一行换成「{姓名} 的 uAgent 未响应 · Ns」，行高不变，岗位在员工详情里仍可看到。 */}
              {/* 岗位那一行按优先级换成失联提示或离职警告（PRD 6.8：心情低于 35），行高不变。 */}
              <p title={role} className="col-span-2 flex min-w-0 truncate text-small text-ink-2">
                {employee.offline ? (
                  <OfflineNote snapshot={snapshot} staffId={id} name={name} />
                ) : employee.mood < MOOD.warningBelow ? (
                  <span data-low-mood className="inline-flex min-w-0 items-center gap-1 text-warn">
                    <TriangleAlert aria-hidden size={14} className="shrink-0 text-warn-mark" />
                    <span className="truncate">{t('content.hints.lowMood', { name })}</span>
                  </span>
                ) : (
                  role
                )}
              </p>
              <div className="col-span-2 empty:hidden">
                <ChemistryTags items={activeChemistry(snapshot.studio.chemistry, id)} />
              </div>
              <div className="col-span-2">
                <MoodMeter label={t('ui.play.mood')} value={employee.mood} lowLabel={t('ui.play.moodLow')} />
              </div>
            </motion.li>
          );
        })}
        {Array.from({ length: free }, (_, i) => (
          <motion.li layout key={`free-${i}`} className={row}>
            <span className="flex items-center gap-2 text-body text-ink-2">
              {unlockedFrom !== null && state.staff.length + i + 1 > unlockedFrom && (
                <motion.span
                  key={state.seatCap}
                  initial={reduced ? { opacity: 0 } : { opacity: 0, rotate: -12 }}
                  animate={{ opacity: 1, rotate: 0 }}
                  transition={spring.unlock}
                  className="inline-flex"
                >
                  <LockOpen aria-hidden className="text-profit" />
                </motion.span>
              )}
              {t('ui.play.emptySeat')}
            </span>
            <HireButton locked={hireLocked} onClick={actions.onHire} className="w-28">
              {t('ui.play.hire')}
            </HireButton>
          </motion.li>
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
