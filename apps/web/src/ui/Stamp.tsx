import type { LucideIcon } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import type { ReactNode } from 'react';
import { cx } from './cx.ts';
import { spring } from './motion.ts';

const tones = {
  accent: 'border-accent text-accent',
  verified: 'border-verified text-verified',
  profit: 'border-profit text-profit',
  loss: 'border-loss text-loss',
  ink: 'border-ink-1 text-ink-1',
  muted: 'border-ink-3 text-ink-3',
};

export type StampProps = {
  tone?: keyof typeof tones;
  icon?: LucideIcon;
  size?: 'label' | 'grade';
  children: ReactNode;
};

// 盖章：scale 1.35 → 1、rotate -12° → -6°，透明度单独 80ms 线性（UI 3.7 stamp）。
// 减少动态效果时从终态起步，只淡入。重新挂载即重新盖章。
export function Stamp({ tone = 'accent', icon: Icon, size = 'label', children }: StampProps) {
  const reduced = useReducedMotion();
  return (
    <motion.span
      initial={reduced ? { scale: 1, rotate: -6, opacity: 0 } : { scale: 1.35, rotate: -12, opacity: 0 }}
      animate={{ scale: 1, rotate: -6, opacity: 1 }}
      transition={{ ...spring.stamp, opacity: { duration: 0.08, ease: 'linear' } }}
      className={cx(
        'inline-flex items-center gap-1 rounded-control border-2 font-semibold whitespace-nowrap select-none',
        size === 'grade' ? 'px-4 text-stamp' : 'px-2 py-0.5 text-small',
        tones[tone],
      )}
    >
      {Icon && <Icon aria-hidden size={16} />}
      {children}
    </motion.span>
  );
}
