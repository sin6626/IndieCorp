import { FIXED_DECISIONS } from '@indiecorp/engine';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../app/runtime.tsx';
import type { DecisionView } from '@indiecorp/engine';
import type { GameController, GameSnapshot, MessageKey } from '../../../core/index.ts';
import { spring } from '../../../ui/motion.ts';

/** 阶段横幅显示 2 秒，日历不暂停（UI 3.8）。 */
const BANNER_MS = 2000;

/**
 * 主舞台「今日」：顶部是阶段横幅，下面是决策卡插槽（决策日）或今日概况。
 * 决策卡插槽目前是能拍板的最小入口，供日历推进自查；N15 换成完整决策卡。
 */
export function TodayPanel({ controller, snapshot }: { controller: GameController; snapshot: GameSnapshot }) {
  const { t } = useI18n();
  const { state, derived, decision, ending } = snapshot;
  const next = FIXED_DECISIONS.find((item) => item.day > state.day);
  return (
    <section aria-labelledby="today-title" className="relative flex flex-col gap-4">
      <StageBanner stage={derived.stage} />
      <header className="flex h-10 flex-col justify-center">
        <h2 id="today-title" className="text-title font-semibold text-ink-1">
          {t('ui.play.today', { day: state.day })}
        </h2>
      </header>
      {ending ? (
        <p className="text-emph font-medium text-ink-1">
          {t('ui.play.over')} · {t(`content.endings.${ending.code}.name`)}
        </p>
      ) : decision ? (
        <DecisionSlot controller={controller} decision={decision} />
      ) : (
        <p className="text-body text-ink-2">
          {next
            ? t('ui.play.running', { day: next.day, title: t(`content.events.${next.event}.title`) })
            : t('ui.play.noMoreDecisions')}
        </p>
      )}
    </section>
  );
}

// 决策卡插槽（N15 替换）：唯一一层面板，选项是发丝线分隔的行。
function DecisionSlot({ controller, decision }: { controller: GameController; decision: DecisionView }) {
  const { t } = useI18n();
  const base = decision.source.kind === 'fixed' ? `content.events.${decision.source.event}` : `content.crises.${decision.source.crisis}`;
  const act = decision.source.kind === 'fixed' ? 'decide' : 'decideCrisis';
  return (
    <div className="flex flex-col rounded-panel border border-rule bg-paper-1">
      <h3 className="px-6 pt-6 pb-4 text-headline font-semibold text-ink-1">
        D{decision.day} · {t(`${base}.title` as MessageKey)}
      </h3>
      <div className="flex flex-col divide-y divide-rule border-t border-rule">
        {decision.options.map((option) => (
          <button
            key={option.id}
            type="button"
            disabled={option.disabled}
            onClick={() => controller.act({ type: act, option: option.id })}
            className="px-6 py-3 text-left text-emph font-medium text-ink-1 transition-surface last:rounded-b-panel hover:bg-paper-2 disabled:cursor-not-allowed disabled:text-ink-2"
          >
            {option.id} · {t(`${base}.${option.id}` as MessageKey)}
          </button>
        ))}
      </div>
    </div>
  );
}

// 进入新阶段时在主舞台顶部淡入 40px 横幅，2 秒后淡出；不接收指针，不盖住任何控件。
function StageBanner({ stage }: { stage: number }) {
  const { t } = useI18n();
  const seen = useRef(stage);
  const [shown, setShown] = useState<number | null>(null);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (stage <= seen.current) return;
    seen.current = stage;
    setShown(stage);
    const timer = setTimeout(() => setShown(null), BANNER_MS);
    return () => clearTimeout(timer);
  }, [stage]);
  return (
    <AnimatePresence>
      {shown !== null && (
        <motion.div
          key={shown}
          role="status"
          className="pointer-events-none absolute inset-x-0 top-0 z-1 flex h-10 items-center rounded-control border border-rule-strong bg-paper-1 px-4 text-small font-medium text-ink-1"
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={spring.enter}
        >
          {t('ui.play.stage', { n: shown, name: t(`content.stages.stage${shown}` as MessageKey) })}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
