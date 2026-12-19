import { CircleCheck, History, X } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { Fragment, useEffect, useId, useRef, type ReactNode } from 'react';
import { useI18n, useStaffLabels } from '../../../app/runtime.tsx';
import { entryId } from '../../../core/index.ts';
import type { AiEntry, DecisionOutcome, GameController, GameSnapshot, MessageKey } from '../../../core/index.ts';
import { cx } from '../../../ui/cx.ts';
import { IconButton } from '../../../ui/IconButton.tsx';
import { spring } from '../../../ui/motion.ts';
import { ASSET_STAGE_LABEL, assetStage } from '../assetStatus.ts';
import type { AssetStage } from '../assetStatus.ts';
import { deltaTone, signedMoney, signedPoints } from '../shell/format.ts';
import { useSeconds } from './Stance.tsx';

/** 心情只列变化最大的 3 个人，其余写「另 N 人」。 */
const MOOD_ROWS = 3;

type Modifier = DecisionOutcome['modifiers'][number];

// 获客、流失是倍率，写成百分比；口碑目标是加减的点数。流失降下来是好事，颜色反过来。
const modifierValue = (modifier: Modifier) =>
  modifier.kind === 'npsTarget' ? signedPoints(modifier.value) : `${signedPoints((modifier.value - 1) * 100)}%`;
const modifierTone = (modifier: Modifier) => deltaTone(modifier.kind === 'npsTarget' ? modifier.value : (modifier.value - 1) * (modifier.kind === 'churn' ? -100 : 100));

/**
 * 这次拍板动到的指标，每项写成一行因果：「即时 → 截至最近一次日终」。两段相加就是拍板前到最近一次日终的总变化，
 * 例如 D4 口碑当场 +6、之后三次日终向目标回落 −7，D7 指标条上还是 55。
 */
function effectsOf(outcome: DecisionOutcome) {
  const later = outcome.betweenDaysDeltas;
  const effects: { key: string; label: MessageKey; now: number; later: number; format: (value: number) => string }[] = [
    { key: 'cash', label: 'content.export.cash', now: outcome.cashDelta, later: later.cash, format: signedMoney },
    { key: 'mrr', label: 'content.export.mrr', now: outcome.mrrDelta, later: later.mrr, format: signedMoney },
    { key: 'nps', label: 'content.export.reputation', now: outcome.npsDelta, later: later.nps, format: signedPoints },
    { key: 'morale', label: 'content.export.morale', now: outcome.moraleDelta, later: later.morale, format: signedPoints },
  ];
  // 只挂了持续效果的选择当场不改数，效果在之后几天才出来：口碑目标看口碑，获客和流失看 MRR。
  const lasting = new Set<string>(outcome.modifiers.map((modifier) => (modifier.kind === 'npsTarget' ? 'nps' : 'mrr')));
  return effects.filter((effect) => Math.round(effect.now) !== 0 || lasting.has(effect.key));
}

/** 最近一次量到的是哪天的日终；拍板当天还没日终时为 null。 */
const lastDayEnd = (outcome: DecisionOutcome) => (outcome.betweenDays > 0 ? outcome.day + outcome.betweenDays - 1 : null);

const sourceKey = (outcome: DecisionOutcome) =>
  outcome.decision.source.kind === 'fixed' ? `content.events.${outcome.decision.source.event}` : `content.crises.${outcome.decision.source.crisis}`;

/**
 * 拍板回执（v7 改版，回应「D7 时还以为 D4 卡没点上」）：决策卡盖章收起后，在今日概况下面写出这次拍板的结果。
 * 外观刻意和决策卡分开：paper-2 底、无边框、紧凑，标题是「已拍板 · D4」标签加选中的选项，事件名降为次要。
 * 改动了的指标每项一行「即时 → 截至 D{n} 日终」，这一行从第一帧就在（日终前写「D{n} 日终后」），日终只换数字、不增高。
 * 执行人写资产时最后一行写真实进度：执行人、发送 / 等 uAgent 回执 / 撰写中、已等几秒，到达或失败后原位换成结果。
 * 一直留到玩家关掉或下一次拍板换成新的（控制器）；下一张决策卡出现时由卡片顶部的回顾条接着讲。
 */
