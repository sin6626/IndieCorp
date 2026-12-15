/**
 * 拍板后的即时回执（v2，回应 Merry Shipmas 选手反馈「选完要等资产生成才知道影响」）。
 *
 * 决策的效果在拍板那一步就由引擎结算完，这里把同一次操作前后的引擎状态直接相减。
 * 只存在控制器内存里：不进存档、不写操作日志，不影响重放和榜单校验。
 */

import { derived } from '@indiecorp/engine';
import type { DecisionView, GameState, OptionId, StaffId } from '@indiecorp/engine';
import { executorOf } from './agentFlows.ts';

export interface MoodDelta {
  readonly staffId: StaffId;
  readonly delta: number;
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
}

export function decisionOutcome(before: GameState, after: GameState, decision: DecisionView, optionId: OptionId): DecisionOutcome {
  const moodBefore = new Map(before.staff.map((employee) => [employee.profile.id, employee.mood]));
  const moodDeltas = after.staff.flatMap((employee) => {
    const previous = moodBefore.get(employee.profile.id);
    return previous === undefined || employee.mood === previous ? [] : [{ staffId: employee.profile.id, delta: employee.mood - previous }];
  });
  const remaining = new Set(after.staff.map((employee) => employee.profile.id));
  const option = decision.options.find((item) => item.id === optionId);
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
  };
}
