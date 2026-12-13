import { hasStaff, onlineStaff } from './effects.ts';
import { draw, uniform } from './rng.ts';
import {
  ABILITIES,
  CONFLICTS,
  CRISIS_RULES,
  ECONOMY,
  ENDING_RULES,
  MOOD,
  PRICE_TIERS,
  RULE_FEATURES,
  STAFFING,
  SYNERGIES,
  TOTAL_DAYS,
  fixedDecisionOn,
  stageOf,
} from './tables.ts';
import type { CrisisId, DailySnapshot, Employee, GameState, ModifierKind, RoleId, StaffId } from './types.ts';

/**
 * 与 CPython 3.12 起的 `sum()` 对浮点数逐位一致（Neumaier 补偿求和）。参考模拟器里每处 `sum()` 都对应这里，
 * N05 对拍才能做到零偏差。
 */
export function pySum(values: readonly number[]): number {
  let total = 0;
  let compensation = 0;
  values.forEach((x, index) => {
    if (index === 0) {
      total = x;
      return;
    }
    const t = total + x;
    compensation += Math.abs(total) >= Math.abs(x) ? total - t + x : x - t + total;
    total = t;
  });
  return compensation !== 0 && Number.isFinite(compensation) ? total + compensation : total;
}

const related = (pairs: readonly (readonly [RoleId, RoleId])[], a: Employee, b: Employee) =>
  pairs.some(([x, y]) => (x === a.profile.role && y === b.profile.role) || (x === b.profile.role && y === a.profile.role));
export const inSynergy = (a: Employee, b: Employee) => related(SYNERGIES, a, b);
export const inConflict = (a: Employee, b: Employee) => related(CONFLICTS, a, b);

export function efficiency(employee: Employee): number {
  return STAFFING.efficiencyBase + (STAFFING.efficiencySlope * employee.mood) / 100;
}

export function dailyBurn(game: GameState): number {
  return pySum(onlineStaff(game).map((employee) => employee.dailyRate)) + ECONOMY.baseOverhead * game.overheadMultiplier;
}

export function dailyIncome(game: GameState): number {
  return (game.mrr * (1 - game.prepaidShare)) / 30;
}

/** 未取整的跑道天数；日支出不大于日收入时为空（界面显示 99+）。 */
export function runwayDays(game: GameState): number | null {
  const net = dailyBurn(game) - dailyIncome(game);
  return net > 0 ? game.cash / net : null;
}

export function isProfitable(game: GameState): boolean {
  return game.mrr / 30 >= dailyBurn(game);
}

export function morale(game: GameState): number {
  return game.staff.length ? Math.round(pySum(game.staff.map((employee) => employee.mood)) / game.staff.length) : 0;
}

function modifierFactor(game: GameState, kind: Exclude<ModifierKind, 'npsTarget'>): number {
  const active = game.modifiers.filter((modifier) => modifier.kind === kind && game.day <= modifier.until);
  const [lo, hi] = kind === 'acquisition' ? ECONOMY.acquisitionClamp : ECONOMY.churnClamp;
  return Math.max(lo, Math.min(hi, 1 + pySum(active.map((modifier) => modifier.value - 1))));
}

export type Failure = 'F1' | 'F2' | 'F3';

