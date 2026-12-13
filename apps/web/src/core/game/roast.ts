/**
 * 复盘官 Roast 的摘要（PRD 7.5）与团队变动。
 *
 * 摘要只从引擎状态和操作日志里取：点子之外只有结局、逐日 4 项指标、每个决策日选中的选项、团队变动。
 * 它根本不读 AI 条目，立场原文和外部员工的回复不可能混进来（PRD 19 v2 验收 10）。
 */

import type { GameState, StaffId } from '@indiecorp/engine';
import type { Lang } from '../../i18n/runtime.ts';
import type { RoastSummary } from '../api/types.ts';
import { staffName } from '../vault/vault.ts';
import { decisionAt, decisionBody, pastDecisions } from './decisions.ts';

export interface TeamChange {
  day: number;
  change: 'hired' | 'fired' | 'left';
  staffId: StaffId;
}

/** 雇佣、解雇（含协商裁员）和离职（人事摊牌放手），按日志顺序。补招和解雇是同一条日志。 */
export function teamChanges(state: GameState): TeamChange[] {
  return state.log.flatMap((entry): TeamChange[] => {
    if (entry.type === 'hire') return [{ day: entry.day, change: 'hired', staffId: entry.staffId }];
    if (entry.type === 'fire') {
      const fired: TeamChange = { day: entry.day, change: 'fired', staffId: entry.staffId };
      return entry.replacement ? [fired, { day: entry.day, change: 'hired', staffId: entry.replacement.staffId }] : [fired];
    }
    if (entry.type === 'layoff') return [{ day: entry.day, change: 'fired', staffId: entry.staffId }];
    if (entry.type === 'ultimatum' && entry.choice === 'release') return [{ day: entry.day, change: 'left', staffId: entry.staffId }];
    return [];
  });
}

/** 写进提示词的员工名：官方员工写姓名；外部员工只写缩写地址，作者填的名字不进任何官方 uAgent 的提示词。 */
export function promptName(staffId: StaffId): string {
  return staffId.startsWith('agent1q') ? `${staffId.slice(0, 10)}…${staffId.slice(-4)}` : staffName(staffId);
}

const round = (value: number) => Math.round(value * 100) / 100;

/** 结局后的复盘请求摘要。决策标题和选项用请求时的界面语言。 */
export function roastSummary(state: GameState, lang: Lang): RoastSummary {
  if (!state.ending) throw new Error('对局还没结束，不能写复盘');
  return {
    ending: state.ending.code,
    endingDay: state.ending.day,
    days: state.history.map((day) => ({ day: day.day, cash: round(day.cash), mrr: round(day.mrr), nps: round(day.nps), morale: round(day.morale) })),
    decisions: pastDecisions(state).flatMap((past) => {
      const view = decisionAt(state, past.logIndex);
      if (!view) return [];
      const body = decisionBody(view, lang);
      return [{ day: past.day, title: body.title, choice: body.options.find((option) => option.id === past.option)?.title ?? past.option }];
    }),
    team: teamChanges(state).map((change) => ({ day: change.day, change: change.change, staff: promptName(change.staffId) })),
  };
}
