import { Tabs } from '@base-ui/react/tabs';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useI18n, useRuntime } from '../../app/runtime.tsx';
import { TopBar } from '../../app/TopBar.tsx';
import { AgentBoard } from './AgentBoard.tsx';
import { useRemote } from './parts.tsx';
import { ProfitBoard } from './ProfitBoard.tsx';

type Board = 'profit' | 'agents';
const HINT = { profit: 'ui.leaderboard.profitHint', agents: 'ui.leaderboard.agentsHint' } as const;

/**
 * /leaderboard（UI 3.6）：全球盈利榜和明星 Agent 雇佣榜两个 Tabs。进页面就同时读两份数据，切换 Tab 不重新请求。
 * 雇佣榜读人才市场（`market.refresh()` 取最新的雇佣次数和外部 Agent 在线状态）。
 */
export function LeaderboardScreen() {
  const { t } = useI18n();
  const { leaderboard, market } = useRuntime();
  const [board, setBoard] = useState<Board>('profit');
  const [top, retryTop] = useRemote('top', () => leaderboard.top());
  useEffect(() => {
    void market.refresh();
  }, [market]);
  return (
    <>
      <TopBar>
        <Link to="/" className="text-emph font-semibold text-ink-1">
          {t('ui.brand')}
        </Link>
        <span className="truncate text-small text-ink-2">{t('ui.leaderboard.title')}</span>
      </TopBar>
      <main className="mx-auto flex max-w-240 flex-col gap-6 px-4 pt-6 pb-12 sm:gap-8 sm:px-6 sm:pt-12">
        <header className="flex flex-col gap-3">
          <h1 className="text-headline font-semibold text-ink-1 sm:text-display-sm sm:font-medium">{t('ui.leaderboard.title')}</h1>
          <p className="max-w-180 text-body text-ink-2 sm:text-emph sm:font-normal">{t('ui.leaderboard.subtitle')}</p>
        </header>
        <Tabs.Root value={board} onValueChange={(next: Board) => setBoard(next)} className="flex flex-col gap-4">
          <Tabs.List className="flex border-b border-rule">
            {(['profit', 'agents'] as const).map((item) => (
              <Tabs.Tab
                key={item}
                value={item}
                className="-mb-px flex h-10 min-w-0 items-center border-b-2 border-transparent px-3 text-body font-medium whitespace-nowrap text-ink-2 transition-surface hover:text-ink-1 data-active:border-accent data-active:text-ink-1"
              >
                {t(`ui.leaderboard.${item}`)}
              </Tabs.Tab>
            ))}
          </Tabs.List>
          <p className="max-w-180 text-small text-ink-2">{t(HINT[board])}</p>
          <Tabs.Panel value="profit">
            <ProfitBoard remote={top} onRetry={retryTop} />
          </Tabs.Panel>
          <Tabs.Panel value="agents">
            <AgentBoard />
          </Tabs.Panel>
        </Tabs.Root>
      </main>
    </>
  );
}
