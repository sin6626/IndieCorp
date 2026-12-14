import type { RoleId } from '@indiecorp/engine';
import { BrainCircuit, Briefcase, Code, HeartHandshake, PenTool, Scale, ServerCog, Siren, Sprout, TrendingUp } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useI18n, useStaffLabels } from '../../../app/runtime.tsx';
import type { Alarm, GameSnapshot, Seat } from '../../../core/index.ts';
import { cx } from '../../../ui/cx.ts';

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
};

/**
 * 每个工位的展示信息。状态只读 `snapshot.studio`（N26 选择器），这里只把它翻成文字：
 * 必做 5 种各有专门的写法；加分 4 种（低落、庆祝、入职、失联）在 N29 之前只写状态名。
 */
export function useSeatViews(snapshot: GameSnapshot, nowSeconds: number): SeatView[] {
  const { t } = useI18n();
  const labels = useStaffLabels();
  const { state } = snapshot;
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
    else if (seat.state) text = t(`content.studio.states.${seat.state}`);
    const left = seat.lastLeft && t('content.studio.left', { name: labels.name(seat.lastLeft.staffId), day: seat.lastLeft.day });
    return { seat, name, role, external: employee?.profile.external ?? seat.staffId?.startsWith('agent1q') ?? false, text, conflict, left };
  });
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
