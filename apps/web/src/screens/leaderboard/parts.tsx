import type { EndingCode } from '@indiecorp/engine';
import { CircleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useI18n } from '../../app/runtime.tsx';
import type { Translate } from '../../app/runtime.tsx';
import { LeaderboardError } from '../../core/index.ts';
import type { LeaderboardStatus } from '../../core/index.ts';
import { Button } from '../../ui/Button.tsx';
import { cx } from '../../ui/cx.ts';
import type { StampProps } from '../../ui/Stamp.tsx';

/** UI 3.4 等级章配色：S accent，A profit，B ink-1，C 与存活未达标 ink-3，F1/F2/F3 loss。 */
export const GRADE_TONE: Record<EndingCode, NonNullable<StampProps['tone']>> = { S: 'accent', A: 'profit', B: 'ink', C: 'muted', F1: 'loss', F2: 'loss', F3: 'loss', survived: 'muted' };
const BADGE_TONE: Record<NonNullable<StampProps['tone']>, string> = {
  accent: 'border-accent text-accent',
  verified: 'border-verified text-verified',
  profit: 'border-profit text-profit',
  loss: 'border-loss text-loss',
  ink: 'border-ink-1 text-ink-1',
  muted: 'border-ink-3 text-ink-3',
};

/** 列表行和提交预览里的静态等级章：与结局页大章同色，不做盖章动效（100 行同时盖章太吵）。结局名放 title。 */
export function GradeBadge({ code }: { code: EndingCode }) {
  const { t } = useI18n();
  return (
    <span
      title={t(`content.endings.${code}.name`)}
      className={cx('inline-flex h-5 w-7 shrink-0 items-center justify-center rounded-tag border text-meta font-semibold', BADGE_TONE[GRADE_TONE[code]])}
    >
      {code === 'survived' ? 'D' : code}
    </span>
  );
}

/** 榜单接口的失败文案。连不上榜单时不写 content 里给编排服务用的「AI 服务暂时不可用」。 */
export function boardError(t: Translate, statusKey: LeaderboardStatus): string {
  return statusKey === 'service.unavailable' ? t('ui.leaderboard.unavailable') : t(`content.status.${statusKey}`);
}

export type Remote<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; statusKey: LeaderboardStatus };

/** 读一次榜单接口；`key` 变了或调用返回的重试函数时重新读。 */
export function useRemote<T>(key: string, load: () => Promise<T>): [Remote<T>, () => void] {
  const [attempt, setAttempt] = useState(0);
  const [remote, setRemote] = useState<Remote<T>>({ status: 'loading' });
  useEffect(() => {
    let live = true;
    setRemote({ status: 'loading' });
    load().then(
      (data) => live && setRemote({ status: 'ready', data }),
      (error: unknown) => live && setRemote({ status: 'error', statusKey: error instanceof LeaderboardError ? error.statusKey : 'service.unavailable' }),
    );
    return () => {
      live = false;
    };
    // load 每次渲染都是新函数：只按 key 和重试次数重读。
  }, [key, attempt]);
  return [remote, () => setAttempt((count) => count + 1)];
}

/** 加载中、空榜和出错时占据列表位置的一块：居中一句话，出错时带「重试」。 */
export function BoardNotice({ statusKey, onRetry, children }: { statusKey?: LeaderboardStatus; onRetry?: () => void; children?: ReactNode }) {
  const { t } = useI18n();
  return (
    <div role="status" className="flex min-h-40 flex-col items-center justify-center gap-3 border-y border-rule px-4 py-8 text-center">
      {statusKey ? (
        <>
          <p className="flex items-center gap-2 text-body text-ink-1">
            <CircleAlert aria-hidden className="shrink-0 text-loss" />
            {boardError(t, statusKey)}
          </p>
          {onRetry && (
            <Button onClick={onRetry} className="min-w-24">
              {t('ui.leaderboard.retry')}
            </Button>
          )}
        </>
      ) : (
        (children ?? <p className="text-small text-ink-2">{t('ui.leaderboard.loading')}</p>)
      )}
    </div>
  );
}

/** 复制到剪贴板，成功后 1.5 秒内 `copied` 为 true；没有剪贴板权限时什么也不变（链接本身就在页面上）。 */
export function useCopy(): [boolean, (text: string) => void] {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  return [copied, (text) => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => undefined)];
}
