import { CircleAlert } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { useI18n, useRuntime } from '../../app/runtime.tsx';
import type { AiEntry } from '../../core/index.ts';
import { Button } from '../../ui/Button.tsx';
import { spring } from '../../ui/motion.ts';
import { Receipt } from '../../ui/Receipt.tsx';
import { RichText } from '../../ui/RichText.tsx';
import { AsiOneLink } from '../play/drawers/AgentLink.tsx';

/**
 * 复盘官区（PRD 6.9、7.5，UI 3.8「结局揭晓」）：结局页先显示，这里先写「Roast 正在写复盘 · Ns」，
 * 到达后 `enter` 升入（正文走 RichText、回执行走 Receipt），不阻塞任何按钮；放在按钮组下方，到达前后按钮坐标不变。
 * 配了 Blaze 的 ASI:One handle 时，区块底部再写一行去 ASI:One 继续聊的入口。
 */
export function RoastSection({ entry, onRetry }: { entry: AiEntry | undefined; onRetry: () => void }) {
  const { t } = useI18n();
  const { blazeAsi1Url } = useRuntime();
  const reduced = useReducedMotion();
  // 进页面时已经到达的（例如刷新后恢复结局页）直接显示，之后到达的才升入。
  const arrivedAtMount = useRef(entry?.status === 'arrived');
  const status = entry?.status ?? 'pending';
  return (
    <section aria-labelledby="ending-roast" data-roast={status} className="flex max-w-180 flex-col gap-3 border-t border-rule pt-8">
      <div className="flex flex-col gap-1">
        <h2 id="ending-roast" className="text-title font-semibold text-ink-1">
          {t('ui.ending.roast')}
        </h2>
        <p className="text-small text-ink-2">{t('content.staff.roast.quirk')}</p>
      </div>
      <div aria-live="polite">
        {status === 'arrived' && entry ? (
          <motion.div
            initial={arrivedAtMount.current ? false : reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={spring.enter}
            className="flex flex-col gap-2"
          >
            <RichText text={entry.text ?? ''} className="text-body text-ink-1" />
            <Receipt entry={entry} />
          </motion.div>
        ) : status === 'failed' ? (
          <div className="flex items-center gap-3">
            <p className="flex min-w-0 items-center gap-2 text-body text-ink-1">
              <CircleAlert aria-hidden className="shrink-0 text-loss" />
              <span className="truncate">{t(`content.status.${entry?.statusKey ?? 'agent.undelivered'}`)}</span>
            </p>
            <Button onClick={onRetry} className="min-w-24">
              {t('ui.decision.retry')}
            </Button>
          </div>
        ) : (
          <Writing since={entry?.requestedAt} />
        )}
      </div>
      {blazeAsi1Url && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-ink-2">
          {t('ui.asi1.endingLead')}
          <AsiOneLink href={blazeAsi1Url}>{t('ui.asi1.endingCta')}</AsiOneLink>
        </p>
      )}
    </section>
  );
}

// 「Roast 正在写复盘 · Ns」：从请求发出时起算，每秒跳一次，不做动画。
function Writing({ since }: { since: string | undefined }) {
  const { t } = useI18n();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = since ? Math.max(0, Math.round((now - Date.parse(since)) / 1000)) : 0;
  return <p className="text-body text-ink-2 tabular-nums">{t('content.status.roast.writing', { seconds })}</p>;
}
