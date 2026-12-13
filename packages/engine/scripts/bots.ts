/**
 * PRD 6.10 的机器人策略，逐个移植自 tools/reference-sim/sim_b.py 与 grief.py。
 * 机器人只通过引擎的公开规则行动：雇佣前检查现金不少于签约费（PRD 6.7），不选不可用的选项。
 */
import { findEmployee } from '../src/effects.ts';
import { createGame, currentDecision, step } from '../src/game.ts';
import type { DecisionView } from '../src/game.ts';
import { mulberry32 } from '../src/rng.ts';
import { dailyBurn, dailyIncome, isProfitable, runwayDays } from '../src/settle.ts';
import { OFFICIAL_STAFF, optionsOf, stageOf } from '../src/tables.ts';
import type { Action, Effect, Employee, GameState, OptionId, PriceTier, Rules, StaffId, StaffProfile, UltimatumChoice } from '../src/types.ts';

export const DEFAULT_TEAM = ['mira', 'blaze'] as const;

/** 机器人自己的随机数，接口对应 Python random.Random 用到的几个方法。 */
export class BotRng {
  private state: number;
  constructor(seed: number) {
    this.state = seed >>> 0;
  }
  random(): number {
    const { value, next } = mulberry32(this.state);
    this.state = next;
    return value;
  }
  uniform(lo: number, hi: number): number {
    return lo + (hi - lo) * this.random();
  }
  randrange(n: number): number {
    return Math.floor(this.random() * n);
  }
  choice<T>(items: readonly T[]): T {
    return items[this.randrange(items.length)]!;
  }
}

export interface Bot {
  choose(game: GameState, view: DecisionView): OptionId;
  manage(game: GameState, act: (action: Action) => void): void;
  ultimatum(game: GameState, id: StaffId): UltimatumChoice;
}

/** 与 Python `max(items, key=...)` 相同：按顺序逐个求值，返回第一个最大值。 */
function argmax<T>(items: readonly T[], score: (item: T, index: number) => number): T {
  let best = items[0] as T;
  let bestScore = -Infinity;
  items.forEach((item, index) => {
    const value = score(item, index);
    if (value > bestScore) [best, bestScore] = [item, value];
  });
  return best;
}

const effectOf = <K extends Effect['kind']>(view: DecisionView, index: number, kind: K) =>
  optionsOf(view.source)[index]!.effects.find((effect): effect is Extract<Effect, { kind: K }> => effect.kind === kind);

/** 选项打分后取最高分；不可用的选项不参与。 */
function pick(view: DecisionView, score: (index: number) => number): OptionId {
  const enabled = view.options.map((_, index) => index).filter((index) => !view.options[index]!.disabled);
  return view.options[argmax(enabled, score)]!.id;
}

/** 定价日按固定偏好排序，其余决策日打分。 */
function pricingOr(view: DecisionView, preference: Record<PriceTier, number>, score: (index: number) => number): OptionId {
  return pick(view, (index) => {
    const price = effectOf(view, index, 'price');
    return price ? preference[price.tier] : score(index);
  });
}

const hireable = (game: GameState) =>
  OFFICIAL_STAFF.filter((profile) => !findEmployee(game, profile.id) && !game.departed.includes(profile.id));
const runway = (game: GameState) => runwayDays(game) ?? Infinity;
const lowestMood = (game: GameState): Employee | undefined => argmax(game.staff, (employee) => -employee.mood);
const value = ({ attrs, dailyRate }: StaffProfile) => (attrs.GRO * 1.6 + attrs.UX + attrs.ENG * 0.8 + attrs.RES * 0.6) / Math.sqrt(dailyRate);

/** 雇佣前按 PRD 6.7 检查空工位和签约费；不满足就不雇。 */
function tryHire(game: GameState, act: (action: Action) => void, profile: StaffProfile): boolean {
  if (game.staff.length >= game.seatCap || game.cash < profile.dailyRate) return false;
  act({ type: 'hire', staffId: profile.id });
  return true;
}

