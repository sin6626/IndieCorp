import { Button as BaseButton } from '@base-ui/react/button';
import { motion } from 'motion/react';
import { cx } from './cx.ts';
import { spring } from './motion.ts';

const variants = {
  primary:
    'bg-ink-1 text-on-ink not-data-disabled:hover:bg-ink-2 data-disabled:bg-paper-3 data-disabled:text-ink-2',
  secondary:
    'border border-rule-strong bg-paper-1 text-ink-1 not-data-disabled:hover:bg-paper-2 data-disabled:bg-paper-2 data-disabled:text-ink-3',
  ghost: 'text-ink-1 not-data-disabled:hover:bg-paper-2 data-disabled:text-ink-3',
};

export type ButtonProps = Omit<BaseButton.Props, 'className'> & {
  variant?: keyof typeof variants;
  className?: string;
};

export function Button({ variant = 'secondary', className, disabled, ...props }: ButtonProps) {
  return (
    <BaseButton
      {...props}
      disabled={disabled}
      className={cx(
        'inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-control px-4 text-body font-medium whitespace-nowrap transition-surface select-none sm:h-9 data-disabled:cursor-not-allowed',
        variants[variant],
        className,
      )}
      render={<motion.button whileTap={disabled ? undefined : { scale: 0.97 }} transition={spring.press} />}
    />
  );
}
