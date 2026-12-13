/**
 * 30 天曲线的纯函数：游戏内 SVG 与 v4 战报卡 Canvas（`new Path2D(toPath(...))`）共用，不依赖 DOM。
 *
 * 点用单位坐标：x、y 都在 0~1，y 向上；`toPath` 负责翻转成屏幕坐标。
 */

export type Point = readonly [x: number, y: number];

export const TOTAL_DAYS = 30;

const round = (value: number) => Math.round(value * 100) / 100;

/** 单位坐标折线 → SVG path，`w × h` 是绘制区域的像素尺寸。 */
export function toPath(points: readonly Point[], w: number, h: number): string {
  return points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${round(x * w)} ${round((1 - y) * h)}`).join('');
}

/** 第 day 天（1~30）在横轴上的位置：第 1 天在最左，第 30 天在最右。 */
export function dayX(day: number): number {
  return (day - 1) / (TOTAL_DAYS - 1);
}

/** 数值在 [min, max] 里的位置；区间退化时放在中线。 */
export function valueY(value: number, [min, max]: readonly [number, number]): number {
  return max === min ? 0.5 : (value - min) / (max - min);
}
