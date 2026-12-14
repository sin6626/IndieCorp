import { CONFLICTS, RULE_FEATURES, SYNERGIES } from '@indiecorp/engine';
import type { ChemistryPair, GameState, RoleId } from '@indiecorp/engine';
import { Handshake, Swords } from 'lucide-react';
import { useI18n, useStaffLabels } from '../../../app/runtime.tsx';
import { cx } from '../../../ui/cx.ts';

export type ChemistryItem = { kind: ChemistryPair['kind']; staffId: string };

/** 在职员工之间已生效的组合里，与这名员工相关的那些（读 `snapshot.studio.chemistry`，即引擎的 chemistryPairs）。 */
export function activeChemistry(pairs: readonly ChemistryPair[], staffId: string): ChemistryItem[] {
  return pairs.flatMap((pair) => (pair.a === staffId ? [{ kind: pair.kind, staffId: pair.b }] : pair.b === staffId ? [{ kind: pair.kind, staffId: pair.a }] : []));
}

const has = (pairs: readonly (readonly [RoleId, RoleId])[], a: RoleId, b: RoleId) => pairs.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

/**
 * 人才市场候选人雇进来后会与哪些在职员工构成组合（PRD 7.3，v3 起生效）。组合按岗位定义，岗位相同的两人不构成组合；
 * 外部员工按所选岗位。
 */
export function prospectiveChemistry(state: GameState, role: RoleId): ChemistryItem[] {
  if (!RULE_FEATURES[state.rules].chemistry) return [];
  return state.staff.flatMap((employee): ChemistryItem[] => {
    const other = employee.profile.role;
    if (other === role) return [];
    if (has(SYNERGIES, role, other)) return [{ kind: 'synergy', staffId: employee.profile.id }];
    if (has(CONFLICTS, role, other)) return [{ kind: 'conflict', staffId: employee.profile.id }];
    return [];
  });
}

/** 化学反应标注：冲突 `swords` + loss，协同 `handshake` + profit，都带文字（护栏 4）。`prospective` 写「会与 X 冲突」。 */
export function ChemistryTags({ items, prospective = false }: { items: readonly ChemistryItem[]; prospective?: boolean }) {
  const { t } = useI18n();
  const labels = useStaffLabels();
  if (!items.length) return null;
  return (
    <ul data-chemistry className="flex flex-wrap gap-x-3 gap-y-1 text-meta">
      {items.map(({ kind, staffId }) => {
        const Icon = kind === 'conflict' ? Swords : Handshake;
        const key = prospective ? (kind === 'conflict' ? 'ui.chemistry.willConflict' : 'ui.chemistry.willSynergize') : kind === 'conflict' ? 'ui.chemistry.conflictWith' : 'ui.chemistry.synergyWith';
        return (
          <li key={`${kind}-${staffId}`} data-kind={kind} className={cx('inline-flex min-w-0 items-center gap-1', kind === 'conflict' ? 'text-loss' : 'text-profit')}>
            <Icon aria-hidden size={14} className="shrink-0" />
            <span className="truncate">{t(key, { name: labels.name(staffId) })}</span>
          </li>
        );
      })}
    </ul>
  );
}
