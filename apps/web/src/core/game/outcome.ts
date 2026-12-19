/**
 * 拍板后的即时回执（v2，回应 Merry Shipmas 选手反馈「选完要等资产生成才知道影响」）。
 *
 * 决策的效果在拍板那一步就由引擎结算完，这里把同一次操作前后的引擎状态直接相减。
 * v7 起之后每次日终再量一次（回应「D4 选了口碑 ▲，D7 还是 55」）：口碑每天向团队质量决定的目标回落 25%，
 * 选择的涨幅会被之后几天的日终吃掉，回执把两段分开写。
 * 只存在控制器内存里：不进存档、不写操作日志，不影响重放和榜单校验。
 */

import { derived } from '@indiecorp/engine';
import type { DailySnapshot, DecisionView, GameState, OptionId, StaffId } from '@indiecorp/engine';
import { executorOf } from './agentFlows.ts';

export interface MoodDelta {
  readonly staffId: StaffId;
  readonly delta: number;
}

/** 团队士气是全员心情均值，引擎取整后的值 */
export interface Metrics {
  readonly cash: number;
  readonly mrr: number;
  readonly nps: number;
  readonly morale: number;
}

export interface DecisionOutcome {
  /** 拍板前的决策卡：日期、来源（固定决策或危机）、选项和倡议者，标题按决策卡的方式取 */
  readonly decision: DecisionView;
  readonly day: number;
  readonly optionId: OptionId;
  /** 以下都是拍板后减拍板前，没有取整 */
  readonly cashDelta: number;
  readonly mrrDelta: number;
  readonly npsDelta: number;
  /** 团队士气（全员心情均值，引擎取整后的值）的变化 */
  readonly moraleDelta: number;
  /** 拍板后会让执行人生成一份知识库资产；没有在线员工时为 false，等有人上线再发 */
  readonly generatingAsset: boolean;
  /** 心情有变化的在职员工，按入职顺序；被裁的人不在里面 */
  readonly moodDeltas: readonly MoodDelta[];
  /** 这次拍板新挂上的持续效果（获客、流失倍率和口碑目标），从当天生效到 `until`（含）；即时数值里看不到它们 */
  readonly modifiers: GameState['modifiers'];
  /** 协商裁员裁掉的员工 */
  readonly laidOff: StaffId | null;
  /** 拍板刚结算完的指标，之后的变化从这里量起 */
  readonly afterChoice: Metrics;
  /** 拍板之后过了几次日终：拍板当天日终前为 0，下一张决策卡出现后不再增加（D4 拍板、D7 出卡时为 3） */
  readonly betweenDays: number;
  /**
   * 最近一次日终快照减 afterChoice：这几次日终结算加上期间雇人、私聊、摊牌带来的变化。
   * 上面的即时变化加上它，就是拍板前到最近一次日终的总变化。
   */
  readonly betweenDaysDeltas: Metrics;
}

const metricsOf = (state: GameState): Metrics => ({ cash: state.cash, mrr: state.mrr, nps: state.nps, morale: derived(state).morale });

export function decisionOutcome(before: GameState, after: GameState, decision: DecisionView, optionId: OptionId): DecisionOutcome {
  const moodBefore = new Map(before.staff.map((employee) => [employee.profile.id, employee.mood]));
  const moodDeltas = after.staff.flatMap((employee) => {
    const previous = moodBefore.get(employee.profile.id);
    return previous === undefined || employee.mood === previous ? [] : [{ staffId: employee.profile.id, delta: employee.mood - previous }];
  });
  const remaining = new Set(after.staff.map((employee) => employee.profile.id));
  const option = decision.options.find((item) => item.id === optionId);
  const afterChoice = metricsOf(after);
  return {
    decision,
    day: decision.day,
    optionId,
    cashDelta: after.cash - before.cash,
    mrrDelta: after.mrr - before.mrr,
    npsDelta: after.nps - before.nps,
    moraleDelta: derived(after).morale - derived(before).morale,
    generatingAsset: option !== undefined && executorOf(after, option) !== null,
    moodDeltas,
    modifiers: after.modifiers.slice(before.modifiers.length),
    laidOff: before.staff.find((employee) => !remaining.has(employee.profile.id))?.profile.id ?? null,
    afterChoice,
    betweenDays: 0,
    betweenDaysDeltas: { cash: 0, mrr: 0, nps: 0, morale: 0 },
  };
}

/** 拍板之后的一次日终：快照必须是拍板当天或之后的。 */
export function afterDayEnd(outcome: DecisionOutcome, snapshot: DailySnapshot): DecisionOutcome {
  const base = outcome.afterChoice;
  return {
    ...outcome,
    betweenDays: snapshot.day - outcome.day + 1,
    betweenDaysDeltas: { cash: snapshot.cash - base.cash, mrr: snapshot.mrr - base.mrr, nps: snapshot.nps - base.nps, morale: snapshot.morale - base.morale },
  };
}
