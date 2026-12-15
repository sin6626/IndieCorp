import { CloudRain, Lock, Package, Plus, Siren, Swords, Trophy, UserPlus, WifiOff } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import type { ReactNode, Ref } from 'react';
import { useI18n } from '../../../app/runtime.tsx';
import { formatMoney } from '../../../core/index.ts';
import type { GameSnapshot } from '../../../core/index.ts';
import { cx } from '../../../ui/cx.ts';
import { AlarmBand, CelebrationBand, Hop, StudioHeading, Token, waited } from './parts.tsx';
import type { SeatView } from './parts.tsx';
import type { StudioActions } from './Studio.tsx';

/**
 * 窄屏（< 640px）工作室区，固定 64px（UI 3.6 / 3.9）：上面 20px 是横带位（警报或「工作室 · 3/4 工位」），
 * 间隔 4px，下面 8 个 40px 头像令牌。状态用外圈、16px 角标和读屏文字三重表达，不只靠颜色：
 * 工作中 = 底部 2px 进度弧；思考中 = accent 外圈 + 「7s」角标；争论 = `swords` + 选项字母角标（冲突组合外圈 loss）；
 * 警报 = 横带 + `siren` 角标；离职 = `package` 角标，令牌下移淡出。
 * 加分 4 种：失联 = 令牌 50% 透明 + warn 虚线外圈 + `wifi-off` 角标；入职 = `user-plus` 角标，令牌从下往上升起（离职的反向）；
 * 低落 = `cloud-rain` 角标（主状态是庆祝时也挂）；庆祝 = 横带写里程碑 + `trophy` 角标，令牌上跳一次。文字都在读屏标签和 title 里。
 */
export function AvatarRow({ snapshot, views, actions, hireOpen, nowSeconds, rootRef }: { snapshot: GameSnapshot; views: SeatView[]; actions: StudioActions; hireOpen: boolean; nowSeconds: number; rootRef: Ref<HTMLElement> }) {
  const { t } = useI18n();
  const { alarm, celebration } = snapshot.studio;
  return (
    <section ref={rootRef} aria-label={t('ui.studio.title')} data-studio="row" className="flex h-16 flex-col gap-1">
      <div data-studio-band className="h-5 shrink-0">
        {alarm ? <AlarmBand alarm={alarm} compact /> : celebration ? <CelebrationBand celebration={celebration} compact /> : <StudioHeading snapshot={snapshot} compact />}
      </div>
      <div className="flex h-10 items-center justify-between">
        {views.map((view) => (
          <Slot key={view.seat.index} view={view} actions={actions} hireOpen={hireOpen} nowSeconds={nowSeconds} crisis={alarm?.reason === 'crisis'} />
        ))}
      </div>
    </section>
  );
}

