import type { Transition } from 'motion/react';

// UI 方案 3.7 的五个弹簧 Token。金额数字用 figure，bounce 为 0，不回弹。
export const spring = {
  press: { type: 'spring', visualDuration: 0.12, bounce: 0 },
  enter: { type: 'spring', visualDuration: 0.36, bounce: 0.12 },
  figure: { type: 'spring', visualDuration: 0.6, bounce: 0 },
  stamp: { type: 'spring', visualDuration: 0.28, bounce: 0.4 },
  unlock: { type: 'spring', visualDuration: 0.3, bounce: 0.3 },
} satisfies Record<string, Transition>;
