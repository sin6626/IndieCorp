import { ArrowUpRight, Check, Copy, ImageDown, Info, Trophy } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { useI18n, useRuntime } from '../../app/runtime.tsx';
import type { Play } from '../../app/runtime.tsx';
import { formatMoney, LeaderboardError } from '../../core/index.ts';
import type { Eligibility, GameSnapshot, LeaderboardStatus } from '../../core/index.ts';
import { Button } from '../../ui/Button.tsx';
import { cx } from '../../ui/cx.ts';
import { Dialog, DialogClose } from '../../ui/Dialog.tsx';
import { Field } from '../../ui/Field.tsx';
import { IconButton } from '../../ui/IconButton.tsx';
import { toast } from '../../ui/Toast.tsx';
import { boardError, GradeBadge, useCopy } from '../leaderboard/parts.tsx';
import { useCardExport } from './card/useCardExport.ts';

// 两个按钮定宽：窄屏各占一半，宽屏 192px。「提交到排行榜 / 查看分享页」「下载战报卡 / 生成中…」换字都不挪位置。
const ACTION = 'min-w-0 flex-1 sm:w-48 sm:flex-none';

/**
 * 结局页的第二行按钮（PRD 14.1、14.3）：「提交到排行榜」和「下载战报卡」（原生 Canvas 2D 1200×630 PNG），右边（窄屏是下一行）一行定高的说明：
 * 不可上榜写原因，可以提交写「提交前先预览」，已提交写名次、分享链接和复制按钮。刷新后从核心层记住的提交记录恢复。
 * 在原有按钮组下方另起一行，不推动「导出 Markdown」和「再来一局」。
 */
export function LeaderboardActions({ play, snapshot }: { play: Play; snapshot: GameSnapshot }) {
  const { t } = useI18n();
  const { leaderboard } = useRuntime();
  const navigate = useNavigate();
  const [eligibility, setEligibility] = useState<Eligibility | null>(null);
  const [rank, setRank] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const statusId = useId();
  const card = useCardExport(play, snapshot);

  // 对局结束后能否上榜不再变化（会话过期除外），按会话查一次。
  useEffect(() => {
    let live = true;
    void leaderboard.eligibility(play.session, snapshot).then((result) => live && setEligibility(result));
    return () => {
      live = false;
    };
  }, [leaderboard, play.session, snapshot.sessionId]);

  const submitted = eligibility?.submitted ?? null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      {submitted ? (
        <Button data-anchor="submit" onClick={() => navigate(submitted.url)} className={ACTION}>
          <ArrowUpRight aria-hidden />
          {t('ui.ending.viewShare')}
        </Button>
      ) : (
        <Button data-anchor="submit" disabled={!eligibility?.submittable} focusableWhenDisabled aria-describedby={statusId} onClick={() => setOpen(true)} className={ACTION}>
          <Trophy aria-hidden />
          {t('ui.ending.submit')}
        </Button>
      )}
      {/* 原生 Canvas 画 1200×630 战报卡：生成期间不可再点，按钮定宽，换字不挪位置。 */}
      <Button data-anchor="card" disabled={card.busy} focusableWhenDisabled onClick={card.run} className={ACTION}>
        <ImageDown aria-hidden />
        {t(card.busy ? 'ui.ending.cardExporting' : 'ui.ending.card')}
      </Button>
      <div id={statusId} data-anchor="rank-status" aria-live="polite" className="flex min-h-10 min-w-0 basis-full items-center gap-2 text-small text-ink-2 sm:flex-1 sm:basis-64">
        {submitted ? (
          <SubmittedLink url={submitted.url} rank={rank} />
        ) : eligibility?.reason ? (
          <>
            <Info aria-hidden className="shrink-0 text-ink-3" />
            <span className="line-clamp-2">{t(`content.leaderboard.blocked.${eligibility.reason}`)}</span>
          </>
        ) : (
          eligibility?.submittable && <span className="line-clamp-2">{t('ui.ending.rankHint')}</span>
        )}
      </div>
      <SubmitDialog
        play={play}
        snapshot={snapshot}
        open={open}
        onOpenChange={setOpen}
        onSubmitted={(result) => {
          setEligibility({ submittable: false, reason: null, submitted: { id: result.id, url: result.url } });
          setRank(result.rank);
        }}
      />
    </div>
  );
}

