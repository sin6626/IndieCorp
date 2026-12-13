/**
 * v2 的雇佣与解雇规则（PRD 6.7、11.1、11.4），给人才市场、团队栏和解雇确认框直接用。规则本身在引擎里执行，这里只算界面要显示的结论。
 */

import { STAFFING } from '@indiecorp/engine';
import type { GameState, HireSpec, OfficialStaffId, RoleId, StaffId } from '@indiecorp/engine';
import type { MessageKey } from '../../i18n/runtime.ts';
import type { MarketAgent } from '../api/types.ts';

/** 外部员工继承所选岗位的官方员工（PRD 11.1）；岗位名称、属性和日费率都按这名员工显示。 */
export const ROLE_STAFF: Readonly<Record<RoleId, OfficialStaffId>> = {
  architect: 'atlas',
  designer: 'mira',
  growth: 'blaze',
  success: 'juno',
  legal: 'lex',
  intern: 'pip',
  sales: 'rex',
  data: 'nova',
  sre: 'forge',
};

/** 人才市场的一条换成引擎的雇佣参数：官方员工只要 id，外部员工是地址加岗位。 */
export function hireSpec(agent: MarketAgent): HireSpec {
  return agent.official ? { staffId: agent.id } : { staffId: agent.address, role: agent.role };
}

export interface FireRule {
  allowed: boolean;
  /** 遣散费：日费率的 3 倍；失联的外部员工免遣散费 */
  severance: number;
  /** 最后 1 名在职员工是失联外部员工：要先选 1 名补招员工，两步一起生效 */
  needsReplacement: boolean;
  /** 不可解雇的原因或需要提示的说明（`content.hints.*`），没有时为 null */
  reason: MessageKey | null;
}

/** 解雇按钮能不能点、点了扣多少、要不要先选补招员工。 */
export function fireRule(state: GameState, staffId: StaffId): FireRule {
  const employee = state.staff.find((item) => item.profile.id === staffId);
  const blocked = (reason: MessageKey | null): FireRule => ({ allowed: false, severance: 0, needsReplacement: false, reason });
  if (!employee || state.rules === 'v1' || state.phase !== 'open') return blocked(null);
  const awol = employee.profile.external && employee.offline;
  const severance = awol ? 0 : STAFFING.severanceDays * employee.dailyRate;
  if (state.staff.length === 1) {
    return awol ? { allowed: true, severance: 0, needsReplacement: true, reason: 'content.hints.needsReplacement' } : blocked('content.hints.lastEmployee');
  }
  // 免遣散费时不看现金：决策花费可能让日内现金暂时为负，与引擎一致。
  if (severance > 0 && state.cash < severance) return blocked('content.hints.cannotAffordSeverance');
  return { allowed: true, severance, needsReplacement: false, reason: awol ? 'content.hints.severanceWaived' : null };
}
