import { Toggle } from '@base-ui/react/toggle';
import { ToggleGroup } from '@base-ui/react/toggle-group';
import type { ReactNode } from 'react';

export type SegmentedOption<V extends string> = { value: V; label: ReactNode; ariaLabel?: string };

export type SegmentedToggleProps<V extends string> = {
  label: string;
  value: V;
  onValueChange: (value: V) => void;
  options: readonly SegmentedOption<V>[];
  itemWidth?: number;
};

// 单选、不可取消。itemWidth 用于 1×/2× 这类必须固定宽度的锚定控件（UI 3.6）。
// 每段用 ::before 上下各延伸 4px 盖住底座内边距：窄屏看起来 32px 高，触控区 40px（UI 3.5），布局不变。
export function SegmentedToggle<V extends string>({ label, value, onValueChange, options, itemWidth }: SegmentedToggleProps<V>) {
  return (
    <ToggleGroup
      aria-label={label}
      value={[value]}
      onValueChange={(next) => {
        const hit = options.find((option) => option.value === next[0]);
        if (hit) onValueChange(hit.value);
      }}
      className="inline-flex shrink-0 gap-1 rounded-control bg-paper-2 p-1"
    >
      {options.map((option) => (
        <Toggle
          key={option.value}
          value={option.value}
          aria-label={option.ariaLabel}
          style={itemWidth ? { width: itemWidth } : undefined}
          className="relative h-8 rounded-tag px-2 text-small whitespace-nowrap text-ink-2 transition-surface select-none before:absolute before:inset-x-0 before:-inset-y-1 before:content-[''] hover:text-ink-1 data-pressed:bg-paper-1 data-pressed:font-medium data-pressed:text-ink-1 data-pressed:shadow-pop sm:h-6"
        >
          {option.label}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}
