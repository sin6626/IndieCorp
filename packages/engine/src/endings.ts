import { onlineStaff } from './effects.ts';
import { isProfitable } from './settle.ts';
import { ENDING_RULES } from './tables.ts';
import type { EndingCode, GameState } from './types.ts';

/** PRD 6.9 的 D30 定级。v1 只结算 A 和「存活未达标」，S 计入 A。 */
export function grade(game: GameState): EndingCode {
  const profitable = isProfitable(game);
  let code: EndingCode = 'C';
  if (profitable && game.mrr >= ENDING_RULES.sMrr && game.nps >= ENDING_RULES.sNps && onlineStaff(game).length >= ENDING_RULES.sOnlineStaff) code = 'S';
  else if (profitable && game.mrr >= ENDING_RULES.aMrr) code = 'A';
  else if (profitable && game.mrr >= ENDING_RULES.bMrr) code = 'B';
  if (game.rules === 'v1') return code === 'S' || code === 'A' ? 'A' : 'survived';
  return code;
}
