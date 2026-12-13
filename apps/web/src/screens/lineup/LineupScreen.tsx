import { OFFICIAL_STAFF, STAFFING } from '@indiecorp/engine';
import { ArrowLeft, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { productName, useI18n, usePlays, useRuntime } from '../../app/runtime.tsx';
import type { Play } from '../../app/runtime.tsx';
import { TopBar } from '../../app/TopBar.tsx';
import { entryId, formatMoney, staffName, useStore } from '../../core/index.ts';
import { Button } from '../../ui/Button.tsx';
import { IconButton } from '../../ui/IconButton.tsx';
import { InterviewDrawer } from './InterviewDrawer.tsx';
import { TalentCard } from './TalentCard.tsx';

/** PRD 4.3：推荐组合默认选中；增长转化合计低于 8 时提示，但不阻止开局。 */
const RECOMMENDED = ['mira', 'blaze'];
const GROWTH_FLOOR = 8;
const SEATS = STAFFING.startingSeats;

export function LineupScreen({ play }: { play: Play }) {
  const runtime = useRuntime();
  const plays = usePlays();
  const { t } = useI18n();
  const navigate = useNavigate();
  const market = useStore(runtime.market);
  const { interviews } = useStore(play.flows);
  const { statusKey } = useStore(play.session);
  const [selected, setSelected] = useState(RECOMMENDED);
  const [drawer, setDrawer] = useState<{ staffId: string; open: boolean } | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    void runtime.market.load();
  }, [runtime.market]);

  // 按人才市场顺序入职，同一组人每次开局顺序一致。
  const team = OFFICIAL_STAFF.filter((profile) => selected.includes(profile.id));
  const weakGrowth = team.length === SEATS && team.reduce((sum, profile) => sum + profile.attrs.GRO, 0) < GROWTH_FLOOR;
  const payroll = team.reduce((sum, profile) => sum + profile.dailyRate, 0);
  const interviewOf = (staffId: string) => interviews.find((entry) => entry.id === entryId.interview(staffId));

  const toggle = (staffId: string) =>
    setSelected((current) => (current.includes(staffId) ? current.filter((id) => id !== staffId) : current.length < SEATS ? [...current, staffId] : current));
  const openInterview = (staffId: string) => {
    if (interviewOf(staffId)?.status === 'failed') play.flows.retry(entryId.interview(staffId));
    setDrawer({ staffId, open: true });
  };
  const start = () => {
    setStarting(true);
    void plays.start(team.map((profile) => profile.id)).finally(() => setStarting(false));
  };

  return (
    <>
      <TopBar status={statusKey}>
        <IconButton icon={ArrowLeft} label={t('ui.lineup.editIdea')} onClick={() => navigate('/')} className="-ml-2" />
        <span className="text-emph font-semibold text-ink-1">{t('ui.brand')}</span>
      </TopBar>
      <main className="mx-auto flex max-w-360 flex-col gap-6 px-4 pt-6 pb-8 sm:px-6 sm:pt-8">
        <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between md:gap-12">
          <div className="flex max-w-160 flex-col gap-2">
            <h1 className="text-headline font-semibold text-ink-1">{t('ui.lineup.title')}</h1>
            <p className="text-body text-ink-2">{t('ui.lineup.subtitle')}</p>
          </div>
          <div className="flex max-w-120 min-w-0 flex-col gap-1 border-l-2 border-rule-strong pl-3">
            <p className="text-emph font-medium wrap-break-word text-ink-1">{productName(play.idea, t)}</p>
            <p className="line-clamp-2 text-small wrap-break-word text-ink-2">{play.idea.oneLiner}</p>
          </div>
        </header>

        <section aria-label={t('ui.lineup.team')} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {OFFICIAL_STAFF.map((profile) => (
            <TalentCard
              key={profile.id}
              profile={profile}
              listing={market.agents[profile.id]}
              recommended={RECOMMENDED.includes(profile.id)}
              selected={selected.includes(profile.id)}
              full={selected.length >= SEATS}
              interview={interviewOf(profile.id)}
              onToggle={() => toggle(profile.id)}
              onInterview={() => openInterview(profile.id)}
            />
          ))}
        </section>
      </main>

      {/* 底部 sticky 条：「开局」固定在右端；增长提示放在按钮上方预留的那一行，出现与否都不推动按钮（UI 3.6）。 */}
      <div className="sticky bottom-0 z-10 border-t border-rule bg-paper-0 pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-360 flex-col gap-2 px-4 py-3 sm:px-6">
          <p aria-live="polite" className="flex h-9 items-start gap-2 text-meta text-warn sm:h-5 sm:items-center">
            {weakGrowth && (
              <>
                <TriangleAlert aria-hidden className="shrink-0 text-warn-mark" />
                <span className="line-clamp-2 sm:line-clamp-1">{t('content.hints.noGrowth')}</span>
              </>
            )}
          </p>
          <div className="flex items-center gap-4">
            <div className="flex min-w-0 flex-1 flex-col">
              <p className="truncate text-small font-medium text-ink-1">
                {t('ui.lineup.picked', { count: team.length })}
                {team.length > 0 && ` · ${t('ui.lineup.payroll', { amount: formatMoney(payroll) })}`}
              </p>
              <p className="truncate text-meta text-ink-2">{team.map((profile) => staffName(profile.id)).join(' + ') || '—'}</p>
            </div>
            <Button variant="primary" disabled={team.length !== SEATS || starting} onClick={start} className="min-w-32 sm:min-w-44">
              {t(starting ? 'ui.lineup.starting' : 'ui.lineup.start')}
            </Button>
          </div>
        </div>
      </div>

      <InterviewDrawer
        play={play}
        staffId={drawer?.staffId ?? null}
        open={drawer?.open ?? false}
        onOpenChange={(open) => setDrawer((current) => current && { ...current, open })}
        address={drawer ? market.agents[drawer.staffId]?.address : undefined}
      />
    </>
  );
}
