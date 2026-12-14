import type { Attr } from '@indiecorp/engine';
import { MessageCircle, UserMinus } from 'lucide-react';
import { useState } from 'react';
import { useI18n, useRuntime, useStaffLabels } from '../../../app/runtime.tsx';
import { fireRule, formatMoney, vaultType } from '../../../core/index.ts';
import type { GameController, GameSnapshot, MessageKey } from '../../../core/index.ts';
import { Button } from '../../../ui/Button.tsx';
import { MoodMeter } from '../../../ui/MoodMeter.tsx';
import { Tooltip } from '../../../ui/Tooltip.tsx';
import { AgentLink, AsiOneLink } from './AgentLink.tsx';
import { ExternalMeta, externalListings, OfflineNote, VerifiedBadge } from './External.tsx';
import { FireDialog } from './FireDialog.tsx';
import { activeChemistry, ChemistryTags } from '../team/Chemistry.tsx';

const ATTRS: readonly Attr[] = ['ENG', 'UX', 'GRO', 'RES'];
const ATTR_MAX = 10;

/**
 * 员工详情：完整档案、Agentverse 资料页（Blaze 另有 ASI:One 直达入口）、心情，以及本局的发言、资产和私聊摘要；底部直达私聊和解雇（v2）。
 * 外部员工显示徽章、作者与域名和一句话人设（没有性格与特殊能力），失联时写「{姓名} 的 uAgent 未响应 · Ns」。
 */
