import { useEffect, useState } from 'react';
import { useI18n } from '../app/runtime.tsx';
import { isExternal, profileUrl } from '../core/index.ts';
import type { AiEntry } from '../core/index.ts';

/** PRD 7.1：uAgent 地址显示前 10 位和后 4 位。 */
export function shortAddress(address: string): string {
  return `${address.slice(0, 10)}…${address.slice(-4)}`;
}

const Dot = () => <span aria-hidden>·</span>;

/**
 * AI 文本下方的等宽回执行（UI 2.1）：地址（点开 Agentverse 资料页）· 推理来源 · 耗时 · 送达状态，
 * 文本语言与界面语言不同时再加语言标签（PRD 13）。`address` 是人才市场里的地址，文本还没到达时用它。
 */
export function Receipt({ entry, address }: { entry: AiEntry; address?: string | undefined }) {
  const { lang, t } = useI18n();
  const { meta } = entry;
  const where = meta?.address ?? address;
  // 认来源时也看推理来源：修复前存下的私聊收录没有 `external` 标记，只有 `inferenceSource: 'external'`。
  const external = Boolean(meta) && isExternal(entry);
  const delivery =
    entry.status === 'failed'
      ? t('ui.receipt.undelivered')
      : entry.status === 'arrived' || entry.ackAt
        ? t('content.status.agent.delivered')
        : t('ui.receipt.sending');
  return (
    <p className="flex flex-wrap items-center gap-x-2 font-mono text-meta text-ink-3">
      {where ? (
        <a
          href={profileUrl(where)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t('ui.receipt.profile', { address: where })}
          className="relative -my-1 py-1 text-accent underline-offset-2 hover:underline"
        >
          {shortAddress(where)}
        </a>
      ) : (
        <span>—</span>
      )}
      {meta && !external && (
        <>
          <Dot />
          <span>{meta.inferenceSource === 'local-sim' ? t('ui.receipt.localSim') : meta.inferenceSource}</span>
        </>
      )}
      {meta && (
        <>
          <Dot />
          <span>{(meta.latencyMs / 1000).toFixed(1)}s</span>
        </>
      )}
      {!external && (
        <>
          <Dot />
          <span>{delivery}</span>
        </>
      )}
      {meta && meta.lang !== lang && (
        <span className="rounded-tag bg-paper-2 px-1 font-sans text-ink-2">
          <span className="sr-only">{t('ui.receipt.original', { lang: t(`ui.languages.${meta.lang}`) })}</span>
          <span aria-hidden>{t(`ui.languages.${meta.lang}`)}</span>
        </span>
      )}
      {/* PRD 8.x：外部开发者的 Agent 写的文本标注「内容由外部开发者的 Agent 生成」，替代推理来源与「已送达」（文本已到达）。
          窄屏独占第 2 行，立场区给回执留的 2 行放得下；宽屏接在同一行。 */}
      {external && (
        <span data-external-content className="basis-full font-sans sm:basis-auto">
          <span aria-hidden className="max-sm:hidden">
            ·{' '}
          </span>
          {t('content.hints.externalContent')}
        </span>
      )}
    </p>
  );
}

/** 「思考中 · Ns」：从请求发出（或服务端受理）的时间起算，每秒跳一次，不做动画（UI 3.8）。 */
export function Thinking({ since }: { since: string | undefined }) {
  const { t } = useI18n();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = since ? Math.max(0, Math.round((now - Date.parse(since)) / 1000)) : 0;
  return <span>{t('content.status.agent.thinking', { seconds })}</span>;
}
