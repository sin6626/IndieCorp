import { FIXED_DECISIONS, TOTAL_DAYS } from '@indiecorp/engine';
import { useEffect, useRef } from 'react';
import type { GameController, GameSnapshot } from '../../../core/index.ts';
import { cx } from '../../../ui/cx.ts';

const DAYS_PER_STAGE = 6;
const STAGES = Array.from({ length: TOTAL_DAYS / DAYS_PER_STAGE }, (_, i) => i + 1);
const DECISION_DAYS = new Set(FIXED_DECISIONS.map((decision) => decision.day));

/**
 * 30 格日历账本条（UI 3.3）：5 个阶段每组 6 格，组间缝 8px、格间缝 2px。
 * 今天格子的填充每帧读 `controller.clock.progress()`，也就是触发日终的同一个时钟；暂停时进度不变，填充自然停住。
 * 过去的格子底部刻 2px 当日净现金流正负线；关键决策日顶部有 4px 缺口，突发危机日的缺口用 warn-mark。
 * `thin` 是 390 宽的 4px 细条：只有条本身，没有编号和缺口。
 */
export function LedgerStrip({ controller, snapshot, thin = false }: { controller: GameController; snapshot: GameSnapshot; thin?: boolean }) {
  const { state, clock, ending } = snapshot;
  const today = ending ? null : state.day;
  const net = new Map(state.history.map((day) => [day.day, day.netCashFlow]));
  const crisisDays = new Set(state.log.flatMap((entry) => (entry.type === 'decideCrisis' ? [entry.day] : [])));
  const fill = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = fill.current;
    if (!element) return;
    const paint = () => {
      element.style.transform = `scaleX(${controller.clock.progress()})`;
    };
    paint();
    if (clock.paused) return;
    let frame = requestAnimationFrame(function loop() {
      paint();
      frame = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(frame);
  }, [controller, clock, today]);

  return (
    <div aria-hidden className="@container flex min-w-0 flex-1 items-end gap-2">
      {STAGES.map((stage) => (
        <div key={stage} className="flex min-w-0 flex-1 gap-0.5">
          {Array.from({ length: DAYS_PER_STAGE }, (_, i) => {
            const day = (stage - 1) * DAYS_PER_STAGE + i + 1;
            const flow = net.get(day);
            const past = flow !== undefined;
            return (
              <div key={day} data-day={day} className="flex min-w-0 flex-1 flex-col gap-0.5">
                {!thin && (
                  <span className={cx('hidden font-mono text-[10px] leading-[10px] @min-[472px]:block', day === today ? 'font-medium text-ink-1' : 'text-ink-3')}>
                    {day}
                  </span>
                )}
                <div className={cx('relative overflow-hidden rounded-tag', thin ? 'h-1' : 'h-3', past ? 'bg-paper-3' : 'bg-paper-2')}>
                  {day === today && <div ref={fill} data-today className="absolute inset-0 origin-left bg-accent" style={{ transform: 'scaleX(0)' }} />}
                  {past && <div className={cx('absolute inset-x-0 bottom-0 h-0.5', flow > 0 ? 'bg-profit' : flow < 0 ? 'bg-loss' : 'bg-rule-strong')} />}
                  {!thin && (DECISION_DAYS.has(day) || crisisDays.has(day)) && (
                    <div className={cx('absolute top-0 left-1/2 size-1 -translate-x-1/2', crisisDays.has(day) ? 'bg-warn-mark' : 'bg-paper-0')} />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
