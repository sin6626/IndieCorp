import { AlertDialog } from '@base-ui/react/alert-dialog';
import { OFFICIAL_STAFF } from '@indiecorp/engine';
import type { HireSpec } from '@indiecorp/engine';
import { useState } from 'react';
import { useI18n, useStaffLabels } from '../../../app/runtime.tsx';
import { fireRule, formatMoney, hireSpec } from '../../../core/index.ts';
import type { GameController, GameSnapshot } from '../../../core/index.ts';
import { Button } from '../../../ui/Button.tsx';
import { OptionRadio, OptionRadioGroup } from '../../../ui/OptionRadio.tsx';
import { toast } from '../../../ui/Toast.tsx';
import { externalListings, externalProfile } from './External.tsx';

/**
 * 解雇确认框（PRD 6.7、11.4，UI 2.6：破坏性操作只给按钮加确认框，不做滑动触发）。
 * 写明遣散费（日费率 × 3，失联外部员工免遣散费 $0）和其余员工心情 -8。
 * 最后 1 名员工是失联外部员工时，先从人才市场选 1 名补招员工（免签约费），补招与解雇在同一条操作里生效，团队不会出现 0 人。
 */
export function FireDialog({ snapshot, controller, staffId, open, onOpenChange, onFired }: { snapshot: GameSnapshot; controller: GameController; staffId: string; open: boolean; onOpenChange: (open: boolean) => void; onFired: () => void }) {
  const { t } = useI18n();
  const labels = useStaffLabels();
  const { state } = snapshot;
  const rule = fireRule(state, staffId);
  const [pick, setPick] = useState<string | null>(null);
  const taken = (id: string) => state.staff.some((employee) => employee.profile.id === id) || state.departed.includes(id);
  // 补招候选：没在职、没离开过的官方员工，加上不是「离线」的外部员工（PRD 11.3：在线状态未知的也能雇）。
  const candidates: { spec: HireSpec; name: string; role: string; rate: number }[] = rule.needsReplacement
    ? [
        ...OFFICIAL_STAFF.filter((profile) => !taken(profile.id)).map((profile) => ({ spec: { staffId: profile.id }, name: labels.name(profile.id), role: labels.role(profile.id), rate: profile.dailyRate })),
        ...externalListings(labels.market)
          .filter((listing) => listing.status !== 'offline' && !taken(listing.id))
          .map((listing) => ({ spec: hireSpec(listing), name: listing.name, role: labels.role(listing.id, listing.role), rate: externalProfile(listing).dailyRate })),
      ]
    : [];
  const replacement = candidates.find((candidate) => candidate.spec.staffId === pick)?.spec;
  const ready = rule.allowed && (!rule.needsReplacement || replacement !== undefined);
  const name = labels.name(staffId);

  const fire = () => {
    if (!ready) return;
    controller.act({ type: 'fire', staffId, ...(replacement ? { replacement } : {}) });
    toast({
      title: t('ui.fire.done', { name }),
      description: replacement ? t('ui.fire.replaced', { name: labels.name(replacement.staffId) }) : t('ui.fire.paid', { amount: formatMoney(rule.severance) }),
      tone: 'loss',
    });
    onOpenChange(false);
    onFired();
  };

  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="fixed inset-0 bg-scrim transition-opacity duration-240 data-starting-style:opacity-0 data-ending-style:opacity-0 supports-[-webkit-touch-callout:none]:absolute" />
        <AlertDialog.Popup className="fixed top-1/2 left-1/2 flex max-h-[85dvh] w-[calc(100vw-32px)] max-w-120 -translate-1/2 flex-col gap-4 overflow-y-auto overscroll-contain rounded-panel bg-paper-1 p-6 shadow-float outline-none transition-[opacity,scale] duration-240 ease-ledger data-starting-style:opacity-0 data-ending-style:opacity-0 motion-safe:data-starting-style:scale-98 motion-safe:data-ending-style:scale-98">
          <AlertDialog.Title className="text-title font-semibold text-ink-1">{t('ui.fire.title', { name })}</AlertDialog.Title>
          <AlertDialog.Description render={<div />} className="flex flex-col gap-1 text-body text-ink-2">
            <p data-anchor="severance" className="font-medium text-ink-1">
              {t('content.hints.severance', { amount: formatMoney(rule.severance) })}
            </p>
            {rule.reason && rule.allowed && <p>{t(rule.reason)}</p>}
          </AlertDialog.Description>
          {rule.needsReplacement &&
            (candidates.length > 0 ? (
              <div data-anchor="replacements" className="-mx-6 max-h-72 overflow-y-auto border-y border-rule">
                <OptionRadioGroup label={t('ui.fire.pickReplacement')} value={pick} onValueChange={setPick}>
                  {candidates.map((candidate) => (
                    <OptionRadio
                      key={candidate.spec.staffId}
                      value={candidate.spec.staffId}
                      title={candidate.name}
                      aside={t('ui.lineup.perDay', { amount: formatMoney(candidate.rate) })}
                    >
                      {candidate.role}
                    </OptionRadio>
                  ))}
                </OptionRadioGroup>
              </div>
            ) : (
              <p className="text-small text-warn">{t('content.hints.noReplacement')}</p>
            ))}
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <AlertDialog.Close render={<Button className="min-w-28" />}>{t('ui.cancel')}</AlertDialog.Close>
            <Button data-anchor="fire-confirm" variant="primary" disabled={!ready} onClick={fire} className="min-w-28">
              {t(rule.needsReplacement ? 'ui.fire.replaceConfirm' : 'ui.fire.confirm')}
            </Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
