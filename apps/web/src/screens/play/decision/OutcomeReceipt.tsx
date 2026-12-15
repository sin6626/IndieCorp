import { X } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useI18n, useStaffLabels } from '../../../app/runtime.tsx';
import { entryId } from '../../../core/index.ts';
import type { DecisionOutcome, GameController, GameSnapshot, MessageKey } from '../../../core/index.ts';
import { cx } from '../../../ui/cx.ts';
import { IconButton } from '../../../ui/IconButton.tsx';
import { spring } from '../../../ui/motion.ts';
import { deltaTone, signedMoney, signedPoints } from '../shell/format.ts';

/** 心情只列变化最大的 3 个人，其余写「另 N 人」。 */
const MOOD_ROWS = 3;

type Modifier = DecisionOutcome['modifiers'][number];

// 获客、流失是倍率，写成百分比；口碑目标是加减的点数。流失降下来是好事，颜色反过来。
const modifierValue = (modifier: Modifier) =>
  modifier.kind === 'npsTarget' ? signedPoints(modifier.value) : `${signedPoints((modifier.value - 1) * 100)}%`;
const modifierTone = (modifier: Modifier) => deltaTone(modifier.kind === 'npsTarget' ? modifier.value : (modifier.value - 1) * (modifier.kind === 'churn' ? -100 : 100));

/**
 * 拍板回执：决策卡盖章收起后，在卡片原来的位置写出这次拍板的即时结果，数字全部取自 `snapshot.lastDecisionOutcome`。
 * 非零的现金、MRR、口碑、士气，裁掉的人，心情变化最大的 3 个人，新挂上的持续效果和截止日；什么都没变时写一句兜底。
 * 执行人还在写资产时右上角写「正在生成资产」，资产到了就隐去。一直留到玩家关掉或下一张决策卡出现（控制器清空）。
 */
export function OutcomeReceipt({ controller, snapshot, outcome }: { controller: GameController; snapshot: GameSnapshot; outcome: DecisionOutcome }) {
  const { t } = useI18n();
  const labels = useStaffLabels();
  const reduced = useReducedMotion();
  const titleId = useId();
  const root = useRef<HTMLElement>(null);
  // 窄屏拍板时多半滚到了卡片下半截，卡片收起后回执在视口上方：滚进粘性顶栏下面，已经露全的不动。
  useEffect(() => {
    root.current?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
    // 只在回执出现时滚一次。
  }, []);

  const { decision } = outcome;
  const base = decision.source.kind === 'fixed' ? `content.events.${decision.source.event}` : `content.crises.${decision.source.crisis}`;
  const asset = snapshot.texts.find((entry) => entry.id === entryId.asset(outcome.day));
  const generating = outcome.generatingAsset && (asset === undefined || asset.status === 'pending');

  const metrics = [
    { key: 'cash', label: t('content.export.cash'), delta: outcome.cashDelta, text: signedMoney(outcome.cashDelta) },
    { key: 'mrr', label: t('content.export.mrr'), delta: outcome.mrrDelta, text: signedMoney(outcome.mrrDelta) },
    { key: 'reputation', label: t('content.export.reputation'), delta: outcome.npsDelta, text: signedPoints(outcome.npsDelta) },
    { key: 'morale', label: t('content.export.morale'), delta: outcome.moraleDelta, text: signedPoints(outcome.moraleDelta) },
  ].filter((metric) => Math.round(metric.delta) !== 0);
  const moods = outcome.moodDeltas.filter((mood) => Math.round(mood.delta) !== 0).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  const empty = metrics.length === 0 && moods.length === 0 && outcome.modifiers.length === 0 && outcome.laidOff === null;

  return (
    <motion.section
      ref={root}
      data-receipt
      aria-labelledby={titleId}
      className="flex scroll-mt-48 scroll-mb-6 items-start gap-2 rounded-panel border border-rule bg-paper-1 py-3 pr-2 pl-4 sm:pl-6"
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
      transition={spring.enter}
    >
      <div role="status" aria-live="polite" className="flex min-w-0 flex-1 flex-col gap-3">
        <header className="flex items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col wrap-break-word">
            <h3 id={titleId} className="text-small font-medium text-ink-1">
              D{outcome.day} · {t(`${base}.title` as MessageKey)}
            </h3>
            <p className="text-small text-ink-2">{t('ui.outcome.decided', { option: outcome.optionId, title: t(`${base}.${outcome.optionId}` as MessageKey) })}</p>
          </div>
          {/* 资产到了只把提示藏起来、宽度留着：左侧标题的折行不变，回执高度不跳（护栏 11）。 */}
          {outcome.generatingAsset && (
            <span data-generating={generating || undefined} className={cx('shrink-0 text-meta leading-5 text-ink-2', !generating && 'invisible')}>
              {t('ui.outcome.generating')}
            </span>
          )}
        </header>
        {empty ? (
          <p className="text-small text-ink-2">{t('ui.outcome.none')}</p>
        ) : (
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-small tabular-nums">
            {metrics.length > 0 && (
              <Row label={t('ui.outcome.now')}>
                {metrics.map((metric) => (
                  <span key={metric.key} className="whitespace-nowrap text-ink-2">
                    {metric.label} <span className={cx('font-medium', deltaTone(metric.delta))}>{metric.text}</span>
                  </span>
                ))}
              </Row>
            )}
            {outcome.laidOff !== null && (
              <Row label={t('ui.outcome.laidOff')}>
                <span className="truncate text-ink-1">{labels.name(outcome.laidOff)}</span>
              </Row>
            )}
            {moods.length > 0 && (
              <Row label={t('ui.play.mood')}>
                {moods.slice(0, MOOD_ROWS).map((mood) => (
                  <span key={mood.staffId} className="flex min-w-0 max-w-full gap-1 text-ink-2">
                    <span className="truncate">{labels.name(mood.staffId)}</span>
                    <span className={cx('shrink-0 font-medium', deltaTone(mood.delta))}>{signedPoints(mood.delta)}</span>
                  </span>
                ))}
                {moods.length > MOOD_ROWS && <span className="whitespace-nowrap text-ink-3">{t('ui.outcome.more', { count: moods.length - MOOD_ROWS })}</span>}
              </Row>
            )}
            {outcome.modifiers.length > 0 && (
              <Row label={t('ui.outcome.lasting')}>
                {outcome.modifiers.map((modifier, index) => (
                  <span key={index} className="text-ink-2">
                    {t(modifier.kind === 'npsTarget' ? 'ui.outcome.npsTarget' : `ui.decision.effects.${modifier.kind}`)}{' '}
                    <span className={cx('font-medium', modifierTone(modifier))}>{modifierValue(modifier)}</span> {t('ui.outcome.until', { day: modifier.until })}
                  </span>
                ))}
              </Row>
            )}
          </dl>
        )}
      </div>
      <IconButton icon={X} label={t('ui.outcome.dismiss')} onClick={() => controller.dismissDecisionOutcome()} />
    </motion.section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-meta leading-5 text-ink-3">{label}</dt>
      <dd className="flex min-w-0 flex-wrap gap-x-3">{children}</dd>
    </>
  );
}
