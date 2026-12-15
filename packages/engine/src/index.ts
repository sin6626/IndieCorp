export const ENGINE_VERSION = '0.1.0';

export { applyAction, chemistryPairs, createGame, currentDecision, currentUltimatum, derived, endDay, ending, previewDecision } from './game.ts';
export type { ChemistryPair, DecisionOptionView, DecisionView, Derived, UltimatumView } from './game.ts';
export { replay } from './log.ts';
export { effectDirections } from './effects.ts';
export type { Direction, EffectDirections } from './effects.ts';
export { mulberry32 } from './rng.ts';
export {
  BASE_EVENTS,
  CONFLICTS,
  CRISES,
  DYNAMIC_DAYS,
  EVENT_POOL,
  FIXED_DECISIONS,
  MOOD,
  OFFICIAL_STAFF,
  PRICE_TIERS,
  RULE_FEATURES,
  STAFFING,
  SYNERGIES,
  TOTAL_DAYS,
  stageOf,
} from './tables.ts';
export { eventCandidates, eventRoll } from './events.ts';
export type { EventCard, EventCondition, EventMetric } from './tables.ts';
export { EngineError } from './types.ts';
export type * from './types.ts';
