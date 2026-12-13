/** mulberry32 单步：输入 uint32 状态，返回 [0, 1) 的随机数和下一个状态。N05 的 Python 实现逐位照此移植。 */
export function mulberry32(state: number): { value: number; next: number } {
  const next = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(next ^ (next >>> 15), 1 | next);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return { value: ((t ^ (t >>> 14)) >>> 0) / 4294967296, next: next >>> 0 };
}

/** 从对局状态里取下一个随机数并推进状态。 */
export function draw(game: { rng: number }): number {
  const { value, next } = mulberry32(game.rng);
  game.rng = next;
  return value;
}

/** 与 Python `random.uniform(lo, hi)` 同一公式：`lo + (hi - lo) * random()`。 */
export function uniform(game: { rng: number }, lo: number, hi: number): number {
  return lo + (hi - lo) * draw(game);
}

export function isSeed(seed: number): boolean {
  return Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff;
}
