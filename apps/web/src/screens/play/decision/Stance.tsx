import { CircleAlert, WifiOff } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../app/runtime.tsx';
import type { AiEntry } from '../../../core/index.ts';
import { Button } from '../../../ui/Button.tsx';
import { spring } from '../../../ui/motion.ts';
import { Popover } from '../../../ui/Popover.tsx';
import { Receipt } from '../../../ui/Receipt.tsx';
import { RichText } from '../../../ui/RichText.tsx';

// 立场区从一开始就是固定高度：3 行正文 + 回执行。英文回执在 390 宽里放不下一行，移动端给回执留 2 行。
// 思考中、已送达、到达、未送达、无人支持都只替换里面的内容，行高不变（UI 3.6，护栏 11）。
const BOX =
  'flex h-[calc(var(--text-body--line-height)*3+var(--text-meta--line-height)*2+8px)] flex-col gap-1 sm:h-[calc(var(--text-body--line-height)*3+var(--text-meta--line-height)+4px)]';
const BODY = 'h-[calc(var(--text-body--line-height)*3)] shrink-0 overflow-hidden text-body text-ink-2';

export type StanceProps = {
  /** 这个选项的倡议者；null 是「无人支持」，不发立场请求。 */
  speaker: string | null;
  /** 倡议者的显示名（外部员工用作者填的名字）。 */
  name: string;
  entry: AiEntry | undefined;
  /** 人才市场里的地址，立场还没到达时回执行用它。 */
  address: string | undefined;
  onRetry: () => void;
  /** 失联位（PRD 11.4）：同一位置只能重试 1 次。 */
  onRetryOnce: () => void;
  /** 失联位：跳过后该选项保留原倡议者和倡议系数。 */
  onSkip: () => void;
};

export function Stance({ speaker, name, entry, address, onRetry, onRetryOnce, onSkip }: StanceProps) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  // 进卡片时已经到达的立场（例如继续上局）直接显示，之后到达的才升入；按真实到达先后出现，不做逐字效果。
  const arrivedAtMount = useRef(entry?.status === 'arrived');
  if (speaker === null) {
    return (
      <div data-stance="none" className={BOX}>
        <p className={BODY}>{t('ui.decision.noStance')}</p>
      </div>
    );
  }
  const status = entry?.status ?? 'pending';
  return (
    <div data-stance={status} className={BOX}>
      <div className={BODY}>
        {status === 'arrived' ? (
          <motion.div
            initial={arrivedAtMount.current ? false : reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={spring.enter}
            className="[&>div]:line-clamp-3"
          >
            <RichText text={entry?.text ?? ''} />
          </motion.div>
        ) : status === 'failed' && entry?.statusKey === 'agent.unresponsive' ? (
          <OfflineSlot entry={entry} onRetryOnce={onRetryOnce} onSkip={onSkip} />
        ) : status === 'failed' ? (
          <div className="flex items-center gap-3">
            <p className="flex min-w-0 items-center gap-2 text-ink-1">
              <CircleAlert aria-hidden className="shrink-0 text-loss" />
              <span className="truncate">{t(`content.status.${entry?.statusKey ?? 'agent.undelivered'}`)}</span>
            </p>
            <Button onClick={onRetry} className="min-w-24">
              {t('ui.decision.retry')}
            </Button>
          </div>
        ) : (
          <Thinking since={entry?.requestedAt} />
        )}
      </div>
      {entry && (
        <div className="flex min-h-0 flex-1 items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <Receipt entry={entry} address={address} />
          </div>
          {status === 'arrived' && (
            <Popover
              title={t('ui.decision.stanceOf', { name })}
              // 负外边距抵掉内边距：行高不变，触控区 40×40。
              trigger={
                <button type="button" className="-mx-2 -my-3 shrink-0 rounded-tag px-2 py-3 text-meta font-medium text-accent hover:underline">
                  {t('ui.decision.expand')}
                </button>
              }
            >
              <RichText text={entry.text ?? ''} className="text-body text-ink-1" />
              <Receipt entry={entry} address={address} />
            </Popover>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * 失联位（PRD 11.4）：外部员工 25 秒内没回应。第一行 warn 色 + wifi-off 图标写「失联 · uAgent 未响应」，
 * 第二行「重试一次」「跳过」；重试过的「重试一次」原位变不可用，跳过后第二行换成说明。都在立场区的 3 行里，行高不变。
 */
function OfflineSlot({ entry, onRetryOnce, onSkip }: { entry: AiEntry; onRetryOnce: () => void; onSkip: () => void }) {
  const { t } = useI18n();
  return (
    <div data-offline-slot={entry.skipped ? 'skipped' : entry.retried ? 'retried' : 'open'} className="flex flex-col gap-1">
      <p className="flex min-w-0 items-center gap-2">
        <WifiOff aria-hidden size={16} className="shrink-0 text-warn-mark" />
        <span className="truncate">
          <span className="font-medium text-warn">{t('content.status.agent.offline')}</span>
          {' · '}
          {t('content.status.agent.unresponsive')}
        </span>
      </p>
      {entry.skipped ? (
        <p className="line-clamp-2 text-small">{t('ui.decision.skipped')}</p>
      ) : (
        <div className="flex gap-2">
          <Button data-anchor="retry-once" disabled={entry.retried === true} onClick={onRetryOnce} className="min-w-24">
            {t('ui.decision.retryOnce')}
          </Button>
          <Button data-anchor="skip" onClick={onSkip} className="min-w-24">
            {t('ui.decision.skip')}
          </Button>
        </div>
      )}
    </div>
  );
}

/** 从请求时间起算已等了几秒，每秒更新一次；拍板回执的资产行也用它。 */
export function useSeconds(since: string | undefined): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return since ? Math.max(0, Math.round((now - Date.parse(since)) / 1000)) : 0;
}

// 「思考中 · Ns」：秒数连同单位放在固定 4ch 的格里，位数变化不改变宽度。
function Thinking({ since }: { since: string | undefined }) {
  const { t } = useI18n();
  const seconds = useSeconds(since);
  const [before, after = ''] = t('content.status.agent.thinking', { seconds: '\u0000' }).split('\u0000');
  return (
    <p>
      {before}
      <span className="inline-block w-[4ch]">
        {seconds}
        {after}
      </span>
    </p>
  );
}