/** 已提交：名次（刷新后不知道名次就只写链接）+ 完整分享链接 + 复制。 */
function SubmittedLink({ url, rank }: { url: string; rank: number | null }) {
  const { t } = useI18n();
  const [copied, copy] = useCopy();
  const href = window.location.origin + url;
  return (
    <>
      <span className="flex min-w-0 flex-col">
        {rank !== null && <span className="truncate font-medium text-ink-1 tabular-nums">{t('ui.leaderboard.ranked', { rank })}</span>}
        <Link to={url} className="relative -my-1 truncate py-1 font-mono text-meta text-accent underline-offset-2 hover:underline">
          {href}
        </Link>
      </span>
      <IconButton icon={copied ? Check : Copy} label={t(copied ? 'ui.share.copied' : 'ui.share.copy')} onClick={() => copy(href)} />
    </>
  );
}

type SubmitResult = { id: string; url: string; rank: number | null };

/**
 * 提交框（PRD 14.1）：先填选填的署名，下面逐项预览将要公开的全部内容（与真正提交的一字不差），确认后才提交。
 * 出错时在底部预留的一行写原因，框不关；成功后关框并提示名次。
 */
function SubmitDialog({ play, snapshot, open, onOpenChange, onSubmitted }: { play: Play; snapshot: GameSnapshot; open: boolean; onOpenChange: (open: boolean) => void; onSubmitted: (result: SubmitResult) => void }) {
  const { t, lang } = useI18n();
  const { leaderboard } = useRuntime();
  const [signature, setSignature] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<LeaderboardStatus | null>(null);
  const invalid = /[<>]/.test(signature);
  const preview = leaderboard.preview(snapshot, signature, lang);
  const rows: [string, ReactNode, string?][] = [
    [t('ui.ending.signature'), preview.signature ?? t('content.leaderboard.anonymous')],
    [t('ui.leaderboard.product'), preview.product],
    [
      t('ui.leaderboard.ending'),
      <span key="ending" className="inline-flex min-w-0 items-center gap-2">
        <GradeBadge code={preview.ending} />
        <span className="min-w-0">{t(`content.endings.${preview.ending}.name`)}</span>
      </span>,
    ],
    [t('ui.share.days'), String(preview.survivedDays)],
    [t('ui.share.mrr'), formatMoney(Math.round(preview.mrr))],
    [t('ui.share.cash'), formatMoney(Math.round(preview.cash)), preview.cash < 0 ? 'text-loss' : undefined],
    [t('ui.share.submittedAt'), t('ui.ending.submittedAtValue'), 'text-ink-2'],
  ];

  const submit = async () => {
    setSending(true);
    setError(null);
    try {
      const result = await leaderboard.submitGame(play.session, snapshot, signature, lang);
      onSubmitted(result);
      onOpenChange(false);
      toast({ title: t('ui.ending.submitted'), description: result.rank === null ? undefined : t('ui.leaderboard.ranked', { rank: result.rank }), tone: 'profit' });
    } catch (cause) {
      setError(cause instanceof LeaderboardError ? cause.statusKey : 'service.unavailable');
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('ui.ending.submitTitle')}
      description={t('ui.ending.submitDescription')}
      closeLabel={t('ui.close')}
      footer={
        <>
          <DialogClose render={<Button className="min-w-28" />}>{t('ui.cancel')}</DialogClose>
          <Button data-anchor="submit-confirm" variant="primary" disabled={sending || invalid} onClick={() => void submit()} className="min-w-36">
            {t(sending ? 'ui.ending.submitting' : 'ui.ending.confirm')}
          </Button>
        </>
      }
    >
      <Field
        label={t('ui.ending.signature')}
        value={signature}
        onValueChange={setSignature}
        maxLength={24}
        description={t('ui.ending.signatureRule', { fallback: t('content.leaderboard.anonymous') })}
        error={invalid ? t('ui.ending.signatureInvalid') : undefined}
      />
      <dl data-preview className="flex flex-col divide-y divide-rule border-y border-rule">
        {rows.map(([label, value, tone]) => (
          <div key={label} className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-4 py-1 sm:py-2">
            <dt className="text-small text-ink-2">{label}</dt>
            <dd className={cx('min-w-0 text-right text-body font-medium wrap-break-word tabular-nums', tone ?? 'text-ink-1')}>{value}</dd>
          </div>
        ))}
      </dl>
      <p role="alert" className="min-h-5 text-small text-loss">
        {error && boardError(t, error)}
      </p>
    </Dialog>
  );
}
