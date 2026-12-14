import { Check, Copy, ListOrdered, CircleAlert } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { useI18n, useRuntime } from '../../app/runtime.tsx';
import { TopBar } from '../../app/TopBar.tsx';
import { formatMoney, shareUrl } from '../../core/index.ts';
import type { LeaderboardEntry } from '../../core/index.ts';
import { Button } from '../../ui/Button.tsx';
import { Stamp } from '../../ui/Stamp.tsx';
import { boardError, GRADE_TONE, useCopy, useRemote } from '../leaderboard/parts.tsx';

/**
 * 分享页 /r/:id（PRD 14.3）：只显示这次提交的公开内容（PRD 14.1）加当前名次。OG 元信息由 Pages Functions 注入。
 * 找不到记录时写明未找到，其他失败可以重试；三个出口：复制分享链接、查看排行榜、自己开一局。
 */
export function ShareScreen() {
  const { t } = useI18n();
  const { id = '' } = useParams();
  const { leaderboard } = useRuntime();
  const [remote, retry] = useRemote(id, () => leaderboard.entry(id));
  return (
    <>
      <TopBar>
        <Link to="/" className="text-emph font-semibold text-ink-1">
          {t('ui.brand')}
        </Link>
        <span className="truncate text-small text-ink-2">{t('ui.share.pageLabel')}</span>
      </TopBar>
      <main className="mx-auto flex max-w-240 flex-col gap-8 px-4 pt-8 pb-12 sm:gap-10 sm:px-6 sm:pt-12">
        {remote.status === 'ready' ? (
          <Result entry={remote.data} />
        ) : remote.status === 'loading' ? (
          <p role="status" className="text-small text-ink-2">
            {t('ui.leaderboard.loading')}
          </p>
        ) : (
          <section role="alert" className="flex flex-col gap-3">
            <h1 className="flex items-center gap-2 text-headline font-semibold text-ink-1">
              <CircleAlert aria-hidden size={24} className="shrink-0 text-loss" />
              {boardError(t, remote.statusKey)}
            </h1>
            {remote.statusKey === 'error.entryNotFound' ? (
              <p className="text-body text-ink-2">{t('ui.share.notFoundHint')}</p>
            ) : (
              <Button onClick={retry} className="min-w-24 self-start">
                {t('ui.leaderboard.retry')}
              </Button>
            )}
          </section>
        )}
        <Actions id={remote.status === 'ready' ? id : null} />
      </main>
    </>
  );
}

function Result({ entry }: { entry: LeaderboardEntry }) {
  const { t, lang } = useI18n();
  const submitted = new Intl.DateTimeFormat(lang, { dateStyle: 'short', timeStyle: 'short' }).format(new Date(entry.submittedAt));
  const figures: [string, string, string?][] = [
    [t('ui.share.days'), String(entry.survivedDays)],
    [t('ui.share.mrr'), formatMoney(Math.round(entry.mrr))],
    [t('ui.share.cash'), formatMoney(Math.round(entry.cash)), entry.cash < 0 ? 'text-loss' : undefined],
    [t('ui.share.submittedAt'), submitted],
  ];
  return (
    <>
      <section aria-labelledby="share-title" data-ending={entry.ending} className="grid items-center gap-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-10">
        <div className="justify-self-start">
          <Stamp size="grade" tone={GRADE_TONE[entry.ending]}>
            {entry.ending}
          </Stamp>
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <p data-rank={entry.rank} className="text-small font-medium text-ink-2 tabular-nums">
            {t('ui.leaderboard.ranked', { rank: entry.rank })}
          </p>
          <h1 id="share-title" className="text-display-sm font-medium wrap-break-word text-ink-1 sm:text-display">
            {entry.product}
          </h1>
          <p className="text-body wrap-break-word text-ink-2">{entry.signature ?? t('content.leaderboard.anonymous')}</p>
          <p className="text-emph font-medium text-ink-1">{t(`content.endings.${entry.ending}.name`)}</p>
          <p className="max-w-180 text-small text-ink-2">{t(`content.endings.${entry.ending}.reason`)}</p>
        </div>
      </section>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-y border-rule py-4 sm:grid-cols-4">
        {figures.map(([label, value, tone]) => (
          <div key={label} className="flex min-w-0 flex-col gap-1">
            <dt className="truncate text-meta text-ink-3">{label}</dt>
            <dd className={tone ?? 'text-ink-1'}>
              <span className="text-emph font-medium tabular-nums sm:text-title">{value}</span>
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

/** 复制分享链接（只在成绩读到后出现）、查看排行榜、开一局；按钮定宽，「已复制」换字不挪位置。 */
function Actions({ id }: { id: string | null }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [copied, copy] = useCopy();
  return (
    <div className="grid gap-3 sm:flex sm:flex-wrap">
      {id && (
        <Button onClick={() => copy(window.location.origin + shareUrl(id))} className="min-w-44">
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          {t(copied ? 'ui.share.copied' : 'ui.share.copy')}
        </Button>
      )}
      <Button onClick={() => navigate('/leaderboard')} className="min-w-40">
        <ListOrdered aria-hidden />
        {t('ui.share.leaderboard')}
      </Button>
      <Button variant="primary" onClick={() => navigate('/')} className="min-w-44">
        {t('ui.leaderboard.start')}
      </Button>
    </div>
  );
}