export function StaffDrawer({ snapshot, controller, staffId, onChat, onFired }: { snapshot: GameSnapshot; controller: GameController; staffId: string; onChat: () => void; onFired: () => void }) {
  const { t } = useI18n();
  const labels = useStaffLabels();
  const { blazeAsi1Url } = useRuntime();
  const [firing, setFiring] = useState(false);
  const { state, texts } = snapshot;
  const employee = state.staff.find((item) => item.profile.id === staffId);
  if (!employee) return null;
  const name = labels.name(staffId);
  const listing = externalListings(labels.market).find((item) => item.id === staffId);
  const staff = (field: 'quirk' | 'ability') => t(`content.staff.${staffId}.${field}` as MessageKey);
  // 入职日：雇佣日志，或补招（和解雇同一条日志）；初创员工是 D1。
  const joined = state.log.find((entry) => (entry.type === 'hire' && entry.staffId === staffId) || (entry.type === 'fire' && entry.replacement?.staffId === staffId))?.day ?? 1;
  const own = texts.filter((entry) => entry.agentId === staffId && entry.status === 'arrived');
  const stances = own.filter((entry) => entry.kind === 'stance').length;
  const chats = own.filter((entry) => entry.kind === 'chat').length;
  const assets = own.filter((entry) => entry.kind === 'asset');

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1 text-small text-ink-2">
        {employee.profile.external && (
          <span className="self-start">
            <VerifiedBadge />
          </span>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <AgentLink address={labels.address(staffId)} name={name} />
          {staffId === 'blaze' && blazeAsi1Url && <AsiOneLink href={blazeAsi1Url}>{t('ui.asi1.chat')}</AsiOneLink>}
        </div>
        <p>
          {t('ui.lineup.perDay', { amount: formatMoney(employee.dailyRate) })} · {t('ui.staff.joined', { day: joined })} ·{' '}
          <span className={employee.offline ? 'text-warn' : undefined}>{t(employee.offline ? 'ui.play.offline' : 'ui.play.onDuty')}</span>
        </p>
        <OfflineNote snapshot={snapshot} staffId={staffId} name={name} />
        <ChemistryTags items={activeChemistry(snapshot.studio.chemistry, staffId)} />
      </div>
      <MoodMeter label={t('ui.play.mood')} value={employee.mood} lowLabel={t('ui.play.moodLow')} />
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        {ATTRS.map((attr) => (
          <div key={attr} className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between gap-2">
              <dt className="text-meta text-ink-3">{t(`content.attributes.${attr}`)}</dt>
              <dd className="text-small font-medium text-ink-1">{employee.profile.attrs[attr]}</dd>
            </div>
            <div aria-hidden className="h-1 overflow-hidden rounded-full bg-paper-3">
              <div className="h-full origin-left bg-ink-2" style={{ transform: `scaleX(${employee.profile.attrs[attr] / ATTR_MAX})` }} />
            </div>
          </div>
        ))}
      </dl>
      {employee.profile.external ? (
        <dl className="flex flex-col gap-2">
          <div>
            <dt className="text-meta text-ink-3">{t('ui.lineup.persona')}</dt>
            <dd className="text-small wrap-break-word text-ink-2">{listing?.persona ?? '—'}</dd>
          </div>
          {listing && (
            <div>
              <dt className="text-meta text-ink-3">{t('ui.lineup.author')}</dt>
              <dd>
                <ExternalMeta listing={listing} status={false} />
              </dd>
            </div>
          )}
        </dl>
      ) : (
        <dl className="flex flex-col gap-2">
          <div>
            <dt className="text-meta text-ink-3">{t('ui.lineup.quirk')}</dt>
            <dd className="text-small text-ink-2">{staff('quirk')}</dd>
          </div>
          <div>
            <dt className="text-meta text-ink-3">{t('ui.lineup.ability')}</dt>
            <dd className="text-small text-ink-2">{staff('ability')}</dd>
          </div>
        </dl>
      )}
      <section aria-labelledby="staff-contributions" className="flex flex-col gap-2">
        <h3 id="staff-contributions" className="text-emph font-medium text-ink-1">
          {t('ui.staff.contributions')}
        </h3>
        <dl className="grid grid-cols-3 gap-2 border-y border-rule py-2">
          {(
            [
              ['ui.staff.stances', stances],
              ['ui.staff.assets', assets.length],
              ['ui.staff.chats', chats],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="flex flex-col">
              <dt className="text-meta text-ink-3">{t(label)}</dt>
              <dd className="text-emph font-medium text-ink-1">{value}</dd>
            </div>
          ))}
        </dl>
        <ul className="flex flex-col text-small text-ink-2">
          {assets.length === 0 && <li>{t('ui.staff.noAssets')}</li>}
          {assets.map((entry) => (
            <li key={entry.id} className="flex justify-between gap-3 py-1">
              <span className="min-w-0 truncate text-ink-1">{t(`content.assets.${vaultType(entry) ?? 'chat_note'}`)}</span>
              <span className="shrink-0 font-mono text-meta">D{entry.day}</span>
            </li>
          ))}
        </ul>
      </section>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={onChat}>
          <MessageCircle aria-hidden />
          {t('ui.staff.chat')}
        </Button>
        {state.rules !== 'v1' && <FireButton snapshot={snapshot} staffId={staffId} onClick={() => setFiring(true)} />}
      </div>
      <FireDialog snapshot={snapshot} controller={controller} staffId={staffId} open={firing} onOpenChange={setFiring} onFired={onFired} />
    </div>
  );
}

/** 不能解雇时按钮不可用，原因写在 Tooltip 里，同时写在按钮下方（触屏没有悬停，护栏 14）。 */
function FireButton({ snapshot, staffId, onClick }: { snapshot: GameSnapshot; staffId: string; onClick: () => void }) {
  const { t } = useI18n();
  const rule = fireRule(snapshot.state, staffId);
  const reason = rule.allowed ? null : snapshot.state.phase === 'decision' ? t('ui.fire.locked') : rule.reason && t(rule.reason);
  const button = (
    <Button data-anchor="fire" disabled={!rule.allowed} focusableWhenDisabled onClick={onClick}>
      <UserMinus aria-hidden />
      {t('ui.fire.button')}
    </Button>
  );
  return (
    <div className="flex flex-col gap-1">
      {reason ? <Tooltip content={reason}>{button}</Tooltip> : button}
      {reason && <p className="max-w-60 text-meta text-ink-2">{reason}</p>}
    </div>
  );
}