export function OutcomeReceipt({ controller, snapshot, outcome }: { controller: GameController; snapshot: GameSnapshot; outcome: DecisionOutcome }) {
  const { t } = useI18n();
  const labels = useStaffLabels();
  const reduced = useReducedMotion();
  const titleId = useId();
  const root = useRef<HTMLElement>(null);
  // 窄屏拍板时多半滚到了卡片下半截，卡片收起后回执在视口上方：滚进粘性顶栏下面，上方留出日历状态那一句（scroll-mt-56），已经露全的不动。
  useEffect(() => {
    root.current?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
    // 只在回执出现时滚一次。
  }, []);

  const base = sourceKey(outcome);
  const effects = effectsOf(outcome);
  const dayEnd = lastDayEnd(outcome);
  const moods = outcome.moodDeltas.filter((mood) => Math.round(mood.delta) !== 0).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  const empty = effects.length === 0 && moods.length === 0 && outcome.modifiers.length === 0 && outcome.laidOff === null;
  const asset = snapshot.texts.find((entry) => entry.id === entryId.asset(outcome.day));

  return (
    <motion.section
      ref={root}
      data-receipt
      aria-labelledby={titleId}
      className="flex scroll-mt-56 scroll-mb-6 items-start gap-2 rounded-panel bg-paper-2 py-3 pr-2 pl-4 sm:pl-6"
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
      transition={spring.enter}
    >
      <div role="status" aria-live="polite" className="flex min-w-0 flex-1 flex-col gap-3">
        <header className="flex min-w-0 flex-col gap-1 wrap-break-word">
          <p className="flex min-w-0 items-center gap-2 text-meta leading-5 text-ink-2">
            <span className="inline-flex shrink-0 items-center gap-1 rounded-tag bg-accent-soft px-1.5 font-medium text-accent">
              <CircleCheck aria-hidden size={14} />
              {t('ui.decision.stamped', { day: outcome.day })}
            </span>
            <span className="truncate">{t(`${base}.title` as MessageKey)}</span>
          </p>
          <h3 id={titleId} className="text-small font-medium text-ink-1">
            {outcome.optionId} · {t(`${base}.${outcome.optionId}` as MessageKey)}
          </h3>
        </header>
        {empty && <p className="text-small text-ink-2">{t('ui.outcome.none')}</p>}
        {(!empty || outcome.generatingAsset) && (
          // 数字每次日终都换、资产秒数每秒都跳：这一块不进播报，只播报资产阶段的变化（下面的 aria-live）。
          <dl aria-live="off" className="grid grid-cols-[auto_auto_auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-small tabular-nums">
            {effects.length > 0 && (
              <>
                <dt />
                <dd className="text-right text-meta leading-5 text-ink-3">{t('ui.outcome.now')}</dd>
                <dd aria-hidden />
                <dd className="truncate text-meta leading-5 text-ink-3">
                  {dayEnd === null ? t('ui.outcome.after', { day: outcome.day }) : t('ui.outcome.by', { day: dayEnd })}
                </dd>
              </>
            )}
            {effects.map((effect) => (
              <Fragment key={effect.key}>
                <dt className="text-meta leading-5 text-ink-3">{t(effect.label)}</dt>
                <dd className={cx('text-right font-medium whitespace-nowrap', deltaTone(effect.now))}>{effect.format(effect.now)}</dd>
                <dd aria-hidden className="text-ink-3">
                  →
                </dd>
                <dd className={cx('whitespace-nowrap', dayEnd === null ? 'text-ink-3' : `font-medium ${deltaTone(effect.later)}`)}>
                  {dayEnd === null ? '…' : effect.format(effect.later)}
                </dd>
              </Fragment>
            ))}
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
            {outcome.generatingAsset && (
              <Row label={t('ui.outcome.asset')}>
                <AssetProgress entry={asset} />
              </Row>
            )}
          </dl>
        )}
      </div>
      <IconButton icon={X} label={t('ui.outcome.dismiss')} onClick={() => controller.dismissDecisionOutcome()} className="hover:bg-paper-3!" />
    </motion.section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-meta leading-5 text-ink-3">{label}</dt>
      <dd className="col-span-3 flex min-w-0 flex-wrap gap-x-3">{children}</dd>
    </>
  );
}

