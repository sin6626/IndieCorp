import { BookOpen, Pause, Play as Resume } from 'lucide-react';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { productName, useI18n, useRuntime } from '../../../app/runtime.tsx';
import type { Play } from '../../../app/runtime.tsx';
import { BrandIcon, LanguageMenu, StatusSlot } from '../../../app/TopBar.tsx';
import { useGame, useStore, vaultEntries } from '../../../core/index.ts';
import type { GameController, MessageKey } from '../../../core/index.ts';
import { cx } from '../../../ui/cx.ts';
import { IconButton } from '../../../ui/IconButton.tsx';
import { SegmentedToggle } from '../../../ui/SegmentedToggle.tsx';
import { UltimatumDialog } from '../decision/UltimatumDialog.tsx';
import { Drawers, usePanels } from '../drawers/Drawers.tsx';
import { LedgerPanel } from '../ledger/LedgerPanel.tsx';
import { Studio } from '../studio/Studio.tsx';
import { TeamPanel } from '../team/TeamPanel.tsx';
import { LedgerStrip } from './LedgerStrip.tsx';
import { MetricBar, SecondaryMetrics } from './MetricBar.tsx';
import { TodayPanel } from './TodayPanel.tsx';

const SPEEDS = [
  { value: '1', label: '1×' },
  { value: '2', label: '2×' },
] as const;

function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => matchMedia(query).matches);
}

/**
 * 经营主界面骨架（UI 3.6）。顶部吸顶：顶栏（账本条与日历控件）+ 4 项指标条。
 * ≥ 1280 三栏（团队 320 | 今日 | 账本 360）；1024~1279 两栏，账本移到今日下方；更窄时单栏，按今日 → 团队 → 账本排列。
 * 顶栏里所有控件都是固定宽度（`data-anchor` 标出 UI 3.6 的锚定清单），只有账本条吃剩余宽度。
 */
