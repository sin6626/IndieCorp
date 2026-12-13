import type {
  Attr,
  CrisisId,
  DecisionOption,
  DecisionSource,
  Effect,
  FixedEventId,
  OfficialStaffId,
  OptionId,
  PriceTier,
  RoleId,
  Rules,
  StaffProfile,
} from './types.ts';

export const TOTAL_DAYS = 30;
export const DAYS_PER_STAGE = 6;

export const ECONOMY = {
  startingCash: 4000,
  startingNps: 50,
  baseOverhead: 20,
  /** 下标为阶段减 1（PRD 5.1）。 */
  demandByStage: [0, 1.0, 1.1, 1.2, 1.25],
  noise: 0.15,
  waitlistRate: 3.0,
  acquisitionRate: 0.3,
  referralRate: 0.02,
  referralPivot: 40,
  referralSpan: 60,
  premiumGateTier: 79,
  premiumGateNps: 45,
  premiumGateFactor: 0.6,
  churnBase: 0.003,
  churnSlope: 0.02,
  churnPivot: 55,
  capacityPerPoint: 22,
  strainCap: 40,
  strainSlope: 25,
  npsBase: 20,
  npsQuality: 7,
  npsRate: 0.25,
  acquisitionClamp: [0.5, 1.6],
  churnClamp: [0.4, 2.0],
  prepaidCap: 0.9,
  annualMonths: 12,
  annualDiscount: 0.8,
  annualMrrCut: 0.2,
} as const;

/** PRD 6.4 员工特殊能力的倍率；Pip 的心情加成见 `MOOD.pip`。 */
export const ABILITIES = {
  forgeNegativeNps: 0.5,
  forgeStrain: 0.5,
  rexMrr: 1.5,
  lexBaseEvent: 0.5,
} as const;

export const PRICE_TIERS: Readonly<Record<PriceTier, { elasticity: number; churnFactor: number; conversion: number; referral: number }>> = {
  9: { elasticity: 3.1, churnFactor: 1.4, conversion: 0.22, referral: 1.15 },
  29: { elasticity: 1.0, churnFactor: 1.0, conversion: 0.08, referral: 1.0 },
  79: { elasticity: 0.35, churnFactor: 0.7, conversion: 0.024, referral: 0.8 },
};

export const ATTRS: readonly Attr[] = ['ENG', 'UX', 'GRO', 'RES'];

export const STAFFING = {
  startingSeats: 2,
  /** 效率 `eff = 0.6 + 0.4 × 心情 / 100`（PRD 6.2）。 */
  efficiencyBase: 0.6,
  efficiencySlope: 0.4,
  /** 从高到低检查，日终 MRR 不低于门槛即升到对应工位上限（PRD 6.7）。 */
  seatTiers: [
    { mrr: 6000, seats: 8 },
    { mrr: 3000, seats: 6 },
    { mrr: 1000, seats: 4 },
  ],
  severanceDays: 3,
  chatsPerStage: 3,
  maxSpeakers: 3,
  scaleDivisor: 7,
  scaleMin: 0.5,
  scaleMax: 1.3,
  noSpeakerScale: 0.6,
  synergyBoost: 1.03,
} as const;

export const MOOD = {
  hired: 70,
  baseline: 62,
  regression: 0.06,
  synergy: 0.5,
  conflict: 1.5,
  pip: 0.6,
  lowRunwayDays: 7,
  lowRunwayHit: 2,
  chosenSpeaker: 6,
  rejectedSpeaker: 7,
  conflictRejectedSpeaker: 11,
  chatAnswered: 3,
  seatUnlock: 8,
  fired: 8,
  released: 5,
  mediate: 20,
  raiseRate: 1.3,
  raisedMood: 70,
  ultimatumBelow: 20,
  warningBelow: 35,
} as const;

export const ENDING_RULES = {
  f3Nps: 10,
  sMrr: 13000,
  sNps: 55,
  sOnlineStaff: 6,
  aMrr: 10000,
  bMrr: 3000,
} as const;

