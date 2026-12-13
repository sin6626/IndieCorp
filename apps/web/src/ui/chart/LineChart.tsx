import { dayX, toPath, TOTAL_DAYS, valueY } from './path.ts';
import type { Point } from './path.ts';

const W = 320;
const H = 152;
const TOP = 16;
const BOTTOM = 20;
const PLOT_H = H - TOP - BOTTOM;

export type DayValue = { day: number; value: number };

export type LineChartProps = {
  /** 读屏用的一句话概述。 */
  label: string;
  points: readonly DayValue[];
  domain: readonly [number, number];
  /** MRR 用账本蓝 2px，其余用 ink-2 1.5px（UI 3.4 图表配色）。 */
  tone: 'accent' | 'ink';
  /** 盈亏线：`ink-3` 1px 虚线，右端写标注。 */
  guide?: { value: number; label: string } | undefined;
  /** 域跨过 0 时画零线。 */
  zero?: boolean;
  /** 图上唯一的高亮点（MRR 越过盈亏线那天）。 */
  mark?: DayValue | undefined;
  empty: string;
};

const y = (value: number, domain: readonly [number, number]) => TOP + (1 - valueY(value, domain)) * PLOT_H;

// 30 天横轴固定，已过的天数从左往右画；纵轴范围由调用方给，切换指标时线条不跳到别处。
export function LineChart({ label, points, domain, tone, guide, zero, mark, empty }: LineChartProps) {
  const unit: Point[] = points.map((point) => [dayX(point.day), valueY(point.value, domain)]);
  return (
    <figure className="relative">
      <svg role="img" aria-label={label} viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full overflow-visible">
        {zero && domain[0] < 0 && domain[1] > 0 && (
          <line x1={0} x2={W} y1={y(0, domain)} y2={y(0, domain)} className="stroke-rule-strong" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        )}
        {guide && (
          <line
            x1={0}
            x2={W}
            y1={y(guide.value, domain)}
            y2={y(guide.value, domain)}
            className="stroke-ink-3"
            strokeWidth={1}
            strokeDasharray="4 4"
            vectorEffect="non-scaling-stroke"
          />
        )}
        {unit.length > 0 && (
          <path
            d={toPath(unit, W, PLOT_H)}
            transform={`translate(0 ${TOP})`}
            fill="none"
            className={tone === 'accent' ? 'stroke-accent' : 'stroke-ink-2'}
            strokeWidth={tone === 'accent' ? 2 : 1.5}
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        )}
        {mark && <circle cx={dayX(mark.day) * W} cy={y(mark.value, domain)} r={4} className="fill-accent stroke-paper-1" strokeWidth={2} />}
        {/* 标注画在曲线之后，纸色描边垫底：曲线穿过标注时文字仍然清楚。 */}
        {guide && (
          <text x={W} y={y(guide.value, domain) - 4} textAnchor="end" paintOrder="stroke" strokeWidth={4} strokeLinejoin="round" className="fill-ink-3 stroke-paper-0 text-meta">
            {guide.label}
          </text>
        )}
        <text x={0} y={H - 4} className="fill-ink-3 font-mono text-meta">
          D1
        </text>
        <text x={W} y={H - 4} textAnchor="end" className="fill-ink-3 font-mono text-meta">
          D{TOTAL_DAYS}
        </text>
      </svg>
      {unit.length === 0 && (
        <figcaption className="absolute inset-0 grid place-items-center px-4 text-center text-small text-ink-2">{empty}</figcaption>
      )}
    </figure>
  );
}
