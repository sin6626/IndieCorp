import { Button as BaseButton } from '@base-ui/react/button';
import type { LucideIcon } from 'lucide-react';
import { cx } from './cx.ts';

export type IconButtonProps = Omit<BaseButton.Props, 'className' | 'children' | 'aria-label'> & {
  icon: LucideIcon;
  label: string;
  className?: string;
};

// 高频控件：只做 120ms 颜色变化，不缩放。label 写进 aria-label，换图标时一起换。
export function IconButton({ icon: Icon, label, className, ...props }: IconButtonProps) {
  return (
    <BaseButton
      {...props}
      aria-label={label}
      className={cx(
        'inline-grid size-10 shrink-0 place-items-center rounded-control text-ink-1 transition-surface sm:size-8 not-data-disabled:hover:bg-paper-2 aria-pressed:bg-paper-2 data-disabled:cursor-not-allowed data-disabled:text-ink-3',
        className,
      )}
    >
      <Icon size={20} />
    </BaseButton>
  );
}
