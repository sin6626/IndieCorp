import { Circle, CircleCheck, CircleDashed, CircleX } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useState } from 'react';
import { useI18n } from '../../app/runtime.tsx';
import { STEP_KEYS } from '../../core/index.ts';
import type { ListingSnapshot } from '../../core/index.ts';
import { cx } from '../../ui/cx.ts';
import { spring } from '../../ui/motion.ts';
import { AgentLink } from '../play/drawers/AgentLink.tsx';

type Step = NonNullable<ListingSnapshot['steps'][number]>;

// 1 秒内写到百分之一秒（本机几十毫秒的步骤不显示成 0.0s），之后一位小数。
const seconds = (ms: number) => `${(Math.max(0, ms) / 1000).toFixed(ms < 1000 ? 2 : 1)}s`;

/** 正在进行的那一步每 100ms 重算一次已用时；没有进行中的步骤时不跑定时器。 */
function useNow(active: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

/**
 * 握手 5 步表（PRD 11.2，UI 3.8「外部 Agent 握手」「握手失败」）：格式、查重、解析地址、Ping、试面试。
 * 每行定高：步骤名与「已用时 / 时限」一行，下面 2 行预留给状态或失败原因，进度条压在行底，6 种失败原因长短不同也不改变行高。
 * 进度条按真实耗时线性增长，是信息不是装饰，所以不走动效、减弱动效时照样前进。
 */
export function HandshakeSteps({ snapshot, agent }: { snapshot: ListingSnapshot; agent: { address: string; name: string } }) {
  const { t } = useI18n();
  const now = useNow(snapshot.steps.some((step) => step?.result === 'running'));
  const settled = snapshot.phase === 'listed' || snapshot.phase === 'failed';
  return (
    <section aria-labelledby="handshake-title" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 id="handshake-title" className="text-title font-semibold text-ink-1">
          {t('ui.listAgent.steps')}
        </h2>
        <p className="text-small text-ink-2">{t('ui.listAgent.stepsHint')}</p>
      </div>
      <ol className="flex flex-col divide-y divide-rule border-y border-rule">
        {STEP_KEYS.map((key, index) => {
          const step = snapshot.steps[index] ?? null;
          const result = step?.result ?? (settled ? 'skipped' : 'waiting');
          return (
            <li key={key} data-step={index + 1} data-result={result} className="relative grid h-22 grid-cols-[20px_minmax(0,1fr)_auto] content-start gap-x-3 gap-y-1 py-3">
              <span className="flex h-6 items-center">
                <StepIcon key={result} result={result} />
              </span>
              <span className={cx('h-6 truncate text-body font-medium', result === 'fail' ? 'text-loss' : result === 'skipped' ? 'text-ink-3' : 'text-ink-1')}>
                {index + 1}. {t(`content.listing.steps.${key}`)}
              </span>
              <span aria-hidden className="h-6 min-w-[11ch] text-right font-mono text-meta leading-6 text-ink-2 tabular-nums">
                {step && elapsedLabel(step, now)}
              </span>
              <p className={cx('col-span-2 col-start-2 line-clamp-2 h-9 text-meta', LINE_TONE[result])}>
                <StepLine step={step} result={result} agent={agent} />
              </p>
              {step?.timeLimitMs && <Progress step={step} now={now} />}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

const LINE_TONE = { waiting: 'text-ink-3', skipped: 'text-ink-3', running: 'text-ink-2', pass: 'text-verified', fail: 'text-loss' } as const;

function elapsedLabel(step: Step, now: number): string {
  const end = step.finishedAt ? Date.parse(step.finishedAt) : now;
  const elapsed = seconds(end - Date.parse(step.startedAt));
  return step.timeLimitMs ? `${elapsed} / ${step.timeLimitMs / 1000}s` : elapsed;
}

// 重复地址按 PRD 11.2 第 2 步再写「该 Agent 已上架」，并链到它的 Agentverse 资料页。
function StepLine({ step, result, agent }: { step: Step | null; result: keyof typeof LINE_TONE; agent: { address: string; name: string } }) {
  const { t } = useI18n();
  if (result === 'waiting' || result === 'skipped') return t(`ui.listAgent.${result}`);
  if (!step || result === 'running') return t('ui.listAgent.running');
  if (step.reason === 'duplicate')
    return (
      <>
        {t('content.listing.reasons.duplicate')} · {t('content.hints.alreadyListed')} <AgentLink address={agent.address} name={agent.name} />
      </>
    );
  if (result === 'fail') return step.reason ? t(`content.listing.reasons.${step.reason}`) : t('ui.listAgent.failedNote');
  if (step.step === 4) return t(step.ackReceived ? 'ui.listAgent.acked' : 'ui.listAgent.noAck');
  if (step.step === 5) return t('ui.listAgent.replied');
  return t('ui.listAgent.passed');
}

// 通过时 check 用 stamp 弹簧弹入（scale 1.35 → 1，透明度 80ms 线性）；减弱动效只淡入。
function StepIcon({ result }: { result: keyof typeof LINE_TONE }) {
  const reduced = useReducedMotion();
  if (result === 'pass' || result === 'fail') {
    const Icon = result === 'pass' ? CircleCheck : CircleX;
    return (
      <motion.span
        initial={{ scale: reduced ? 1 : 1.35, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ ...spring.stamp, opacity: { duration: 0.08, ease: 'linear' } }}
        className={cx('flex', result === 'pass' ? 'text-verified' : 'text-loss')}
      >
        <Icon aria-hidden size={20} />
      </motion.span>
    );
  }
  const Icon = result === 'running' ? CircleDashed : Circle;
  return <Icon aria-hidden size={20} className={result === 'running' ? 'text-ink-1' : 'text-ink-3'} />;
}

/** 行底 2px 细条：轨道 paper-3，已用时 / 时限按比例填充；结束后停在实际用时的比例上，通过 verified、失败 loss。 */
function Progress({ step, now }: { step: Step; now: number }) {
  const limit = step.timeLimitMs ?? 1;
  const end = step.finishedAt ? Date.parse(step.finishedAt) : now;
  const ratio = Math.min(1, Math.max(0, (end - Date.parse(step.startedAt)) / limit));
  return (
    <span aria-hidden className="absolute right-0 bottom-1 left-8 h-0.5 bg-paper-3">
      <span
        className={cx('block h-full origin-left', step.result === 'pass' ? 'bg-verified' : step.result === 'fail' ? 'bg-loss' : 'bg-ink-2')}
        style={{ transform: `scaleX(${ratio})` }}
      />
    </span>
  );
}
