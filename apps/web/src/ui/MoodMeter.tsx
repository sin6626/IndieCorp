import { Meter } from '@base-ui/react/meter';
import { TriangleAlert } from 'lucide-react';
import { cx } from './cx.ts';

const LOW_MOOD = 35;

export type MoodMeterProps = { label: string; value: number; lowLabel: string };

// 心情 0~100。低于 35 同时换 warn 色和警示图标，不只靠颜色（TS 6 护栏 4）。
// 不用 Meter.Indicator：它改 width，这里用 scaleX，只动 transform（护栏 12）。
export function MoodMeter({ label, value, lowLabel }: MoodMeterProps) {
  const low = value < LOW_MOOD;
  const shown = Math.round(value);
  return (
    <Meter.Root
      value={value}
      getAriaValueText={() => (low ? `${shown} ${lowLabel}` : String(shown))}
      className="grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1"
    >
      <Meter.Label className="truncate text-meta text-ink-3">{label}</Meter.Label>
      <span className={cx('inline-flex min-w-[3ch] items-center justify-end gap-1 text-meta', low ? 'text-warn' : 'text-ink-2')}>
        {low && <TriangleAlert aria-hidden className="text-warn-mark" size={16} />}
        {shown}
      </span>
      <Meter.Track className="col-span-2 h-1 overflow-hidden rounded-full bg-paper-3">
        <div
          className={cx('h-full origin-left transition-transform duration-600 ease-ledger', low ? 'bg-warn-mark' : 'bg-ink-2')}
          style={{ transform: `scaleX(${value / 100})` }}
        />
      </Meter.Track>
    </Meter.Root>
  );
}
