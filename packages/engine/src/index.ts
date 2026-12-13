export const ENGINE_VERSION = '0.1.0';

export { applyAction, createGame, currentDecision, derived, endDay, ending } from './game.ts';
export type { DecisionOptionView, DecisionView, Derived } from './game.ts';
export { replay } from './log.ts';
export { effectDirections } from './effects.ts';
export type { Direction, EffectDirections } from './effects.ts';
export { mulberry32 } from './rng.ts';
export {
  BASE_EVENTS,
  CONFLICTS,
  CRISES,
  FIXED_DECISIONS,
  OFFICIAL_STAFF,
  PRICE_TIERS,
  STAFFING,
  SYNERGIES,
  TOTAL_DAYS,
  stageOf,
} from './tables.ts';
export { EngineError } from './types.ts';
export type * from './types.ts';
