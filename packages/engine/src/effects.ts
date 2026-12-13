import { ABILITIES, ECONOMY, MOOD, PRICE_TIERS, STAFFING } from './tables.ts';
import type { Effect, Employee, GameState, ModifierKind, StaffId } from './types.ts';

export function findEmployee(game: GameState, id: StaffId): Employee | undefined {
  return game.staff.find((employee) => employee.profile.id === id);
}

/** 特殊能力只看是否在职。 */
export function hasStaff(game: GameState, id: StaffId): boolean {
  return findEmployee(game, id) !== undefined;
}

/** 失联的外部员工视为请假：不计战力、日费率，心情不变（PRD 11.4）。 */
export function onlineStaff(game: GameState): Employee[] {
  return game.staff.filter((employee) => !employee.offline);
}

function addModifier(game: GameState, kind: ModifierKind, value: number, days: number): void {
  game.modifiers.push({ kind, value, until: game.day + days - 1 });
}

function pricing(game: GameState): { price: number; newUserPrice: number } {
  if (game.price === null || game.newUserPrice === null) throw new Error('定价之前不能执行按单价结算的效果');
  return { price: game.price, newUserPrice: game.newUserPrice };
}

/** 员工离开：解雇时付遣散费，协商裁员和放手不付；其余在线员工心情按 `moodHit` 下降，不截断。 */
export function removeEmployee(game: GameState, id: StaffId, severance: boolean, moodHit: number): void {
  const index = game.staff.findIndex((employee) => employee.profile.id === id);
  if (index < 0) throw new Error(`${id} 不在职`);
  const [employee] = game.staff.splice(index, 1) as [Employee];
  if (severance) game.cash -= STAFFING.severanceDays * employee.dailyRate;
  game.departed.push(id);
  for (const other of onlineStaff(game)) other.mood -= moodHit;
}

/**
 * PRD 6.4：正向的口碑、口碑目标、候补、付费用户、MRR、年付回款、候补转化率、涨价幅度、
 * 获客修正的 `m - 1`（m > 1）和流失修正的 `1 - m`（m < 1）乘倡议系数；现金、心情和负向效果不乘。
 */
export function applyEffects(game: GameState, effects: readonly Effect[], scale: number, layoffTarget: StaffId | null = null): void {
  const boost = (value: number) => (value > 0 ? value * scale : value);
  for (const effect of effects) {
    switch (effect.kind) {
      case 'cash':
        game.cash += effect.amount;
        break;
      case 'cashTimesMrr':
        game.cash += effect.k * game.mrr;
        break;
      case 'nps': {
        const delta = effect.delta > 0 ? boost(effect.delta) : effect.delta * (hasStaff(game, 'forge') ? ABILITIES.forgeNegativeNps : 1);
        game.nps = Math.max(0, Math.min(100, game.nps + delta));
        break;
      }
      case 'npsTarget':
        addModifier(game, 'npsTarget', boost(effect.delta), effect.days);
        break;
      case 'acquisition':
        addModifier(game, 'acquisition', 1 + boost(effect.m - 1), effect.days);
        break;
      case 'churn':
        addModifier(game, 'churn', effect.m < 1 ? 1 - (1 - effect.m) * scale : effect.m, effect.days);
        break;
      case 'waitlist':
        game.waitlist += boost(effect.count);
        break;
      case 'paidUsers': {
        const users = boost(effect.count);
        game.paidUsers += users;
        game.mrr += users * pricing(game).newUserPrice;
        break;
      }
      case 'mrr': {
        const amount = boost(effect.amount) * (hasStaff(game, 'rex') ? ABILITIES.rexMrr : 1);
        game.mrr += amount;
        game.paidUsers += amount / pricing(game).newUserPrice;
        break;
      }
      case 'price': {
        game.price = effect.tier;
        game.newUserPrice = effect.tier;
        const users = game.waitlist * PRICE_TIERS[effect.tier].conversion * scale;
        game.paidUsers += users;
        game.mrr += users * effect.tier;
        break;
      }
      case 'priceRaise':
        game.newUserPrice = pricing(game).price * (1 + (effect.m - 1) * scale);
        break;
      case 'annualPrepay': {
        const p = effect.p * scale;
        game.cash += game.mrr * ECONOMY.annualMonths * ECONOMY.annualDiscount * p;
        game.mrr *= 1 - ECONOMY.annualMrrCut * p;
        game.prepaidShare = Math.min(ECONOMY.prepaidCap, game.prepaidShare + p);
        break;
      }
      case 'mood':
        for (const employee of onlineStaff(game)) employee.mood = Math.max(0, Math.min(100, employee.mood + effect.delta));
        break;
      case 'overhead':
        game.overheadMultiplier = effect.m;
        break;
      case 'wageCut':
        for (const employee of game.staff) employee.dailyRate *= effect.m;
        break;
      case 'layoff':
        if (layoffTarget === null) throw new Error('协商裁员缺少裁员对象');
        removeEmployee(game, layoffTarget, false, MOOD.fired);
        break;
    }
  }
}

/** Lex 在职时 D19、D22 基础事件减半：倍率减半 `m - 1`，口碑冲击直接减半。 */
export function halvedForLex(effect: Effect): Effect {
  switch (effect.kind) {
    case 'acquisition':
    case 'churn':
      return { ...effect, m: 1 + (effect.m - 1) * ABILITIES.lexBaseEvent };
    case 'nps':
      return { ...effect, delta: effect.delta * ABILITIES.lexBaseEvent };
    default:
      return effect;
  }
}

/** 选项的现金花费，正数为支出（决策卡显示准确金额）。 */
export function cashCost(game: GameState, effects: readonly Effect[]): number {
  let cost = 0;
  for (const effect of effects) {
    if (effect.kind === 'cash') cost -= effect.amount;
    if (effect.kind === 'cashTimesMrr') cost -= effect.k * game.mrr;
  }
  return cost;
}

export type Direction = 'up' | 'down' | 'none';
export interface EffectDirections {
  nps: Direction;
  acquisition: Direction;
  churn: Direction;
  mood: Direction;
}

/** 单个效果影响的方向；`null` 表示不在 4 个方向标签之内（现金、定价、年付、开销等）。 */
export function directionOf(effect: Effect): [keyof EffectDirections, Direction] | null {
  const sign = (value: number): Direction => (value > 0 ? 'up' : 'down');
  switch (effect.kind) {
    case 'nps':
    case 'npsTarget':
      return ['nps', sign(effect.delta)];
    case 'acquisition':
      return ['acquisition', sign(effect.m - 1)];
    case 'waitlist':
    case 'paidUsers':
      return ['acquisition', sign(effect.count)];
    case 'mrr':
      return ['acquisition', sign(effect.amount)];
    case 'churn':
      return ['churn', sign(effect.m - 1)];
    case 'mood':
      return ['mood', sign(effect.delta)];
    case 'layoff':
      return ['mood', 'down'];
    default:
      return null;
  }
}

/** 决策卡的效果方向标签（R18），文字放界面的 `ui` 命名空间。 */
export function effectDirections(effects: readonly Effect[]): EffectDirections {
  const directions: EffectDirections = { nps: 'none', acquisition: 'none', churn: 'none', mood: 'none' };
  for (const effect of effects) {
    const found = directionOf(effect);
    if (found) directions[found[0]] = found[1];
  }
  return directions;
}