/** Python Base：只拍板，不扩招；摊牌时先调解，用过再看跑道决定提价留人或放手。 */
abstract class BaseBot implements Bot {
  protected readonly rng: BotRng;
  constructor(rng: BotRng) {
    this.rng = rng;
  }
  abstract choose(game: GameState, view: DecisionView): OptionId;
  manage(_game: GameState, _act: (action: Action) => void): void {}
  ultimatum(game: GameState, id: StaffId): UltimatumChoice {
    if (!game.mediated.includes(id)) return 'mediate';
    return runway(game) > 10 ? 'raise' : 'release';
  }
}

/** 理性：选倡议系数最高的选项，跑道少于 10 天时避开花钱的选项；雇性价比最高且雇完跑道不少于 10 天的员工；每阶段私聊心情最低的员工。 */
export class Sensible extends BaseBot {
  choose(game: GameState, view: DecisionView): OptionId {
    const days = runway(game);
    return pick(view, (index) => {
      const option = view.options[index]!;
      const speaker = option.speaker === null ? undefined : findEmployee(game, option.speaker);
      let score = speaker ? speaker.profile.attrs[option.lead] : 3;
      if (option.cashCost > 0 && days < 10) score -= 4;
      if (effectOf(view, index, 'layoff') || effectOf(view, index, 'wageCut')) score -= 3;
      return score + this.rng.uniform(-1.5, 1.5);
    });
  }

  override manage(game: GameState, act: (action: Action) => void): void {
    while (game.staff.length < game.seatCap) {
      const pool = hireable(game);
      if (!pool.length) break;
      const candidate = argmax(pool, (profile) => value(profile) + this.rng.uniform(-0.3, 0.3));
      const net = dailyBurn(game) + candidate.dailyRate - dailyIncome(game);
      if (net > 0 && (game.cash - candidate.dailyRate) / net < 10) break;
      if (!tryHire(game, act, candidate)) break;
    }
    const low = lowestMood(game);
    const stage = stageOf(game.day) - 1;
    if (low && (game.chatsUsed[stage] ?? 0) < 3 && low.mood < 50) act({ type: 'chatAnswered', staffId: low.profile.id });
  }
}

/** 保守：从不扩招；定价选 $29；其余选现金花费最小、口碑加分最多的选项。 */
export class Passive extends BaseBot {
  choose(_game: GameState, view: DecisionView): OptionId {
    return pricingOr(view, { 29: 3, 9: 1, 79: 2 }, (index) => -view.options[index]!.cashCost + (effectOf(view, index, 'nps')?.delta ?? 0) * 10 + this.rng.random());
  }
}

/** 鲁莽：定价 $9，总选最花钱、获客最猛的选项，有空工位就雇最贵的员工。 */
export class Reckless extends BaseBot {
  choose(_game: GameState, view: DecisionView): OptionId {
    return pricingOr(view, { 29: 2, 9: 3, 79: 1 }, (index) => {
      const growth = effectOf(view, index, 'acquisition')?.m ?? 1;
      return view.options[index]!.cashCost + (growth - 1) * 1700 + this.rng.random();
    });
  }
  override manage(game: GameState, act: (action: Action) => void): void {
    while (game.staff.length < game.seatCap) {
      const pool = hireable(game);
      if (!pool.length || !tryHire(game, act, argmax(pool, (profile) => profile.dailyRate))) break;
    }
  }
  override ultimatum(): UltimatumChoice {
    return 'raise';
  }
}

/** 随机：每个决策等概率；有空工位时以 50% 概率随机雇人；人事摊牌随机处理。 */
export class Random extends BaseBot {
  choose(_game: GameState, view: DecisionView): OptionId {
    return this.rng.choice(view.options.filter((option) => !option.disabled)).id;
  }
  override manage(game: GameState, act: (action: Action) => void): void {
    while (game.staff.length < game.seatCap && this.rng.random() < 0.5) {
      const pool = hireable(game);
      if (!pool.length || !tryHire(game, act, this.rng.choice(pool))) break;
    }
  }
  override ultimatum(game: GameState, id: StaffId): UltimatumChoice {
    const roll = this.rng.randrange(3);
    if (roll === 0) return 'raise';
    return roll === 1 && !game.mediated.includes(id) ? 'mediate' : 'release';
  }
}