export function PlayShell({ play, controller }: { play: Play; controller: GameController }) {
  const { t } = useI18n();
  const { market } = useRuntime();
  const snapshot = useGame(controller);
  const { statusKey } = useStore(play.session);
  // 「继续上局」不经过阵容页：进经营页就拉一次人才市场，外部员工一开始就显示名字。已拉到时不再请求；离线时保持不可用，开抽屉会再试。
  useEffect(() => {
    void market.load();
  }, [market]);
  const wide = useMedia('(min-width: 40rem)');
  const large = useMedia('(min-width: 80rem)');
  const { state, derived, clock, ending, texts } = snapshot;
  const name = productName(play.idea, t);
  const saved = vaultEntries(texts).filter((entry) => entry.status === 'arrived').length;
  const panels = usePanels();

  return (
    <>
      <div className="sticky top-0 z-10 border-b border-rule bg-paper-0">
        <header className="mx-auto flex h-12 max-w-360 items-center gap-1 px-4 sm:h-14 sm:gap-3 sm:px-6">
          {/* 页面一级标题：窄屏顶栏放不下产品名，标题只给读屏和标题导航。 */}
          <h1 className="sr-only">{name}</h1>
          {/* 窄屏顶栏的固定锚定控件已经占满（原本只剩约 11px 空隙），品牌图标只在 ≥ 640px 显示，不挤动日期到状态位。 */}
          <BrandIcon className="hidden sm:block" />
          {large && (
            <div className="flex w-60 shrink-0 flex-col">
              <span title={name} className="truncate text-emph font-semibold text-ink-1">
                {name}
              </span>
              <span className="truncate text-meta text-ink-3">
                {t('ui.play.stage', { n: derived.stage, name: t(`content.stages.stage${derived.stage}` as MessageKey) })}
              </span>
            </div>
          )}
          <span data-anchor="day" className="w-[6ch] shrink-0 font-mono text-small font-medium text-ink-1">
            {t('ui.play.day', { day: state.day })}
          </span>
          {wide ? <LedgerStrip controller={controller} snapshot={snapshot} /> : <div className="flex-1" />}
          {/* 暂停 / 继续是同一个按钮，只换图标和 aria-label。 */}
          <IconButton
            data-anchor="pause"
            icon={clock.manualPause ? Resume : Pause}
            label={t(clock.manualPause ? 'ui.play.resume' : 'ui.play.pause')}
            disabled={ending !== null}
            onClick={() => (clock.manualPause ? controller.resume() : controller.pause())}
          />
          <div data-anchor="speed" className="flex shrink-0">
            <SegmentedToggle
              label={t('ui.play.speed')}
              value={clock.speed === 2 ? '2' : '1'}
              onValueChange={(next) => controller.setSpeed(next === '2' ? 2 : 1)}
              options={SPEEDS}
              itemWidth={40}
            />
          </div>
          <button
            type="button"
            data-anchor="vault"
            aria-label={t('ui.play.vaultCount', { count: saved })}
            onClick={() => panels.show({ kind: 'vault' })}
            className="flex h-10 w-14 shrink-0 items-center gap-1 rounded-control px-2 text-ink-1 transition-surface hover:bg-paper-2 sm:h-8 lg:w-36 lg:gap-2"
          >
            <BookOpen aria-hidden className="shrink-0" />
            <span className="hidden min-w-0 truncate text-small lg:inline">{t('ui.play.vault')}</span>
            <span className="min-w-[3ch] font-mono text-meta font-medium">{saved}</span>
          </button>
          <div data-anchor="language" className="flex shrink-0">
            <LanguageMenu />
          </div>
          <div data-anchor="status" className="flex shrink-0">
            <StatusSlot statusKey={statusKey} />
          </div>
        </header>
        {!wide && (
          <div className="flex px-4 pb-1">
            <LedgerStrip controller={controller} snapshot={snapshot} thin />
          </div>
        )}
        <section
          aria-label={t('ui.play.metrics')}
          className="mx-auto grid max-w-360 grid-cols-4 gap-x-2 border-t border-rule px-4 sm:gap-x-6 sm:px-6 lg:grid-cols-[repeat(4,minmax(0,1fr))_minmax(0,1.25fr)]"
        >
          <MetricBar snapshot={snapshot} />
          {large && (
            <div className="flex flex-col justify-center border-l border-rule py-3 pl-6">
              <SecondaryMetrics snapshot={snapshot} />
            </div>
          )}
        </section>
      </div>
      {!large && (
        <div className="mx-auto max-w-360 border-b border-rule px-4 py-2 sm:px-6">
          <SecondaryMetrics snapshot={snapshot} />
        </div>
      )}
      {/* 决策日移动端底部固定着确认拍板条（56 + 安全区），正文底部让出同样的高度。 */}
      <main
        className={cx(
          "mx-auto grid max-w-360 items-start gap-8 px-4 pt-6 [grid-template-areas:'stage'_'team'_'ledger'] sm:px-6 sm:pb-6 md:grid-cols-[300px_minmax(0,1fr)] md:[grid-template-areas:'team_stage'_'team_ledger'] lg:grid-cols-[320px_minmax(0,1fr)_360px] lg:[grid-template-areas:'team_stage_ledger']",
          snapshot.decision ? 'pb-[calc(80px+env(safe-area-inset-bottom))]' : 'pb-6',
        )}
      >
        {/* 主舞台顶部是 v3 工作室（桌面地板高 280，窄屏头像行 64），下面是今日。 */}
        <div className="flex min-w-0 flex-col gap-4 [grid-area:stage] sm:gap-6">
          <Studio
            controller={controller}
            snapshot={snapshot}
            wide={wide}
            actions={{ onDetail: (staffId) => panels.show({ kind: 'staff', staffId }), onHire: () => panels.show({ kind: 'market' }) }}
          />
          <TodayPanel play={play} controller={controller} snapshot={snapshot} />
        </div>
        <div className="min-w-0 [grid-area:team]">
          <TeamPanel
            snapshot={snapshot}
            actions={{
              onChat: (staffId) => panels.show({ kind: 'chat', staffId }),
              onDetail: (staffId) => panels.show({ kind: 'staff', staffId }),
              onHire: () => panels.show({ kind: 'market' }),
            }}
          />
        </div>
        <div className="min-w-0 [grid-area:ledger]">
          <LedgerPanel snapshot={snapshot} />
        </div>
      </main>
      <Drawers play={play} controller={controller} snapshot={snapshot} panels={panels} />
      <UltimatumDialog play={play} controller={controller} snapshot={snapshot} />
    </>
  );
}
