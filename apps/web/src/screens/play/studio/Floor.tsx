import { BadgeCheck, Lock, Package, Siren, Swords } from 'lucide-react';
import { motion, useAnimate, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import type { Ref, RefObject } from 'react';
import { useI18n } from '../../../app/runtime.tsx';
import { formatMoney } from '../../../core/index.ts';
import type { GameSnapshot } from '../../../core/index.ts';
import { cx } from '../../../ui/cx.ts';
import { AlarmBand, ROLE_ICON, StudioHeading, Token } from './parts.tsx';
import type { SeatView } from './parts.tsx';
import type { StudioActions } from './Studio.tsx';

/**
 * 桌面座位表（UI 3.9）：`paper-1` 地板高 280，顶部 28px 是横带位（警报或「工作室 · 3/4 工位」），
 * 下面 2 行 × 4 列固定工位，行高 100、行间 16px 的沟留给争论连线。工位位置由序号决定，入职离职不重排其他人。
 * 所有状态只在工位内部和横带里替换内容，工位尺寸不变；警报时地板描边换成 2px warn / loss（描边一直是 2px）。
 */
export function Floor({ snapshot, views, actions, hireOpen, rootRef }: { snapshot: GameSnapshot; views: SeatView[]; actions: StudioActions; hireOpen: boolean; rootRef: Ref<HTMLElement> }) {
  const { t } = useI18n();
  const { alarm } = snapshot.studio;
  const grid = useRef<HTMLDivElement>(null);
  return (
    <section
      ref={rootRef}
      aria-label={t('ui.studio.title')}
      data-studio="floor"
      className={cx(
        'flex h-70 flex-col gap-2 rounded-panel border-2 bg-paper-1 p-3 transition-surface',
        alarm ? (alarm.reason === 'crisis' ? 'border-loss' : 'border-warn') : 'border-rule',
      )}
    >
      <div data-studio-band className="h-7 shrink-0">
        {alarm ? <AlarmBand alarm={alarm} /> : <StudioHeading snapshot={snapshot} />}
      </div>
      <div ref={grid} className="relative grid min-h-0 flex-1 grid-cols-4 grid-rows-2 gap-x-2 gap-y-4">
        {views.map((view) => (
          <SeatCell key={view.seat.index} view={view} day={snapshot.state.day} actions={actions} hireOpen={hireOpen} crisis={alarm?.reason === 'crisis'} />
        ))}
        <DebateLines grid={grid} snapshot={snapshot} />
      </div>
    </section>
  );
}

function SeatCell({ view, day, actions, hireOpen, crisis }: { view: SeatView; day: number; actions: StudioActions; hireOpen: boolean; crisis: boolean }) {
  const { t } = useI18n();
  const { seat, name } = view;
  const { staffId } = seat;
  const base = 'relative flex min-w-0 flex-col justify-center gap-1.5 overflow-hidden rounded-card p-2 text-left';

  if (seat.locked) {
    return (
      // 未解锁工位不抢视觉焦点：透明底 + 虚线描边 + ink-3，层级低于空工位和有人的工位。
      <div data-seat={seat.index} data-state="locked" className={cx(base, 'items-center border border-dashed border-rule-strong text-ink-3')}>
        <Lock aria-hidden size={16} />
        <span className="text-meta">{t('content.studio.lockedSeat', { amount: formatMoney(seat.unlockMrr ?? 0) })}</span>
      </div>
    );
  }
  if (seat.state === 'leaving') return <LeavingSeat view={view} className={base} />;
  if (!staffId) {
    return (
      <button
        type="button"
        data-seat={seat.index}
        data-state="empty"
        disabled={!hireOpen}
        title={hireOpen ? undefined : t('ui.decision.hireLocked')}
        onClick={actions.onHire}
        className={cx(base, 'items-center border border-rule-strong text-center transition-surface not-disabled:hover:bg-paper-2 disabled:cursor-default')}
      >
        <span className="text-small text-ink-2">{t('content.studio.emptySeat')}</span>
        {hireOpen && <span className="text-meta font-medium text-accent">{t('ui.play.hire')}</span>}
        {view.left && <span className="max-w-full truncate text-meta text-ink-3">{view.left}</span>}
      </button>
    );
  }
  return <StaffSeat view={view} day={day} crisis={crisis} onOpen={() => actions.onDetail(staffId)} className={base} />;
}

/** 有人的工位：整块是按钮，点开员工详情。头像令牌、姓名、岗位图标、4px 心情条，下面一行状态。 */
function StaffSeat({ view, day, crisis, onOpen, className }: { view: SeatView; day: number; crisis: boolean; onOpen: () => void; className: string }) {
  const { t } = useI18n();
  const { seat, name, role, external, text, conflict } = view;
  const RoleIcon = role ? ROLE_ICON[role] : null;
  const shake = useConflictShake(conflict, day);
  return (
    <motion.button
      ref={shake}
      type="button"
      data-seat={seat.index}
      data-state={seat.state}
      aria-label={conflict ? `${name} · ${t('content.studio.conflict')} · ${text}` : `${name} · ${text}`}
      title={`${name} · ${text}`}
      onClick={onOpen}
      className={cx(className, 'bg-paper-2 transition-surface hover:ring-1 hover:ring-rule-strong')}
    >
      <span className="flex min-w-0 items-center gap-2">
        <Token name={name} external={external} size="seat" />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="truncate text-small font-medium text-ink-1">{name}</span>
          <span className="flex h-4 items-center gap-1 text-ink-2">
            {RoleIcon && <RoleIcon aria-hidden size={14} />}
            {external && <BadgeCheck aria-hidden size={14} className="text-verified" />}
          </span>
          <span aria-hidden className="h-1 overflow-hidden rounded-full bg-paper-3">
            <span className="block h-full origin-left rounded-full bg-ink-2" style={{ transform: `scaleX(${(seat.mood ?? 0) / 100})` }} />
          </span>
        </span>
      </span>
      <StatusLine view={view} crisis={crisis} />
      {/* 工作中：底边 2px accent 进度线，与当天日历同步（--day 由 Studio 每帧写入）。 */}
      {seat.state === 'working' && <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-accent [transform:scaleX(var(--day,0))]" />}
    </motion.button>
  );
}

/** 状态行：固定 24px 高，只替换里面的内容。 */
function StatusLine({ view, crisis }: { view: SeatView; crisis: boolean }) {
  const { t } = useI18n();
  const { seat, text, conflict } = view;
  const pill = 'flex h-6 max-w-full min-w-0 items-center gap-1 self-start rounded-tag px-1.5 text-meta';
  if (seat.state === 'thinking') return <span className={cx(pill, 'bg-accent-soft font-medium text-accent tabular-nums')}>{text}</span>;
  if (seat.state === 'arguing')
    return (
      <span className={cx(pill, 'border', conflict ? 'border-loss bg-loss-soft text-loss' : 'border-rule-strong bg-paper-0 text-ink-1')}>
        <Swords aria-hidden size={12} className="shrink-0" />
        <span className="truncate">{text}</span>
      </span>
    );
  if (seat.state === 'alarm')
    return (
      <span className={cx(pill, crisis ? 'text-loss' : 'text-warn')}>
        <Siren aria-hidden size={12} className="shrink-0" />
        <span className="truncate">{text}</span>
      </span>
    );
  return <span className={cx(pill, 'px-0 text-ink-2')}><span className="truncate">{text}</span></span>;
}

/**
 * 离职（UI 3.9）：令牌挂 `package` 角标、降到 50% 透明度，沿 x 轴滑向右侧门口并淡出（900ms）；
 * 工位随即变空并写「Blaze 已离开 · D19」。这个人已不在在职名单里，工位不是按钮，点不开员工详情。
 */
function LeavingSeat({ view, className }: { view: SeatView; className: string }) {
  const reduced = useReducedMotion();
  const { seat, name, external, text } = view;
  return (
    <div data-seat={seat.index} data-state="leaving" aria-label={text} className={cx(className, 'items-center border border-rule-strong text-center')}>
      <motion.span
        aria-hidden
        initial={{ opacity: 0.5, x: 0 }}
        animate={reduced ? { opacity: 0 } : { opacity: 0, x: 72 }}
        transition={{ duration: 0.9, ease: 'easeIn' }}
        className="absolute top-2 left-2 flex"
      >
        <Token name={name} external={external} size="seat" />
        <Package aria-hidden size={16} className="absolute -right-1 -bottom-1 rounded-full bg-paper-1 text-ink-2" />
      </motion.span>
      {/* 令牌走完 900ms 再写「Rex 已离开 · D3」，滑出的令牌不压文字。 */}
      <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.9, duration: 0.2 }} className="flex max-w-full flex-col items-center gap-1.5">
        <Package aria-hidden size={16} className="text-ink-2" />
        <span className="max-w-full truncate text-meta text-ink-2">{text}</span>
      </motion.span>
    </div>
  );
}

