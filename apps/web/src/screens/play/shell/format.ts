import { formatMoney } from '../../../core/index.ts';

// 盈亏与增量一律带符号（护栏 4）：正数 +，负数用真正的减号 −，零写 ±。
const sign = (value: number) => (value > 0 ? '+' : value < 0 ? '−' : '±');

export function signedMoney(value: number): string {
  const rounded = Math.round(value);
  return `${sign(rounded)}${formatMoney(Math.abs(rounded))}`;
}

export function signedPoints(value: number): string {
  const rounded = Math.round(value);
  return `${sign(rounded)}${Math.abs(rounded)}`;
}

/** 增量的颜色只是辅助，符号才是信息本身。 */
export function deltaTone(value: number): string {
  const rounded = Math.round(value);
  return rounded > 0 ? 'text-profit' : rounded < 0 ? 'text-loss' : 'text-ink-2';
}
