import type { RoleId } from '@indiecorp/engine';
import { BrainCircuit, Briefcase, Code, HeartHandshake, LockOpen, PenTool, Scale, ServerCog, Siren, Sprout, TrendingUp } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { useI18n, useStaffLabels } from '../../../app/runtime.tsx';
import type { Alarm, Celebration, GameSnapshot, Seat } from '../../../core/index.ts';
import { cx } from '../../../ui/cx.ts';
import { spring } from '../../../ui/motion.ts';

/** UI 3.9 的岗位图标；外部员工继承所选岗位的图标。 */
export const ROLE_ICON: Record<RoleId, LucideIcon> = {
  architect: Code,
  designer: PenTool,
  growth: TrendingUp,
  success: HeartHandshake,
  legal: Scale,
  intern: Sprout,
  sales: Briefcase,
  data: BrainCircuit,
  sre: ServerCog,
};

/** 头像令牌：姓名首字母（Sin 提供立绘后替换）。官方员工墨字纸底，外部员工 verified 色。 */
export function Token({ name, external, size }: { name: string; external: boolean; size: 'seat' | 'row' }) {
  return (
    <span
      aria-hidden
      className={cx(
        'grid shrink-0 place-items-center rounded-full font-semibold select-none',
        size === 'seat' ? 'size-12 text-title' : 'size-10 text-emph',
        external ? 'bg-verified-soft text-verified' : 'border border-rule-strong bg-paper-0 text-ink-1',
      )}
    >
      {[...name.trim()][0]?.toUpperCase() ?? '?'}
    </span>
  );
}

export type SeatView = {
  seat: Seat;
  name: string;
  role: RoleId | null;
  external: boolean;
  /** 工位上那一行状态文字（工作中写岗位动词），也是读屏标签的后半句 */
  text: string;
  /** 冲突组合同为倡议者（PRD 7.3） */
  conflict: boolean;
  /** 空工位上最近一个离开的人：「Blaze 已离开 · D19」 */
  left: string | null;
  /** 庆祝的「这一次」（里程碑 + 日终序号）：变了令牌就上跳一次；没有庆祝时为 null */
  hop: string | null;
};

/**
 * 每个工位的展示信息。状态只读 `snapshot.studio`（N26 选择器），这里只把它翻成文字：
 * 必做 5 种与加分 4 种都有专门的写法。失联写「请假 · Ns」：秒数从这名员工最近一次以「uAgent 未响应」失败的请求发出时起算
 * （与团队栏的失联提示同一个起点），已排定恢复时写「已恢复，次日起在线」。
 */
export function useSeatViews(snapshot: GameSnapshot, nowSeconds: number): SeatView[] {
  const { t } = useI18n();
  const labels = useStaffLabels();
  const { state } = snapshot;
  const { celebration } = snapshot.studio;
  const hop = celebration && `${celebration.reason}:${state.history.length}`;
  return snapshot.studio.seats.map((seat) => {
    const employee = seat.staffId ? state.staff.find((item) => item.profile.id === seat.staffId) : undefined;
    const name = seat.staffId ? labels.name(seat.staffId) : '';
    const role = employee?.profile.role ?? null;
    const conflict = seat.state === 'arguing' && (seat.argument?.against.some((item) => item.conflict) ?? false);
    let text = '';
    if (seat.state === 'working') text = role ? t(`content.studio.verbs.${role}`) : t('content.studio.states.working');
    else if (seat.state === 'thinking') text = `${t('content.studio.states.thinking')} · ${waited(seat.waitingSince, nowSeconds)}s`;
    else if (seat.state === 'arguing' && seat.argument)
      text = t('content.studio.argue', { option: seat.argument.option, against: seat.argument.against.map((item) => item.option).join(' / ') });
    else if (seat.state === 'leaving' && seat.lastLeft) text = t('content.studio.left', { name, day: seat.lastLeft.day });
    else if (seat.state === 'low') text = `${t('content.studio.states.low')} · ${t('ui.ultimatum.mood', { mood: Math.round(seat.mood ?? 0) })}`;
    else if (seat.state === 'offline') text = employee?.returnDay != null ? t('content.status.agent.recovered') : offlineText(snapshot, seat.staffId, nowSeconds, t);
    else if (seat.state) text = t(`content.studio.states.${seat.state}`);
    const left = seat.lastLeft && t('content.studio.left', { name: labels.name(seat.lastLeft.staffId), day: seat.lastLeft.day });
    return { seat, name, role, external: employee?.profile.external ?? seat.staffId?.startsWith('agent1q') ?? false, text, conflict, left, hop };
  });
}

