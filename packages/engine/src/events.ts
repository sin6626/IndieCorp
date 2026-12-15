/**
 * v4 动态事件抽牌：D4~D28 的 8 个决策日，从「本局还没出现过、在这一天的阶段窗口里、条件满足」的事件卡里加权抽一张。
 *
 * - 员工专属事件要求对应岗位有人在职，经营态势分支要求指标满足条件；这两类的权重远高于经典核心事件。
 * - 抽牌用种子和日期派生的独立 mulberry32 流，不消耗对局的 rng：v4 的每日扰动和危机排定与 v3 一样，
 *   网页按当前状态就能预判下一张决策卡（预取），到那天指标变了就以真实抽牌为准。
 * - 抽牌结果只取决于种子、日期和当天开始时的状态，重放必然一致。
 */

import { morale } from './settle.ts';
import { mulberry32 } from './rng.ts';
import { EVENT_POOL, EVENT_WEIGHTS, fixedDecisionOn } from './tables.ts';
import type { EventCard, EventCondition } from './tables.ts';
import type { Effect, EventId, GameState } from './types.ts';

/** 定价之前不能结算的效果：抽到就会出错，所以 D7 定价之前不抽带这些效果的事件。 */
const PRICED: ReadonlySet<Effect['kind']> = new Set(['mrr', 'paidUsers', 'priceRaise', 'price']);

/** 第 `day` 天抽牌用的随机数，[0, 1)。 */
export function eventRoll(seed: number, day: number): number {
  return mulberry32((seed ^ Math.imul(day, 0x9e3779b1)) >>> 0).value;
}

function metric(game: GameState, condition: EventCondition): number {
  switch (condition.metric) {
    case 'mrr':
      return game.mrr;
    case 'cash':
      return game.cash;
    case 'nps':
      return game.nps;
    case 'morale':
      return morale(game);
    case 'headcount':
      return game.staff.length;
  }
}

const met = (game: GameState, condition: EventCondition) => {
  const value = metric(game, condition);
  return (condition.min === undefined || value >= condition.min) && (condition.below === undefined || value < condition.below);
};

const needsPrice = (card: EventCard) => card.options.some((option) => option.effects.some((effect) => PRICED.has(effect.kind)));

/** 这一天可以抽到的事件卡，按事件池顺序。 */
export function eventCandidates(game: GameState, day: number): EventCard[] {
  const drawn = game.drawnEvents ?? [];
  const usable = (card: EventCard) => !drawn.includes(card.event) && !(game.price === null && needsPrice(card));
  const fits = (card: EventCard) =>
    usable(card) &&
    card.window[0] <= day &&
    day <= card.window[1] &&
    (card.triggerRole === null || game.staff.some((employee) => employee.profile.role === card.triggerRole)) &&
    card.when.every((condition) => met(game, condition));
  const inWindow = EVENT_POOL.filter(fits);
  // 兜底：窗口里一张都没有时，在还没出现过的经典核心事件里抽。
  return inWindow.length ? inWindow : EVENT_POOL.filter((card) => card.category === 'core' && usable(card));
}

/** 第 `day` 天的动态事件。事件池抽空时退回经典事件（8 个动态日、8 张经典核心事件，实际不会发生）。 */
export function drawEvent(game: GameState, day: number): EventId {
  const candidates = eventCandidates(game, day);
  const total = candidates.reduce((sum, card) => sum + EVENT_WEIGHTS[card.category], 0);
  let roll = eventRoll(game.seed, day) * total;
  for (const card of candidates) {
    roll -= EVENT_WEIGHTS[card.category];
    if (roll < 0) return card.event;
  }
  return candidates.at(-1)?.event ?? fixedDecisionOn(day)!.event;
}
