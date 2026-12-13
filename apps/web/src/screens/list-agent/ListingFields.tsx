import { Field as BaseField } from '@base-ui/react/field';
import { Select } from '@base-ui/react/select';
import { OFFICIAL_STAFF } from '@indiecorp/engine';
import type { RoleId, StaffProfile } from '@indiecorp/engine';
import { Check, ChevronsUpDown } from 'lucide-react';
import { useI18n } from '../../app/runtime.tsx';
import { formatMoney, listingFieldErrors, ROLE_STAFF, ROLES, staffName } from '../../core/index.ts';
import type { ListingForm, MessageKey } from '../../core/index.ts';
import { Field } from '../../ui/Field.tsx';

/** 表单草稿：岗位没选时为 null，其余是输入框里的原文。 */
export type Draft = { address: string; name: string; role: RoleId | null; persona: string; author: string; authorLink: string };
type TextKey = Exclude<keyof Draft, 'role'>;

export const EMPTY_DRAFT: Draft = { address: '', name: '', role: null, persona: '', author: '', authorLink: '' };

/** 外部员工的日费率和 4 项属性等于所选岗位的官方员工（PRD 11.1）。 */
export function roleProfile(role: RoleId): StaffProfile {
  return OFFICIAL_STAFF.find((profile) => profile.id === ROLE_STAFF[role]) as StaffProfile;
}

export const roleLabel = (role: RoleId) => `content.staff.${ROLE_STAFF[role]}.role` as MessageKey;

export function toListingForm(draft: Draft & { role: RoleId }): ListingForm {
  return {
    address: draft.address.trim(),
    name: draft.name.trim(),
    role: draft.role,
    persona: draft.persona.trim(),
    author: draft.author.trim() || null,
    authorLink: draft.authorLink.trim() || null,
  };
}

/** 即时校验（PRD 11.2 第 1 步，不发请求）。岗位没选时先借任一岗位校验其余字段，再单独记上岗位错误。 */
export function draftErrors(draft: Draft): Set<keyof Draft> {
  const errors = new Set<keyof Draft>(listingFieldErrors(toListingForm({ ...draft, role: draft.role ?? 'architect' })));
  if (!draft.role) errors.add('role');
  return errors;
}

const ORDER = ['address', 'name', 'role', 'persona', 'author', 'authorLink'] as const;
const MAX_LENGTH: Record<TextKey, number | undefined> = { address: 65, name: 24, persona: 120, author: 32, authorLink: undefined };

/**
 * 挂牌表单 6 个字段（PRD 11.1）。规则常驻在字段下方，写了但不合格时同一行换成错误色、文字不变，表单高度不变。
 * 岗位是 9 选 1，选中后直接写出该岗位官方员工的日费率；表单没有日费率字段。
 */
export function ListingFields({ draft, errors, disabled, onChange }: { draft: Draft; errors: Set<keyof Draft>; disabled: boolean; onChange: (next: Draft) => void }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-4">
      {ORDER.map((key) => {
        if (key === 'role') return <RoleField key={key} role={draft.role} disabled={disabled} onChange={(role) => onChange({ ...draft, role })} />;
        const rule = t(`ui.listAgent.${key}Rule`);
        return (
          <Field
            key={key}
            label={t(`ui.listAgent.${key}`)}
            value={draft[key]}
            onValueChange={(value) => onChange({ ...draft, [key]: value })}
            maxLength={MAX_LENGTH[key]}
            multiline={key === 'persona'}
            disabled={disabled}
            description={rule}
            error={draft[key].trim() && errors.has(key) ? rule : undefined}
          />
        );
      })}
    </div>
  );
}

function RoleField({ role, disabled, onChange }: { role: RoleId | null; disabled: boolean; onChange: (role: RoleId) => void }) {
  const { t } = useI18n();
  const items = Object.fromEntries(ROLES.map((id) => [id, t(roleLabel(id))]));
  const profile = role && roleProfile(role);
  return (
    <BaseField.Root disabled={disabled} className="flex flex-col gap-1">
      <BaseField.Label className="text-small font-medium text-ink-1">{t('ui.listAgent.role')}</BaseField.Label>
      <Select.Root value={role} onValueChange={(value: RoleId | null) => value && onChange(value)} items={items} disabled={disabled}>
        <Select.Trigger className="flex h-10 w-full items-center justify-between gap-2 rounded-control border border-control-edge bg-paper-1 px-3 text-left text-body text-ink-1 transition-surface data-disabled:cursor-not-allowed data-disabled:border-rule-strong data-disabled:bg-paper-2 data-disabled:text-ink-3 sm:h-9">
          <Select.Value placeholder={t('ui.listAgent.rolePlaceholder')} className="truncate data-placeholder:text-ink-3" />
          <Select.Icon className="shrink-0 text-ink-2">
            <ChevronsUpDown aria-hidden size={16} />
          </Select.Icon>
        </Select.Trigger>
        {/* 弹层与输入框同宽、不超出视口；最长的岗位名换行，不截断。 */}
        <Select.Portal>
          <Select.Positioner alignItemWithTrigger={false} sideOffset={8} collisionPadding={16} className="z-20">
            <Select.Popup className="max-h-(--available-height) w-(--anchor-width) origin-(--transform-origin) overflow-y-auto rounded-card border border-rule bg-paper-1 p-1 shadow-float outline-none transition-[opacity,scale] duration-160 ease-ledger data-starting-style:opacity-0 data-ending-style:opacity-0 motion-safe:data-starting-style:scale-98 motion-safe:data-ending-style:scale-98">
              <Select.List>
                {ROLES.map((id) => (
                  <Select.Item
                    key={id}
                    value={id}
                    className="grid min-h-10 cursor-pointer grid-cols-[16px_minmax(0,1fr)_auto] items-center gap-3 rounded-tag px-3 py-2 text-body text-ink-1 select-none data-highlighted:bg-paper-2 sm:min-h-8 sm:py-1"
                  >
                    <Select.ItemIndicator className="text-accent">
                      <Check aria-hidden size={16} />
                    </Select.ItemIndicator>
                    <Select.ItemText className="col-start-2 wrap-break-word">{items[id]}</Select.ItemText>
                    <span className="text-small text-ink-2 tabular-nums">{t('ui.lineup.perDay', { amount: formatMoney(roleProfile(id).dailyRate) })}</span>
                  </Select.Item>
                ))}
              </Select.List>
            </Select.Popup>
          </Select.Positioner>
        </Select.Portal>
      </Select.Root>
      {/* 窄屏按 2 行预留：选岗位前后说明文字长短不同，高度不变。 */}
      <BaseField.Description className="min-h-[2lh] text-meta text-ink-3 sm:min-h-0">
        {profile
          ? t('ui.listAgent.roleRule', { rate: t('ui.lineup.perDay', { amount: formatMoney(profile.dailyRate) }), staff: staffName(profile.id) })
          : t('ui.listAgent.roleRuleEmpty')}
      </BaseField.Description>
    </BaseField.Root>
  );
}