/** 懒散压口碑（grief.py）：定价 $9，不扩招，选口碑最差、流失最差、获客最猛的选项。 */
export class LazyGrief extends BaseBot {
  choose(_game: GameState, view: DecisionView): OptionId {
    return pricingOr(view, { 9: 3, 29: 1, 79: 0 }, (index) => {
      let score = -(effectOf(view, index, 'nps')?.delta ?? 0) - 2 * (effectOf(view, index, 'npsTarget')?.delta ?? 0);
      if ((effectOf(view, index, 'churn')?.m ?? 1) > 1) score += 5;
      const growth = effectOf(view, index, 'acquisition');
      if (growth) score += 30 * (growth.m - 1);
      return score + this.rng.random();
    });
  }
  override ultimatum(): UltimatumChoice {
    return 'raise';
  }
}

/** 前瞻：每个选项用理性策略往后推演 4 局，按终局得分选。 */
export class Expert extends Sensible {
  override choose(game: GameState, view: DecisionView): OptionId {
    return pick(view, (index) => {
      let total = 0;
      for (let rollout = 0; rollout < 4; rollout++) {
        const future = JSON.parse(JSON.stringify(game)) as GameState;
        future.rng = Math.floor(this.rng.random() * 2 ** 32);
        decide(future, view, view.options[index]!.id);
        const end = play(future, new Sensible(new BotRng(rollout)));
        const ending = end.ending!;
        total += ending.code.startsWith('F')
          ? -20000 + ending.day * 500
          : end.mrr + (isProfitable(end) ? 3000 : 0) + 0.3 * Math.min(end.cash, 1500);
      }
      return total;
    });
  }
}

function decide(game: GameState, view: DecisionView, option: OptionId): void {
  step(game, { type: view.source.kind === 'fixed' ? 'decide' : 'decideCrisis', option });
  // 协商裁员与模拟器一致：裁心情最低的员工。
  if (game.decision?.chosen) step(game, { type: 'layoff', staffId: lowestMood(game)!.profile.id });
}

/** 从当前状态把对局打到结束。在传入的状态上原地推进，不逐步克隆。 */
export function play(game: GameState, bot: Bot): GameState {
  const act = (action: Action) => step(game, action);
  while (game.phase !== 'over') {
    if (game.phase === 'decision') {
      const view = currentDecision(game)!;
      decide(game, view, bot.choose(game, view));
    } else if (game.phase === 'ultimatum') {
      const id = game.ultimatumQueue[0]!;
      act({ type: 'ultimatum', staffId: id, choice: bot.ultimatum(game, id) });
    } else {
      bot.manage(game, act);
      act({ type: 'endDay' });
    }
  }
  return game;
}

export function playNew(seed: number, rules: Rules, bot: Bot, team: readonly string[] = DEFAULT_TEAM): GameState {
  const game = createGame(seed, rules);
  for (const staffId of team) step(game, { type: 'hire', staffId });
  return play(game, bot);
}

export const STRATEGIES = {
  random: (seed: number) => new Random(new BotRng(seed * 7 + 1)),
  passive: (seed: number) => new Passive(new BotRng(seed * 7 + 1)),
  sensible: (seed: number) => new Sensible(new BotRng(seed * 7 + 1)),
  reckless: (seed: number) => new Reckless(new BotRng(seed * 7 + 1)),
  expert: (seed: number) => new Expert(new BotRng(seed * 7 + 1)),
  grief: (seed: number) => new LazyGrief(new BotRng(seed)),
} satisfies Record<string, (seed: number) => Bot>;
export type Strategy = keyof typeof STRATEGIES;