export const CRISIS_RULES = {
  maxPerGame: 2,
  minGapDays: 3,
  cashRunwayDays: 5,
  outageOverload: 1.3,
  outageChance: 0.35,
  outageShock: -8,
  reviewsNps: 30,
  bigDealMrr: 3000,
  bigDealChance: 0.25,
} as const;

/** v1、v2 关闭化学反应、突发危机和人事摊牌；解雇与外部员工从 v2 开始。 */
export const RULE_FEATURES: Readonly<Record<Rules, { chemistry: boolean; crises: boolean; ultimatums: boolean; firing: boolean; externals: boolean }>> = {
  v1: { chemistry: false, crises: false, ultimatums: false, firing: false, externals: false },
  v2: { chemistry: false, crises: false, ultimatums: false, firing: true, externals: true },
  v3: { chemistry: true, crises: true, ultimatums: true, firing: true, externals: true },
};

const official = (id: OfficialStaffId, role: RoleId, ENG: number, UX: number, GRO: number, RES: number, dailyRate: number): StaffProfile => ({
  id,
  role,
  attrs: { ENG, UX, GRO, RES },
  dailyRate,
  external: false,
});

/** PRD 7.2，顺序即人才市场顺序。 */
export const OFFICIAL_STAFF: readonly StaffProfile[] = [
  official('atlas', 'architect', 9, 5, 2, 6, 40),
  official('mira', 'designer', 4, 9, 4, 4, 38),
  official('blaze', 'growth', 2, 4, 9, 5, 42),
  official('juno', 'success', 2, 7, 5, 8, 27),
  official('lex', 'legal', 3, 3, 2, 9, 27),
  official('pip', 'intern', 4, 4, 4, 3, 14),
  official('rex', 'sales', 2, 3, 9, 6, 50),
  official('nova', 'data', 8, 5, 6, 4, 54),
  official('forge', 'sre', 7, 2, 2, 9, 32),
];

export function officialProfile(id: string): StaffProfile | undefined {
  return OFFICIAL_STAFF.find((profile) => profile.id === id);
}

/** PRD 7.3，按岗位定义。 */
export const CONFLICTS: readonly (readonly [RoleId, RoleId])[] = [
  ['architect', 'growth'],
  ['growth', 'legal'],
  ['sales', 'success'],
  ['data', 'legal'],
  ['designer', 'sales'],
];
export const SYNERGIES: readonly (readonly [RoleId, RoleId])[] = [
  ['architect', 'sre'],
  ['designer', 'success'],
  ['growth', 'data'],
  ['success', 'intern'],
];

const cash = (amount: number): Effect => ({ kind: 'cash', amount });
const cashTimesMrr = (k: number): Effect => ({ kind: 'cashTimesMrr', k });
const nps = (delta: number): Effect => ({ kind: 'nps', delta });
const npsTarget = (delta: number, days: number): Effect => ({ kind: 'npsTarget', delta, days });
const acquisition = (m: number, days: number): Effect => ({ kind: 'acquisition', m, days });
const churn = (m: number, days: number): Effect => ({ kind: 'churn', m, days });
const waitlist = (count: number): Effect => ({ kind: 'waitlist', count });
const paidUsers = (count: number): Effect => ({ kind: 'paidUsers', count });
const mrr = (amount: number): Effect => ({ kind: 'mrr', amount });
const price = (tier: PriceTier): Effect => ({ kind: 'price', tier });
const priceRaise = (m: number): Effect => ({ kind: 'priceRaise', m });
const annualPrepay = (p: number): Effect => ({ kind: 'annualPrepay', p });
const mood = (delta: number): Effect => ({ kind: 'mood', delta });
const overhead = (m: number): Effect => ({ kind: 'overhead', m });
const wageCut = (m: number): Effect => ({ kind: 'wageCut', m });
const layoff: Effect = { kind: 'layoff' };

type Options = readonly [DecisionOption, DecisionOption, DecisionOption];
const options = (a: [Attr, ...Effect[]], b: [Attr, ...Effect[]], c: [Attr, ...Effect[]]): Options => {
  const option = (id: OptionId, [lead, ...effects]: [Attr, ...Effect[]]): DecisionOption => ({ id, lead, effects });
  return [option('A', a), option('B', b), option('C', c)];
};

