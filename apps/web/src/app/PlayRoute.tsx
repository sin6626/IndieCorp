import { useLayoutEffect } from 'react';
import { Navigate } from 'react-router';
import { formatMoney, useGame, useStore } from '../core/index.ts';
import type { GameController, MessageKey } from '../core/index.ts';
import { LineupScreen } from '../screens/lineup/LineupScreen.tsx';
import { Button } from '../ui/Button.tsx';
import { productName, useI18n, usePlay } from './runtime.tsx';
import type { Play } from './runtime.tsx';
import { TopBar } from './TopBar.tsx';

/** `/play`：开局前是阵容页，开局后是经营界面。刷新后内存里没有对局，回首页走「继续上局」。 */
export function PlayRoute() {
  const play = usePlay();
  const started = Boolean(play?.controller);
  // 阵容页和经营界面同一路由：开局后同样回到顶部。
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [started]);
  if (!play) return <Navigate to="/" replace />;
  if (!play.controller) return <LineupScreen play={play} />;
  return <DayPlaceholder play={play} controller={play.controller} />;
}

// 最小 D1 占位：能拍板、能看日历推进到日终存档，N14 换成经营主界面骨架。
function DayPlaceholder({ play, controller }: { play: Play; controller: GameController }) {
  const { t } = useI18n();
  const { state, decision, ending } = useGame(controller);
  const { statusKey } = useStore(play.session);
  const name = productName(play.idea, t);
  const event = decision && (decision.source.kind === 'fixed' ? `content.events.${decision.source.event}` : `content.crises.${decision.source.crisis}`);
  return (
    <>
      <TopBar status={statusKey}>
        <span title={name} className="max-w-60 truncate text-emph font-semibold text-ink-1">
          {name}
        </span>
        <span className="w-[6ch] shrink-0 font-mono text-small text-ink-2">{t('ui.play.day', { day: state.day })}</span>
      </TopBar>
      <main className="mx-auto flex max-w-180 flex-col gap-6 px-4 py-8 sm:px-6">
        <p className="text-small text-ink-2">{t('ui.play.placeholder')}</p>
        <dl className="grid grid-cols-2 gap-4">
          <div>
            <dt className="text-meta text-ink-3">{t('content.export.cash')}</dt>
            <dd className="text-title font-medium text-ink-1">{formatMoney(state.cash)}</dd>
          </div>
          <div>
            <dt className="text-meta text-ink-3">{t('content.export.mrr')}</dt>
            <dd className="text-title font-medium text-ink-1">{formatMoney(state.mrr)}</dd>
          </div>
        </dl>
        {ending ? (
          <p className="text-emph font-medium text-ink-1">{t('ui.play.over')}</p>
        ) : decision && event ? (
          <section className="flex flex-col gap-4 rounded-panel border border-rule bg-paper-1 p-6">
            <h1 className="text-headline font-semibold text-ink-1">{t(`${event}.title` as MessageKey)}</h1>
            <div className="flex flex-col gap-2">
              {decision.options.map((option) => (
                <Button
                  key={option.id}
                  disabled={option.disabled}
                  onClick={() => controller.act({ type: decision.source.kind === 'fixed' ? 'decide' : 'decideCrisis', option: option.id })}
                  className="justify-start"
                >
                  {option.id} · {t(`${event}.${option.id}` as MessageKey)}
                </Button>
              ))}
            </div>
          </section>
        ) : (
          <p className="text-body text-ink-2">{t('ui.play.running')}</p>
        )}
      </main>
    </>
  );
}