function offlineText(snapshot: GameSnapshot, staffId: string | null, nowSeconds: number, t: ReturnType<typeof useI18n>['t']): string {
  const since = snapshot.texts.findLast((entry) => entry.agentId === staffId && entry.status === 'failed' && entry.statusKey === 'agent.unresponsive')?.requestedAt;
  return since ? `${t('content.studio.onLeave')} · ${waited(since, nowSeconds)}s` : t('content.studio.onLeave');
}

const HOP = { y: [0, -6, 0] };

/**
 * 令牌上跳（UI 3.9）：庆祝那天所有令牌一起上跳 6px 一次，不放彩纸。外层按 `hop` 换 key 重挂，所以同一次庆祝只跳一次；
 * 减弱动效时不跳。
 */
export function Hop({ hop, className, children }: { hop: string | null; className?: string; children: ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <motion.span key={hop ?? 'still'} animate={hop && !reduced ? HOP : undefined} transition={{ duration: 0.45, ease: 'easeOut' }} className={cx('relative flex shrink-0', className)}>
      {children}
    </motion.span>
  );
}

/** 思考中已等待的秒数，从等待中最早那个请求的发出时间起算。 */
export function waited(since: string | null, nowSeconds: number): number {
  return since ? Math.max(0, Math.round(nowSeconds - Date.parse(since) / 1000)) : 0;
}

/**
 * 全场景警报横带（UI 3.9）：跑道不超过 5 天 warn，突发危机日 loss。
 * 左侧 `siren` 1.2 秒明暗呼吸，是同屏唯一的循环呼吸元素；减弱动效时静止。
 */
export function AlarmBand({ alarm, compact }: { alarm: Alarm; compact?: boolean }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const text =
    alarm.reason === 'runway'
      ? t('content.studio.alarm.runway', { days: Math.max(0, Math.floor(alarm.runwayDays)) })
      : t('content.studio.alarm.crisis', { title: t(`content.crises.${alarm.crisis}.title`) });
  return (
    <p
      role="status"
      data-alarm={alarm.reason}
      className={cx(
        'flex h-full min-w-0 items-center gap-2 rounded-control font-medium',
        compact ? 'px-1.5 text-meta' : 'px-2 text-small',
        alarm.reason === 'crisis' ? 'bg-loss-soft text-loss' : 'bg-warn-soft text-warn',
      )}
    >
      <motion.span
        animate={reduced ? { opacity: 1 } : { opacity: [1, 0.35, 1] }}
        transition={reduced ? { duration: 0 } : { duration: 1.2, repeat: Infinity, ease: 'easeInOut' }}
        className="flex shrink-0"
      >
        <Siren aria-hidden size={compact ? 14 : 16} />
      </motion.span>
      <span className="truncate">{text}</span>
    </p>
  );
}

/** 没有警报时横带位置写「工作室 · 3/4 工位」，高度与横带相同。 */
export function StudioHeading({ snapshot, compact }: { snapshot: GameSnapshot; compact?: boolean }) {
  const { t } = useI18n();
  return (
    <p className={cx('flex h-full items-center gap-2 text-ink-3', compact ? 'px-0.5 text-meta' : 'px-0.5 text-small')}>
      <span className="font-medium text-ink-2">{t('ui.studio.title')}</span>
      <span aria-hidden>·</span>
      <span>{t('ui.play.seats', { used: snapshot.state.staff.length, cap: snapshot.state.seatCap })}</span>
    </p>
  );
}

/**
 * 庆祝横带（UI 3.9）：工位解锁或 MRR 首次突破 $10,000 的那一天，横带位写里程碑（profit 底 + 图标 + 文字）。
 * 出现时轻轻盖一下（stamp 弹簧，只一次），不放彩纸；同时有警报时让位给警报。减弱动效时直接出现。
 */
export function CelebrationBand({ celebration, compact }: { celebration: Celebration; compact?: boolean }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const Icon = celebration.reason === 'seatUnlock' ? LockOpen : TrendingUp;
  const text = celebration.reason === 'seatUnlock' ? t('content.studio.celebration.seatUnlock', { seats: celebration.seatCap }) : t('content.studio.celebration.mrr');
  return (
    <motion.p
      role="status"
      data-celebration={celebration.reason}
      initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ ...spring.stamp, opacity: { duration: 0.08, ease: 'linear' } }}
      className={cx('flex h-full min-w-0 items-center gap-2 rounded-control bg-profit-soft font-medium text-profit', compact ? 'px-1.5 text-meta' : 'px-2 text-small')}
    >
      <Icon aria-hidden size={compact ? 14 : 16} className="shrink-0" />
      <span className="truncate">{text}</span>
    </motion.p>
  );
}
