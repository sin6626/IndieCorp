import { dayX, toPath, TOTAL_DAYS, valueY } from './path.ts';
import type { Point } from './path.ts';

/** 绘图区的 viewBox 宽高；实际显示时横向拉伸到容器宽度、高度固定，线宽靠 non-scaling-stroke 保持。 */
const W = 320;
const H = 144;

export type DayValue = { day: number; value: number };

export type LineChartProps = {
  /** 读屏用的一句话概述。 */
  label: string;
  points: readonly DayValue[];
  domain: readonly [number, number];
  /** MRR 用账本蓝 2px，其余用 ink-2 1.5px（UI 3.4 图表配色）。 */
  tone: 'accent' | 'ink';
  /** 盈亏线：`ink-3` 1px 虚线，标注写在图上方右侧的图例行。 */
  guide?: { value: number; label: string } | undefined;
  /** 域跨过 0 时画零线。 */
  zero?: boolean;
  /** 图上唯一的高亮点（MRR 越过盈亏线那天）。 */
  mark?: DayValue | undefined;
  empty: string;
};

const top = (value: number, domain: readonly [number, number]) => `${(1 - valueY(value, domain)) * 100}%`;

// 30 天横轴固定，已过的天数从左往右画；纵轴范围由调用方给，切换指标时线条不跳到别处。
// 文字和高亮点用 HTML：图表随容器变宽时，它们仍是 12px 和正圆。
export function LineChart({ label, points, domain, tone, guide, zero, mark, empty }: LineChartProps) {
  const unit: Point[] = points.map((point) => [dayX(point.day), valueY(point.value, domain)]);
  const y = (value: number) => (1 - valueY(value, domain)) * H;
  return (
    <figure role="img" aria-label={label} className="flex flex-col gap-1">
      <div aria-hidden className="flex h-5 items-center justify-end gap-2 text-meta text-ink-3">
        {guide && (
          <>
            <span className="w-4 border-t border-dashed border-ink-3" />
            {guide.label}
          </>
        )}
      </div>
      <div className="relative h-36">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden className="absolute inset-0 h-full w-full overflow-visible">
          {zero && domain[0] < 0 && domain[1] > 0 && (
            <line x1={0} x2={W} y1={y(0)} y2={y(0)} className="stroke-rule-strong" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          )}
          {guide && (
            <line x1={0} x2={W} y1={y(guide.value)} y2={y(guide.value)} className="stroke-ink-3" strokeWidth={1} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
          )}
          {unit.length > 0 && (
            <path
              d={toPath(unit, W, H)}
              fill="none"
              className={tone === 'accent' ? 'stroke-accent' : 'stroke-ink-2'}
              strokeWidth={tone === 'accent' ? 2 : 1.5}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
        {unit.length === 0 && <figcaption className="absolute inset-0 grid place-items-center px-4 text-center text-small text-ink-2">{empty}</figcaption>}
        {/* 高亮点最后画，压在线上。 */}
        {mark && (
          <span
            aria-hidden
            className="absolute size-3 -translate-1/2 rounded-full border-2 border-paper-0 bg-accent"
            style={{ left: `${dayX(mark.day) * 100}%`, top: top(mark.value, domain) }}
          />
        )}
      </div>
      <div aria-hidden className="flex justify-between font-mono text-meta text-ink-3">
        <span>D1</span>
        <span>D{TOTAL_DAYS}</span>
      </div>
    </figure>
  );
}
