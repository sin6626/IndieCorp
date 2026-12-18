/**
 * 已了结的决策和当时的决策卡：私聊上下文、资产、复盘摘要和导出都从操作日志里重放出来，不另存一份。
 */

import { currentDecision, replay } from '@indiecorp/engine';
import type { DecisionOptionView, DecisionView, GameState, OptionId, StaffId } from '@indiecorp/engine';
import { translate } from '../../i18n/runtime.ts';
import type { Lang, MessageKey } from '../../i18n/runtime.ts';
import type { DecisionBody } from '../api/types.ts';

/** 决策卡的标题和选项标题，按给定语言取本地化模板。 */
export function decisionBody(view: DecisionView, lang: Lang): DecisionBody {
  const base = view.source.kind === 'fixed' ? `content.events.${view.source.event}` : `content.crises.${view.source.crisis}`;
  return {
    day: view.day,
    title: translate(lang, `${base}.title` as MessageKey),
    options: view.options.map((option) => ({ id: option.id, title: translate(lang, `${base}.${option.id}` as MessageKey) })),
  };
}

/**
 * 同一张决策卡上其他倡议者和他们主张的选项（v6-M1）。工位标签「For X · Against Y」的 Y 和发给倡议者的立场请求里的
 * `against` 都只从这里取，保证员工嘴上反驳的正是工位上写的那个选项。
 */
export function rivalsOf(options: readonly DecisionOptionView[], staffId: StaffId): { staffId: StaffId; option: OptionId }[] {
  return options.flatMap((option) => (option.speaker === null || option.speaker === staffId ? [] : [{ staffId: option.speaker, option: option.id }]));
}

export interface PastDecision {
  day: number;
  option: OptionId;
  /** 拍板那条日志的下标：用它之前的日志重放，就得到当时的决策卡。 */
  logIndex: number;
}

/** 日志里已经了结的决策。协商裁员选了但还在等裁员对象的不算。 */
export function pastDecisions(state: GameState): PastDecision[] {
  const past: PastDecision[] = [];
  state.log.forEach((entry, logIndex) => {
    if (entry.type !== 'decide' && entry.type !== 'decideCrisis') return;
    if (state.decision && state.day === entry.day) return;
    past.push({ day: entry.day, option: entry.option, logIndex });
  });
  return past;
}

/** 这名员工最近连续几次当倡议者都没被选中（PRD 6.8 离职原因「连续被否决」），没当倡议者的决策跳过。 */
export function rejectedInARow(state: GameState, staffId: StaffId): number {
  let count = 0;
  for (const past of pastDecisions(state).reverse()) {
    const own = decisionAt(state, past.logIndex)?.options.find((option) => option.speaker === staffId);
    if (!own) continue;
    if (own.id === past.option) break;
    count += 1;
  }
  return count;
}

export function decisionAt(state: GameState, logIndex: number): DecisionView | null {
  return currentDecision(replay(state.seed, state.log.slice(0, logIndex), state.rules));
}
