/**
 * PRD 8.2 立场预取的纯函数部分：在职名单签名、下一个固定决策日、按引擎规则推算那天的倡议者、单局请求额度。
 * 预取本身（发请求、到达决策日时复用或作废）在 agentFlows.ts。
 */

import { FIXED_DECISIONS, applyAction, currentDecision } from '@indiecorp/engine';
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
 * 按当前在职名单推算第 `day` 天的固定决策卡（倡议者由引擎自己的规则排，不在这里重写一遍）。
 * 做法是在一份副本上把日历拨到前一天再结束这一天：副本的现金、口碑和心情都调高，保证不会中途破产、停摆或人事摊牌，
 * 只为让引擎排出那天的决策卡。原状态不变。推算和到时候的真实决策卡不一致时，到达决策日时会逐个选项核对，不一致的不复用。
 */
export function upcomingDecision(state: GameState, day: number): DecisionView | null {
  if (state.staff.length === 0) return null;
  const probe: GameState = {
    ...structuredClone(state),
    day: day - 1,
    phase: 'open',
    decision: null,
    ultimatumQueue: [],
    dayEnd: null,
    cash: Number.MAX_SAFE_INTEGER,
    nps: 100,
    crisis: { ...state.crisis, scheduled: null },
  };
  for (const employee of probe.staff) employee.mood = 100;
  const next = applyAction(probe, { type: 'endDay' });
  const decision = currentDecision(next);
  return next.day === day && decision?.source.kind === 'fixed' ? decision : null;
}