function Slot({ view, actions, hireOpen, nowSeconds, crisis }: { view: SeatView; actions: StudioActions; hireOpen: boolean; nowSeconds: number; crisis: boolean }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const { seat, name, external, text, conflict } = view;
  const { staffId } = seat;
  const slot = 'relative grid size-10 shrink-0 place-items-center rounded-full';

  if (seat.locked) {
    const label = `${t('ui.studio.seat', { seat: seat.index + 1 })} · ${t('ui.studio.unlock', { amount: formatMoney(seat.unlockMrr ?? 0) })}`;
    return (
      <span data-seat={seat.index} data-state="locked" title={label} aria-label={label} className={cx(slot, 'border border-dashed border-rule-strong text-ink-3')}>
        <Lock aria-hidden size={14} />
      </span>
    );
  }
  if (seat.state === 'leaving') {
    return (
      <span data-seat={seat.index} data-state="leaving" title={text} aria-label={text} className={cx(slot, 'border border-dashed border-rule-strong')}>
        <motion.span aria-hidden initial={{ opacity: 0.5, y: 0 }} animate={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }} transition={{ duration: 0.9, ease: 'easeIn' }} className="absolute inset-0 flex">
          <Token name={name} external={external} size="row" />
        </motion.span>
        <Badge className="bg-paper-2 text-ink-2">
          <Package size={10} />
        </Badge>
      </span>
    );
  }
  if (!staffId) {
    const label = [t('content.studio.emptySeat'), hireOpen && t('ui.play.hire'), view.left].filter(Boolean).join(' · ');
    return (
      <button
        type="button"
        data-seat={seat.index}
        data-state="empty"
        disabled={!hireOpen}
        aria-label={label}
        title={hireOpen ? label : `${label} · ${t('ui.decision.hireLocked')}`}
        onClick={actions.onHire}
        className={cx(slot, 'border border-dashed border-rule-strong text-ink-3 transition-surface not-disabled:hover:bg-paper-2')}
      >
        <Plus aria-hidden size={14} />
      </button>
    );
  }

  const ring = seat.state === 'thinking' ? 'stroke-accent' : conflict ? 'stroke-loss' : null;
  const offline = seat.state === 'offline';
  return (
    <button
      type="button"
      data-seat={seat.index}
      data-state={seat.state}
      aria-label={conflict ? `${name} · ${t('content.studio.conflict')} · ${text}` : `${name} · ${text}`}
      title={`${name} · ${text}`}
      onClick={() => actions.onDetail(staffId)}
      className={slot}
    >
      <motion.span
        initial={seat.state === 'joining' && !reduced ? { y: 8, opacity: 0 } : false}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.9, ease: 'easeOut' }}
        className="flex"
      >
        <Hop hop={view.hop} className={cx(offline && 'opacity-50')}>
          <Token name={name} external={external} size="row" />
        </Hop>
      </motion.span>
      {/* 外圈与进度弧画在令牌外沿，不占额外尺寸。 */}
      <svg aria-hidden viewBox="0 0 40 40" className="pointer-events-none absolute inset-0 size-10 rotate-90">
        {ring && <circle cx="20" cy="20" r="19" fill="none" strokeWidth="2" className={ring} />}
        {offline && <circle cx="20" cy="20" r="19" fill="none" strokeWidth="1.5" strokeDasharray="4 3" className="stroke-warn" />}
        {seat.state === 'working' && <circle cx="20" cy="20" r="19" fill="none" strokeWidth="2" pathLength={1} className="stroke-accent [stroke-dasharray:var(--day,0)_1]" />}
      </svg>
      {seat.state === 'thinking' && <Badge className="bg-accent px-1 text-on-ink tabular-nums">{waited(seat.waitingSince, nowSeconds)}s</Badge>}
      {seat.state === 'arguing' && seat.argument && (
        <Badge className={cx('gap-0.5 px-1', conflict ? 'bg-loss text-on-ink' : 'border border-rule-strong bg-paper-0 text-ink-1')}>
          <Swords size={10} />
          {seat.argument.option}
        </Badge>
      )}
      {seat.state === 'alarm' && (
        <Badge className={crisis ? 'bg-loss-soft text-loss' : 'bg-warn-soft text-warn'}>
          <Siren size={10} />
        </Badge>
      )}
      {offline && (
        <Badge className="bg-warn-soft text-warn">
          <WifiOff size={10} />
        </Badge>
      )}
      {seat.state === 'joining' && (
        <Badge className="bg-accent-soft text-accent">
          <UserPlus size={10} />
        </Badge>
      )}
      {(seat.state === 'low' || (seat.state === 'celebrating' && seat.low)) && (
        <Badge className="bg-loss-soft text-loss">
          <CloudRain size={10} />
        </Badge>
      )}
      {seat.state === 'celebrating' && !seat.low && (
        <Badge className="bg-profit-soft text-profit">
          <Trophy size={10} />
        </Badge>
      )}
    </button>
  );
}

/** 16px 角标：居中贴在令牌底边，不改变令牌尺寸。最宽的「⚔ B」「12s」也落在 40px 工位以内，不压到相邻工位（窄屏工位间只有 4~6px）。 */
function Badge({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span
      aria-hidden
      className={cx('absolute -bottom-0.5 left-1/2 flex h-4 min-w-4 -translate-x-1/2 items-center justify-center rounded-full text-meta leading-4 font-semibold whitespace-nowrap', className)}
    >
      {children}
    </span>
  );
}