/** PRD 6.3 第 1~10 步。返回当天的现金流、第 7 步的服务容量（危机排定要用）和命中的失败条件。 */
export function settleDay(game: GameState): { income: number; burn: number; capacity: number; failure: Failure | null } {
  const features = RULE_FEATURES[game.rules];
  const online = onlineStaff(game);

  // 1. 团队战力：结算只用到增长转化 T_GRO。
  let growthPower = 0;
  for (const employee of online) {
    const boost = features.chemistry && game.staff.some((other) => other !== employee && inSynergy(employee, other)) ? STAFFING.synergyBoost : 1;
    growthPower += employee.profile.attrs.GRO * efficiency(employee) * boost;
  }

  // 2. 随机扰动 r ∈ [0.85, 1.15]。
  const r = 1 + uniform(game, -ECONOMY.noise, ECONOMY.noise);

  // 3~5. 获客、流失、用户与 MRR。
  if (game.price === null || game.newUserPrice === null) {
    game.waitlist += ECONOMY.waitlistRate * growthPower * modifierFactor(game, 'acquisition') * r;
  } else {
    const tier = PRICE_TIERS[game.price];
    const gate = game.price === ECONOMY.premiumGateTier && game.nps < ECONOMY.premiumGateNps ? ECONOMY.premiumGateFactor : 1.0;
    const demand = ECONOMY.demandByStage[stageOf(game.day) - 1] ?? 0;
    const acquired =
      growthPower * ECONOMY.acquisitionRate * demand * (0.5 + game.nps / 100) * modifierFactor(game, 'acquisition') * tier.elasticity * gate * r;
    const referred = game.paidUsers * ECONOMY.referralRate * tier.referral * Math.max(0, (game.nps - ECONOMY.referralPivot) / ECONOMY.referralSpan);
    const churned =
      game.paidUsers *
      (ECONOMY.churnBase + (ECONOMY.churnSlope * Math.max(0, ECONOMY.churnPivot - game.nps)) / ECONOMY.churnPivot) *
      tier.churnFactor *
      modifierFactor(game, 'churn');
    const averagePrice = game.paidUsers !== 0 ? game.mrr / game.paidUsers : game.newUserPrice;
    game.paidUsers += acquired + referred - churned;
    game.mrr = Math.max(0, game.mrr + (acquired + referred) * game.newUserPrice - churned * averagePrice);
  }

  // 6. 日收入按更新后的 MRR 入账。
  const income = dailyIncome(game);
  const burn = dailyBurn(game);
  game.cash += income - burn;

  // 7. 口碑。
  const quality = online.length ? pySum(online.map((e) => ((e.profile.attrs.ENG + e.profile.attrs.UX) / 2) * efficiency(e))) / online.length : 0;
  const capacity = pySum(online.map((e) => ((e.profile.attrs.RES + e.profile.attrs.UX) / 2) * efficiency(e))) * ECONOMY.capacityPerPoint;
  const overload = capacity > 0 ? Math.max(0, game.paidUsers / capacity - 1) : game.paidUsers > 0 ? Infinity : 0;
  const strain = Math.min(ECONOMY.strainCap, overload * ECONOMY.strainSlope) * (hasStaff(game, 'forge') ? ABILITIES.forgeStrain : 1);
  const targetBonus = pySum(game.modifiers.filter((m) => m.kind === 'npsTarget' && game.day <= m.until).map((m) => m.value));
  const target = ECONOMY.npsBase + ECONOMY.npsQuality * quality - strain + targetBonus;
  game.nps = Math.max(0, Math.min(100, game.nps + (target - game.nps) * ECONOMY.npsRate));
  game.lastStrain = strain;

  // 8. 心情（PRD 6.8）。失联员工心情不变。
  const runway = runwayDays(game);
  for (const employee of online) {
    employee.mood += (MOOD.baseline - employee.mood) * MOOD.regression;
    for (const other of game.staff) {
      if (other === employee) continue;
      if (features.chemistry && inSynergy(employee, other)) employee.mood += MOOD.synergy;
      if (features.chemistry && inConflict(employee, other)) employee.mood -= MOOD.conflict;
      if (other.profile.id === 'pip') employee.mood += MOOD.pip;
    }
    if (runway !== null && runway < MOOD.lowRunwayDays) employee.mood -= MOOD.lowRunwayHit;
    employee.mood = Math.max(0, Math.min(100, employee.mood));
  }

  // 9. 工位解锁：同一天跨越多档只加 1 次心情。
  for (const tier of STAFFING.seatTiers) {
    if (game.mrr >= tier.mrr && game.seatCap < tier.seats) {
      game.seatCap = tier.seats;
      for (const employee of online) employee.mood = Math.min(100, employee.mood + MOOD.seatUnlock);
      break;
    }
  }

  // 10. 失败条件。
  const failure: Failure | null = game.cash <= 0 ? 'F1' : game.staff.length === 0 ? 'F2' : game.nps < ENDING_RULES.f3Nps ? 'F3' : null;
  return { income, burn, capacity, failure };
}

/** 第 11 步：v3 起，D30 以前日终心情低于 20 的在线员工按心情从低到高逐个摊牌。 */
export function ultimatumQueue(game: GameState): StaffId[] {
  if (!RULE_FEATURES[game.rules].ultimatums || game.day >= TOTAL_DAYS) return [];
  return onlineStaff(game)
    .filter((employee) => employee.mood < MOOD.ultimatumBelow)
    .sort((a, b) => a.mood - b.mood)
    .map((employee) => employee.profile.id);
}

/** 第 12 步：v3 起排定次日突发危机。`capacity` 是第 7 步算出的服务容量。 */
export function scheduleCrisis(game: GameState, capacity: number): void {
  const tracker = game.crisis;
  const next = game.day + 1;
  if (!RULE_FEATURES[game.rules].crises || tracker.count >= CRISIS_RULES.maxPerGame || next > TOTAL_DAYS || fixedDecisionOn(next)) return;
  if (tracker.lastDay !== null && next - tracker.lastDay < CRISIS_RULES.minGapDays) return;

  const runway = runwayDays(game);
  let crisis: CrisisId | null = null;
  if (runway !== null && runway <= CRISIS_RULES.cashRunwayDays) crisis = 'cashCrunch';
  else if (game.paidUsers > capacity * CRISIS_RULES.outageOverload && draw(game) < CRISIS_RULES.outageChance) crisis = 'outage';
  else if (game.nps < CRISIS_RULES.reviewsNps) crisis = 'reviewStorm';
  else if (hasStaff(game, 'rex') && game.mrr >= CRISIS_RULES.bigDealMrr && !tracker.seen.includes('bigDeal') && draw(game) < CRISIS_RULES.bigDealChance)
    crisis = 'bigDeal';
  if (!crisis) return;
  tracker.scheduled = crisis;
  tracker.count += 1;
  tracker.lastDay = next;
  tracker.seen.push(crisis);
}

/**
 * 当日净现金流以账本累计值为锚：`(当日现金 - $4,000) - 之前各天净现金流从左到右之和`。
 * 数学上等于当天现金减前一天现金；这样写使逐天从左到右累加恰好等于当天现金减 $4,000，不残留浮点误差。
 */
export function takeSnapshot(game: GameState, income: number, burn: number): DailySnapshot {
  let recorded = 0;
  for (const snapshot of game.history) recorded += snapshot.netCashFlow;
  return {
    day: game.day,
    stage: stageOf(game.day),
    cash: game.cash,
    mrr: game.mrr,
    nps: game.nps,
    morale: morale(game),
    headcount: game.staff.length,
    onlineHeadcount: onlineStaff(game).length,
    paidUsers: game.paidUsers,
    dailyIncome: income,
    dailyBurn: burn,
    netCashFlow: game.cash - ECONOMY.startingCash - recorded,
    runwayDays: runwayDays(game),
    profitable: isProfitable(game),
  };
}
