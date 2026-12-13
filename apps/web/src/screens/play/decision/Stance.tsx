import { CircleAlert } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../app/runtime.tsx';
import { staffName } from '../../../core/index.ts';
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
  entry: AiEntry | undefined;
  /** 人才市场里的地址，立场还没到达时回执行用它。 */
  address: string | undefined;
  onRetry: () => void;
};

export function Stance({ speaker, entry, address, onRetry }: StanceProps) {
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
              title={t('ui.decision.stanceOf', { name: staffName(speaker) })}
              trigger={
                <button type="button" className="-mx-1 -my-2 shrink-0 rounded-tag px-1 py-2 text-meta font-medium text-accent hover:underline">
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

// 「思考中 · Ns」：从请求时间起算，每秒跳一次；秒数连同单位放在固定 4ch 的格里，位数变化不改变宽度。
function Thinking({ since }: { since: string | undefined }) {
  const { t } = useI18n();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = since ? Math.max(0, Math.round((now - Date.parse(since)) / 1000)) : 0;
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
