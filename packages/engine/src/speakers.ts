import { STAFFING } from './tables.ts';
import type { DecisionOption, Employee, StaffId } from './types.ts';

/**
 * PRD 5.5：发言人数为 3 和在线员工数中较小者。按主导属性从高到低排序，
 * 同分先按选项 A、B、C，再按入职顺序；每个选项最多 1 人，每名员工最多 1 个选项。
 */
export function assignSpeakers(staff: readonly Employee[], options: readonly DecisionOption[]): (StaffId | null)[] {
  const online = staff.filter((employee) => !employee.offline);
  const pairs = options.flatMap((option, optionIndex) =>
    online.map((employee, hireIndex) => ({ value: employee.profile.attrs[option.lead], optionIndex, hireIndex, id: employee.profile.id })),
  );
  pairs.sort((a, b) => b.value - a.value || a.optionIndex - b.optionIndex || a.hireIndex - b.hireIndex);

  const speakers: (StaffId | null)[] = options.map(() => null);
  const used = new Set<StaffId>();
  for (const pair of pairs) {
    if (used.size >= STAFFING.maxSpeakers) break;
    if (speakers[pair.optionIndex] !== null || used.has(pair.id)) continue;
    speakers[pair.optionIndex] = pair.id;
    used.add(pair.id);
  }
  return speakers;
}

/** PRD 6.4 倡议系数：有倡议者时 `clamp(属性 / 7, 0.5, 1.3)`，无人支持时 0.6。 */
export function advocacyScale(speaker: Employee | undefined, option: DecisionOption): number {
  if (!speaker) return STAFFING.noSpeakerScale;
  return Math.max(STAFFING.scaleMin, Math.min(STAFFING.scaleMax, speaker.profile.attrs[option.lead] / STAFFING.scaleDivisor));
}
