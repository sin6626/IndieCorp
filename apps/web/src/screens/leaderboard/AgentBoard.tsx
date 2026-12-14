import { useI18n, useRuntime, useStaffLabels } from '../../app/runtime.tsx';
import { starAgents, useStore } from '../../core/index.ts';
import type { MarketListing } from '../../core/index.ts';
import { cx } from '../../ui/cx.ts';
import { AgentLink } from '../play/drawers/AgentLink.tsx';
import { ExternalMeta, VerifiedBadge } from '../play/drawers/External.tsx';
import { BoardNotice } from './parts.tsx';

// 宽屏 5 列一行；窄屏 3 列（名次 / Agent / 次数），岗位和地址落到 Agent 列下方两行。
const COLS = 'grid grid-cols-[2rem_minmax(0,1fr)_3.5rem] gap-x-2 gap-y-1 px-2 sm:grid-cols-[2.5rem_minmax(0,1fr)_12rem_9.5rem_4rem] sm:gap-x-4 sm:px-3';
const UNDER_AGENT = 'col-start-2 sm:col-start-auto';
const NUM = 'text-right whitespace-nowrap tabular-nums';

/**
 * 明星 Agent 雇佣榜（PRD 14.2，UI 2.2、2.3）：人才市场里的官方和外部 uAgent 按累计雇佣次数排序（复盘官不可雇佣，不上榜）。
 * 外部 Agent 的 `Verified Live uAgent` 徽章紧贴名字，下面是作者署名、只显示域名的 nofollow 链接和在线状态；
 * 地址链到 Agentverse 资料页。Agent 名字背后衬一条与雇佣次数成比例的浅色条，次数右对齐。
 */
export function AgentBoard() {
  const { t } = useI18n();
  const { market } = useRuntime();
  const { status, agents } = useStore(market);
  if (status === 'unavailable') return <BoardNotice statusKey="service.unavailable" onRetry={() => void market.refresh()} />;
  if (status !== 'ready') return <BoardNotice />;
  const ranked = starAgents(agents);
  if (ranked.length === 0)
    return (
      <BoardNotice>
        <p className="text-body text-ink-1">{t('ui.leaderboard.emptyAgents')}</p>
      </BoardNotice>
    );
  const most = Math.max(1, ...ranked.map((agent) => agent.hireCount));
  return (
    <div data-board="agents">
      <div aria-hidden className={cx(COLS, 'border-b border-rule-strong pb-2 text-meta text-ink-3')}>
        <span className="text-right whitespace-nowrap">{t('ui.leaderboard.rank')}</span>
        <span className="truncate px-2">{t('ui.leaderboard.agent')}</span>
        <span className="hidden truncate sm:block">{t('ui.leaderboard.role')}</span>
        <span className="hidden truncate sm:block">{t('ui.leaderboard.address')}</span>
        <span className="col-start-3 row-start-1 truncate text-right sm:col-start-auto sm:row-start-auto">{t('ui.leaderboard.hires')}</span>
      </div>
      <ol className="flex flex-col divide-y divide-rule border-b border-rule">
        {ranked.map((agent, index) => (
          <AgentRow key={agent.id} agent={agent} rank={index + 1} share={agent.hireCount / most} />
        ))}
      </ol>
    </div>
  );
}

function AgentRow({ agent, rank, share }: { agent: MarketListing; rank: number; share: number }) {
  const { t } = useI18n();
  const labels = useStaffLabels();
  const name = labels.name(agent.id);
  return (
    <li data-agent={agent.official ? agent.id : 'external'} className={cx(COLS, 'items-baseline py-3')}>
      <span data-col="rank" className={cx(NUM, 'text-small text-ink-2')}>
        {rank}
      </span>
      <div className="relative min-w-0">
        <span aria-hidden data-bar className="absolute inset-0 origin-left rounded-tag bg-paper-2" style={{ transform: `scaleX(${share})` }} />
        <div className="relative flex min-w-0 flex-col gap-1 px-2 py-1">
          <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="min-w-0 truncate text-body font-medium text-ink-1">{name}</span>
            {agent.official ? <span className="rounded-tag border border-rule-strong px-1 text-meta text-ink-1">{t('ui.lineup.official')}</span> : <VerifiedBadge />}
          </p>
          {!agent.official && <ExternalMeta listing={agent} />}
        </div>
      </div>
      <span className={cx(UNDER_AGENT, 'px-2 text-small text-ink-2 sm:px-0')}>{labels.role(agent.id)}</span>
      <span className={cx(UNDER_AGENT, 'px-2 sm:px-0')}>
        <AgentLink address={agent.address} name={name} />
      </span>
      <span data-col="hires" className={cx(NUM, 'col-start-3 row-start-1 text-body font-medium text-ink-1 sm:col-start-auto sm:row-start-auto')}>
        {agent.hireCount}
      </span>
    </li>
  );
}