/** PRD 6.5，效果按表格书写顺序执行。 */
export const FIXED_DECISIONS: readonly { readonly day: number; readonly event: FixedEventId; readonly options: Options }[] = [
  { day: 1, event: 'positioning', options: options(['UX', nps(10), churn(0.8, 30)], ['GRO', waitlist(80), nps(-3)], ['ENG', nps(5), npsTarget(3, 30)]) },
  { day: 4, event: 'launch', options: options(['GRO', cash(-130), waitlist(80), mood(-3)], ['UX', waitlist(60), nps(5)], ['ENG', waitlist(30), npsTarget(6, 14)]) },
  { day: 7, event: 'pricing', options: options(['GRO', price(9)], ['UX', price(29)], ['ENG', price(79)]) },
  { day: 10, event: 'complaints', options: options(['UX', nps(8), mood(-2)], ['GRO', cashTimesMrr(-0.1), churn(0.6, 8)], ['ENG', npsTarget(6, 10), churn(0.85, 10)]) },
  { day: 13, event: 'landing', options: options(['UX', acquisition(1.2, 18)], ['GRO', cash(-500), acquisition(1.5, 6)], ['ENG', churn(0.8, 18), acquisition(1.05, 18)]) },
  { day: 16, event: 'growthPlay', options: options(['GRO', cash(-330), paidUsers(25)], ['UX', cash(-100), acquisition(1.5, 14)], ['RES', mrr(900)]) },
  {
    day: 19,
    event: 'competitor',
    options: options(['GRO', cash(-270), churn(0.5, 8)], ['ENG', npsTarget(5, 12), mood(-5), acquisition(1.05, 12)], ['UX', churn(0.7, 12), nps(3)]),
  },
  {
    day: 22,
    event: 'scaleCrisis',
    options: options(['RES', nps(8), mood(-6), cash(-100)], ['UX', cashTimesMrr(-0.07), churn(0.5, 8)], ['GRO', acquisition(1.15, 8), churn(1.3, 8)]),
  },
  { day: 25, event: 'sprint', options: options(['GRO', annualPrepay(0.04)], ['UX', priceRaise(1.3)], ['ENG', acquisition(1.3, 6), mood(-8)]) },
  { day: 28, event: 'finale', options: options(['GRO', cash(-330), acquisition(1.5, 3)], ['UX', churn(0.6, 3), nps(5)], ['RES', overhead(0.5), mood(-4)]) },
];

/** 基础事件冲击，在当天决策之前结算，不乘倡议系数；Lex 在职时减半。 */
export const BASE_EVENTS: Readonly<Partial<Record<number, readonly Effect[]>>> = {
  19: [churn(1.4, 6), acquisition(0.85, 6)],
  22: [nps(-10)],
};

/** PRD 6.6，顺序即触发条件的检查顺序。 */
export const CRISES: Readonly<Record<CrisisId, Options>> = {
  cashCrunch: options(['GRO', annualPrepay(0.06)], ['RES', wageCut(0.8), mood(-15)], ['ENG', layoff]),
  outage: options(['ENG', cash(-200), nps(6)], ['UX', cashTimesMrr(-0.07), churn(0.6, 6)], ['RES', nps(3), mood(-4)]),
  reviewStorm: options(['UX', nps(10)], ['ENG', npsTarget(8, 8)], ['GRO', acquisition(1.1, 6), nps(-5)]),
  bigDeal: options(['GRO', mrr(400), mood(-6), npsTarget(-6, 10)], ['UX', nps(4)], ['RES', mrr(200)]),
};

export function fixedDecisionOn(day: number) {
  return FIXED_DECISIONS.find((decision) => decision.day === day);
}

export function optionsOf(source: DecisionSource): Options {
  if (source.kind === 'crisis') return CRISES[source.crisis];
  const fixed = FIXED_DECISIONS.find((decision) => decision.event === source.event);
  if (!fixed) throw new Error(`未知决策事件 ${source.event}`);
  return fixed.options;
}

export function stageOf(day: number): number {
  return Math.floor((day - 1) / DAYS_PER_STAGE) + 1;
}