const DOT = {
  sending: 'bg-accent',
  queued: 'bg-accent',
  writing: 'bg-accent',
  saved: 'bg-profit',
  incomplete: 'bg-warn-mark',
  failed: 'bg-loss',
} satisfies Record<AssetStage, string>;

/** 资产行：单行截断，阶段换字不换高；等待中的圆点慢慢呼吸，秒数从请求时间起算（编排服务受理后换成服务端时间）。 */
function AssetProgress({ entry }: { entry: AiEntry | undefined }) {
  const { t } = useI18n();
  const labels = useStaffLabels();
  const reduced = useReducedMotion();
  const seconds = useSeconds(entry?.requestedAt);
  const stage = assetStage(entry);
  const waiting = stage === 'sending' || stage === 'queued' || stage === 'writing';
  return (
    <span data-asset-stage={stage} className="flex min-w-0 items-center gap-2 text-ink-2">
      <motion.span
        aria-hidden
        className={cx('size-1.5 shrink-0 rounded-full', DOT[stage])}
        animate={{ opacity: waiting && !reduced ? [1, 0.3, 1] : 1 }}
        transition={waiting && !reduced ? { duration: 1.6, repeat: Infinity, ease: 'easeInOut' } : { duration: 0 }}
      />
      <span aria-live="polite" className="truncate">
        {entry && `${labels.name(entry.agentId)} · `}
        {t(ASSET_STAGE_LABEL[stage])}
      </span>
      {waiting && entry?.requestedAt && <span className="shrink-0 text-ink-3">· {t('ui.outcome.seconds', { seconds })}</span>}
    </span>
  );
}

/**
 * 下一张决策卡顶部的上次拍板回顾（v7）：和危机原因条、来源条一样随卡片一起出现，内容由卡片挂载时定下，之后不插入、不移除。
 * 一行写完上次拍板改动了的指标「即时 → 截至 D{n} 日终」，选手在 D7 看到口碑 55 时能对上 D4 的 +6 和之后的 −7。
 */
export function RecapBand({ outcome }: { outcome: DecisionOutcome }) {
  const { t } = useI18n();
  const effects = effectsOf(outcome);
  const dayEnd = lastDayEnd(outcome);
  if (effects.length === 0 || dayEnd === null) return null;
  return (
    <p
      data-recap={outcome.day}
      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-rule bg-paper-2 px-4 py-2 text-small text-ink-2 tabular-nums first:rounded-t-panel sm:px-6"
    >
      <span className="flex items-center gap-2 font-medium text-ink-1">
        <History aria-hidden size={16} className="shrink-0 text-ink-2" />
        {t('ui.outcome.recap', { day: outcome.day, option: outcome.optionId })}
      </span>
      {effects.map((effect) => (
        <span key={effect.key} className="whitespace-nowrap">
          {t(effect.label)} <span className={cx('font-medium', deltaTone(effect.now))}>{effect.format(effect.now)}</span>
          <span className="text-ink-3"> → </span>
          <span className={cx('font-medium', deltaTone(effect.later))}>{effect.format(effect.later)}</span>
        </span>
      ))}
      <span className="text-meta text-ink-3">
        {t('ui.outcome.now')} → {t('ui.outcome.by', { day: dayEnd })}
      </span>
    </p>
  );
}
