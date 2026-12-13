import { TriangleAlert } from 'lucide-react';
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'motion/react';
import { useEffect, useRef, type ReactNode } from 'react';
import { useI18n } from '../../../app/runtime.tsx';
import { formatMoney } from '../../../core/index.ts';
import type { GameSnapshot, Speed } from '../../../core/index.ts';
import { cx } from '../../../ui/cx.ts';
import { spring } from '../../../ui/motion.ts';
import { deltaTone, signedMoney, signedPoints } from './format.ts';

/** 跑道 ≤ 7 天进入现金告急（UI 3.8）。 */
const RUNWAY_WARN_DAYS = 7;

type Cell = { key: string; label: string; value: number; money: boolean; delta: number | undefined; sub?: ReactNode };

/**
 * 4 项指标条（UI 3.6）：CSS Grid 等分列，数值容器至少 9ch、等宽数字；数值用 figure 弹簧滚动、不回弹。
 * 标签右侧是上一次日终的增量（带符号），保留到下一次结算。
 */
export function MetricBar({ snapshot }: { snapshot: GameSnapshot }) {
  const { t } = useI18n();
  const { state, derived, clock } = snapshot;
  const last = state.history.at(-1);
  const prev = state.history.at(-2);
  const runway = derived.runwayDays;
  const cells: Cell[] = [
    {
      key: 'cash',
      label: t('content.export.cash'),
      value: state.cash,
      money: true,
      delta: last?.netCashFlow,
      sub:
        runway === null ? (
          <span className="text-ink-2">{t('ui.play.runwayEndless')}</span>
        ) : (
          <span className={cx('inline-flex items-center gap-1', runway <= RUNWAY_WARN_DAYS ? 'text-warn' : 'text-ink-2')}>
            {runway <= RUNWAY_WARN_DAYS && <TriangleAlert aria-hidden size={12} className="shrink-0 text-warn-mark" />}
            {t('ui.play.runway', { days: Math.floor(runway) })}
          </span>
        ),
    },
    {
      key: 'mrr',
      label: t('content.export.mrr'),
      value: state.mrr,
      money: true,
      delta: last && last.mrr - (prev?.mrr ?? 0),
      sub: derived.profitable ? (
        <span className="text-profit">{t('content.ledger.profitable')} ▲</span>
      ) : (
        <span className="text-ink-2">{t('content.ledger.notProfitable')}</span>
      ),
    },
    { key: 'reputation', label: t('content.export.reputation'), value: state.nps, money: false, delta: last && prev && last.nps - prev.nps },
    { key: 'morale', label: t('content.export.morale'), value: derived.morale, money: false, delta: last && prev && last.morale - prev.morale },
  ];
  const everProfitable = derived.profitable || state.history.some((day) => day.profitable);

  return (
    <>
      {cells.map((cell) => (
        <div key={cell.key} data-metric={cell.key} className="relative flex min-w-0 flex-col py-2 md:py-3">
          {/* 三行都定高：中日韩的行高比拉丁大，切语言时数值不上下挪动。 */}
          <div className="flex h-5 items-center justify-between gap-1">
            <span className="truncate text-meta text-ink-3">{cell.label}</span>
            {cell.delta !== undefined && (
              <span className={cx('shrink-0 text-meta', deltaTone(cell.delta))}>{cell.money ? signedMoney(cell.delta) : signedPoints(cell.delta)}</span>
            )}
          </div>
          <Figure value={cell.value} money={cell.money} speed={clock.speed} />
          <div className="flex h-5 items-center truncate text-meta">{cell.sub}</div>
          {cell.key === 'mrr' && <FirstProfitLine shown={everProfitable} />}
        </div>
      ))}
    </>
  );
}

/** 日收入、日支出、付费用户、私聊剩余：宽屏放在指标条第 5 列，窄屏放在正文顶部。 */
export function SecondaryMetrics({ snapshot }: { snapshot: GameSnapshot }) {
  const { t } = useI18n();
  const { derived } = snapshot;
  const items: [string, string, string?][] = [
    [t('content.export.dailyIncome'), formatMoney(Math.round(derived.dailyIncome))],
    [t('content.export.dailyBurn'), formatMoney(Math.round(derived.dailyBurn))],
    [t('content.export.paidUsers'), String(Math.round(derived.paidUsers))],
    [t('content.vault.privateChat'), `${derived.chatsLeft}/3`, 'min-w-[3ch]'],
  ];
  return (
    <dl className="grid grid-cols-4 gap-x-2 sm:gap-x-6 lg:grid-cols-2 lg:gap-y-1">
      {items.map(([label, value, width]) => (
        <div key={label} className="flex min-w-0 flex-col sm:flex-row sm:items-baseline sm:justify-between sm:gap-2">
          <dt className="truncate text-meta text-ink-3">{label}</dt>
          <dd className={cx('text-small font-medium text-ink-1', width)}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

// 金额不回弹（bounce 0）；2× 时缩到 0.4 秒；减弱动效时直接跳到终值。
function Figure({ value, money, speed }: { value: number; money: boolean; speed: Speed }) {
  const reduced = useReducedMotion();
  const amount = useMotionValue(value);
  const text = useTransform(amount, (latest) => (money ? formatMoney(Math.round(latest)) : String(Math.round(latest))));
  useEffect(() => {
    if (reduced) {
      amount.jump(value);
      return;
    }
    const controls = animate(amount, value, speed === 2 ? { ...spring.figure, visualDuration: 0.4 } : spring.figure);
    return () => controls.stop();
  }, [amount, value, reduced, speed]);
  return <motion.span className="min-w-[9ch] text-emph/6 font-medium text-ink-1 sm:text-title/8 md:text-figure/9">{text}</motion.span>;
}

// 首次盈利：MRR 格下方 1px profit 线从左划出，一局一次；进页面时已经盈利过的直接画好。
// 减弱动效时直接画好（Motion 跳过缩放动画但会停在 initial 的 scaleX 0）。
function FirstProfitLine({ shown }: { shown: boolean }) {
  const shownAtMount = useRef(shown);
  const reduced = useReducedMotion();
  if (reduced) return shown ? <div aria-hidden className="absolute inset-x-0 bottom-0 h-px bg-profit" /> : null;
  return (
    <motion.div
      aria-hidden
      className="absolute inset-x-0 bottom-0 h-px origin-left bg-profit"
      initial={shownAtMount.current ? false : { scaleX: 0 }}
      animate={{ scaleX: shown ? 1 : 0 }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
    />
  );
}
