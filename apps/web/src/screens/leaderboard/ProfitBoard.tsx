import { Link, useNavigate } from 'react-router';
import { useI18n } from '../../app/runtime.tsx';
import { formatMoney, shareUrl } from '../../core/index.ts';
import type { LeaderboardEntry } from '../../core/index.ts';
import { Button } from '../../ui/Button.tsx';
import { cx } from '../../ui/cx.ts';
import { BoardNotice, GradeBadge } from './parts.tsx';
import type { Remote } from './parts.tsx';

// 表头和每一行共用同一组定宽列：数字列宽度固定、右对齐，100 行的右边缘逐像素对齐。产品列吃掉剩余宽度。
const COLS = 'grid grid-cols-[2rem_minmax(0,1fr)_2rem_4rem_4.5rem] gap-x-2 px-2 sm:grid-cols-[2.5rem_minmax(0,1fr)_4rem_7rem_7rem] sm:gap-x-4 sm:px-3';
const NUM = 'text-right whitespace-nowrap tabular-nums';

/**
 * 全球盈利榜（PRD 14.1，UI 2.2）：名次 / 等级章 + 产品名与署名 / 存活天数 / 终局 MRR / 终局现金，数字列右对齐。
 * 整行是去分享页 /r/:id 的链接；等级章固定宽度贴在产品名前，章与产品名在每行同一位置。
 */
export function ProfitBoard({ remote, onRetry }: { remote: Remote<LeaderboardEntry[]>; onRetry: () => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  if (remote.status === 'loading') return <BoardNotice />;
  if (remote.status === 'error') return <BoardNotice statusKey={remote.statusKey} onRetry={onRetry} />;
  if (remote.data.length === 0)
    return (
      <BoardNotice>
        <p className="text-body text-ink-1">{t('ui.leaderboard.emptyProfit')}</p>
        <Button variant="primary" onClick={() => navigate('/')} className="min-w-44">
          {t('ui.leaderboard.start')}
        </Button>
      </BoardNotice>
    );
  return (
    <div data-board="profit">
      <div aria-hidden className={cx(COLS, 'border-b border-rule-strong pb-2 text-meta text-ink-3')}>
        <span className="text-right whitespace-nowrap">{t('ui.leaderboard.rank')}</span>
        <span className="truncate">{t('ui.leaderboard.product')}</span>
        <span className="truncate text-right">{t('ui.leaderboard.days')}</span>
        <span className="text-right">{t('ui.leaderboard.mrr')}</span>
        <span className="truncate text-right">{t('ui.leaderboard.cash')}</span>
      </div>
      <ol className="flex flex-col divide-y divide-rule border-b border-rule">
        {remote.data.map((entry) => (
          <ProfitRow key={entry.id} entry={entry} />
        ))}
      </ol>
    </div>
  );
}

function ProfitRow({ entry }: { entry: LeaderboardEntry }) {
  const { t } = useI18n();
  const signature = entry.signature ?? t('content.leaderboard.anonymous');
  const mrr = formatMoney(Math.round(entry.mrr));
  const cash = formatMoney(Math.round(entry.cash));
  const label = t('ui.leaderboard.row', { rank: entry.rank, product: entry.product, signature, ending: t(`content.endings.${entry.ending}.name`), days: entry.survivedDays, mrr, cash });
  return (
    <li>
      <Link to={shareUrl(entry.id)} aria-label={label} data-rank={entry.rank} className={cx(COLS, 'items-center rounded-control py-2 transition-surface hover:bg-paper-2')}>
        <span data-col="rank" className={cx(NUM, 'text-small', entry.rank <= 3 ? 'font-semibold text-ink-1' : 'text-ink-2')}>
          {entry.rank}
        </span>
        <span className="flex min-w-0 items-center gap-2 sm:gap-3">
          <GradeBadge code={entry.ending} />
          <span className="flex min-w-0 flex-col">
            <span title={entry.product} className="truncate text-small font-medium text-ink-1 sm:text-body">
              {entry.product}
            </span>
            <span title={signature} className="truncate text-meta text-ink-3">
              {signature}
            </span>
          </span>
        </span>
        <span data-col="days" className={cx(NUM, 'text-small text-ink-1 sm:text-body')}>
          {entry.survivedDays}
        </span>
        <span data-col="mrr" className={cx(NUM, 'text-small font-medium text-ink-1 sm:text-body')}>
          {mrr}
        </span>
        <span data-col="cash" className={cx(NUM, 'text-small sm:text-body', entry.cash < 0 ? 'text-loss' : 'text-ink-1')}>
          {cash}
        </span>
      </Link>
    </li>
  );
}
