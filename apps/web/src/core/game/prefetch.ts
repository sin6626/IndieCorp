/**
 * PRD 8.2 立场预取的纯函数部分：在职名单签名、下一个固定决策日、按引擎规则推算那天的倡议者、单局请求额度。
 * 预取本身（发请求、到达决策日时复用或作废）在 agentFlows.ts。
 */

import { FIXED_DECISIONS, previewDecision } from '@indiecorp/engine';
import type { DecisionView, GameState } from '@indiecorp/engine';

/** 单局请求上限（PRD 8.2，会话响应的 limits.requestsPerSession） */
export const SESSION_REQUEST_LIMIT = 120;
/** 预取之后至少还要留给私聊、危机、资产、离职信和复盘的请求数 */
export const PREFETCH_RESERVE = 25;

/** 在职名单签名：按入职顺序的 id 加在线或失联。雇佣、解雇、离职、失联、恢复都会让它变。 */
export function rosterSignature(state: GameState): string {
  return state.staff.map((employee) => `${employee.profile.id}:${employee.offline ? 'off' : 'on'}`).join(',');
}

/** 今天之后的下一个固定决策日，没有了为 null。 */
export function nextFixedDay(day: number): number | null {
  return FIXED_DECISIONS.find((decision) => decision.day > day)?.day ?? null;
}

/**
 * 按当前状态推算第 `day` 天（关键决策日）的决策卡：事件和倡议者都由引擎自己的规则算（`previewDecision`），原状态不变。
 * v4 的事件按此刻的指标抽，到那天指标跨过门槛、或中途招人解雇时，真实决策卡可能不同：到达决策日时核对事件和每个选项的倡议者，
 * 不一致的不复用。
 */
export function upcomingDecision(state: GameState, day: number): DecisionView | null {
  if (state.staff.length === 0) return null;
  return previewDecision(state, day);
}