/** 冲突组合同为倡议者：工位做一次 400ms 抖动 `x: [0, -3, 3, -2, 2, 0]`，每个决策日只抖一次；减弱动效时不抖。 */
function useConflictShake(conflict: boolean, day: number) {
  const reduced = useReducedMotion();
  const [scope, animate] = useAnimate<HTMLButtonElement>();
  const shookOn = useRef<number | null>(null);
  useEffect(() => {
    if (!conflict || reduced || shookOn.current === day || !scope.current) return;
    shookOn.current = day;
    void animate(scope.current, { x: [0, -3, 3, -2, 2, 0] }, { duration: 0.4, ease: 'easeInOut' });
  }, [conflict, day, reduced, animate, scope]);
  return scope;
}

type Box = { x: number; y: number; w: number; h: number };

/**
 * 争论连线（UI 3.9）：当前决策卡上两两倡议者之间一条 SVG 折线，`ink-2` 1.5px；冲突组合 `loss` 2px，中间标「冲突」。
 * 折线只走两行之间 16px 的沟：第 1 行的工位从底边出，第 2 行的从顶边出，横段在沟里分层，不压任何工位里的文字和按钮。
 */
function DebateLines({ grid, snapshot }: { grid: RefObject<HTMLDivElement | null>; snapshot: GameSnapshot }) {
  const { t } = useI18n();
  const { debates, seats } = snapshot.studio;
  const [boxes, setBoxes] = useState<Box[]>([]);
  const indexOf = (staffId: string) => seats.findIndex((seat) => seat.staffId === staffId);
  // 用 useEffect 而不是 useLayoutEffect：子组件的布局副作用先于父元素的 ref 挂上，那时 grid.current 还是空的。
  useEffect(() => {
    const element = grid.current;
    if (!element) return;
    const measure = () =>
      setBoxes([...element.querySelectorAll<HTMLElement>('[data-seat]')].map((seat) => ({ x: seat.offsetLeft, y: seat.offsetTop, w: seat.offsetWidth, h: seat.offsetHeight })));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [grid]);
  const first = boxes[0];
  if (!debates.length || !first) return null;
  const gutter = first.y + first.h;
  const arguing = debates.filter((debate) => [debate.a, debate.b].every((id) => seats[indexOf(id)]?.state === 'arguing'));
  const lines = arguing.flatMap((debate, k) => {
    const ia = indexOf(debate.a);
    const ib = indexOf(debate.b);
    const a = boxes[ia];
    const b = boxes[ib];
    if (!a || !b) return [];
    const offset = (k - (arguing.length - 1) / 2) * 6;
    const edge = (box: Box, index: number) => (index < 4 ? box.y + box.h : box.y);
    const ax = a.x + a.w / 2 + offset;
    const bx = b.x + b.w / 2 + offset;
    const gy = gutter + 4 + 4 * Math.min(k, 2);
    return [{ key: `${debate.a}-${debate.b}`, d: `M${ax} ${edge(a, ia)} V${gy} H${bx} V${edge(b, ib)}`, conflict: debate.conflict, mid: (ax + bx) / 2 }];
  });
  return (
    <>
      <svg aria-hidden data-debates={lines.length} className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
        {lines.map((line) => (
          <motion.path
            key={line.key}
            d={line.d}
            fill="none"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className={line.conflict ? 'stroke-loss' : 'stroke-ink-2'}
            strokeWidth={line.conflict ? 2 : 1.5}
            strokeLinejoin="round"
          />
        ))}
      </svg>
      {lines
        .filter((line) => line.conflict)
        .map((line) => (
          <span
            key={`${line.key}-label`}
            aria-hidden
            data-conflict-label
            className="pointer-events-none absolute flex h-4 -translate-x-1/2 items-center rounded-tag bg-loss-soft px-1 text-meta leading-4 font-medium text-loss"
            style={{ left: line.mid, top: gutter }}
          >
            {t('content.studio.conflict')}
          </span>
        ))}
    </>
  );
}
