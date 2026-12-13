import type { Attr } from '@indiecorp/engine';
import { MessageCircle } from 'lucide-react';
import { useI18n, useRuntime } from '../../../app/runtime.tsx';
import { formatMoney, staffName, useStore, vaultType } from '../../../core/index.ts';
import type { GameSnapshot, MessageKey } from '../../../core/index.ts';
import { Button } from '../../../ui/Button.tsx';
import { MoodMeter } from '../../../ui/MoodMeter.tsx';
import { AgentLink } from './AgentLink.tsx';

const ATTRS: readonly Attr[] = ['ENG', 'UX', 'GRO', 'RES'];
const ATTR_MAX = 10;

/** 员工详情：完整档案、Agentverse 资料页、心情，以及本局的发言、资产和私聊摘要；底部直达私聊。 */
export function StaffDrawer({ snapshot, staffId, onChat }: { snapshot: GameSnapshot; staffId: string; onChat: () => void }) {
  const { t } = useI18n();
  const market = useStore(useRuntime().market);
  const { state, texts } = snapshot;
  const employee = state.staff.find((item) => item.profile.id === staffId);
  if (!employee) return null;
  const name = staffName(staffId);
  const staff = (field: 'quirk' | 'ability') => t(`content.staff.${staffId}.${field}` as MessageKey);
  const joined = state.log.find((entry) => entry.type === 'hire' && entry.staffId === staffId)?.day ?? 1;
  const own = texts.filter((entry) => entry.agentId === staffId && entry.status === 'arrived');
  const stances = own.filter((entry) => entry.kind === 'stance').length;
  const chats = own.filter((entry) => entry.kind === 'chat').length;
  const assets = own.filter((entry) => entry.kind === 'asset');

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1 text-small text-ink-2">
        <AgentLink address={market.agents[staffId]?.address} name={name} />
        <p>
          {t('ui.lineup.perDay', { amount: formatMoney(employee.dailyRate) })} · {t('ui.staff.joined', { day: joined })} ·{' '}
          <span className={employee.offline ? 'text-warn' : undefined}>{t(employee.offline ? 'ui.play.offline' : 'ui.play.onDuty')}</span>
        </p>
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
          {assets.length === 0 && <li>{t('ui.staff.none')}</li>}
          {assets.map((entry) => (
            <li key={entry.id} className="flex justify-between gap-3 py-1">
              <span className="min-w-0 truncate text-ink-1">{t(`content.assets.${vaultType(entry) ?? 'chat_note'}`)}</span>
              <span className="shrink-0 font-mono text-meta">D{entry.day}</span>
            </li>
          ))}
        </ul>
      </section>
      <Button variant="primary" onClick={onChat} className="self-start">
        <MessageCircle aria-hidden />
        {t('ui.staff.chat')}
      </Button>
    </div>
  );
}
