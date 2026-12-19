import { DYNAMIC_DAYS, FIXED_DECISIONS, RULE_FEATURES } from '@indiecorp/engine';
import type { DecisionView, OptionId } from '@indiecorp/engine';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../app/runtime.tsx';
import type { Play } from '../../../app/runtime.tsx';
import { DECISION_RESUME_DELAY_MS } from '../../../core/index.ts';
import type { GameController, GameSnapshot, MessageKey } from '../../../core/index.ts';
import { spring } from '../../../ui/motion.ts';
import { DecisionCard } from '../decision/DecisionCard.tsx';
import { OutcomeReceipt } from '../decision/OutcomeReceipt.tsx';
import { Formulas } from '../Formulas.tsx';

/** 阶段横幅显示 2 秒，日历不暂停（UI 3.8）。 */
const BANNER_MS = 2000;

/**
 * 主舞台「今日」：顶部是阶段横幅，下面是决策卡（决策日）或今日概况。
 * 拍板后引擎里的决策立刻了结，这里留住那张卡 1 秒盖章（与控制器拍板后的 1 秒停顿同步），然后收起，换成日历状态和拍板回执：
 * 盖章那 1 秒里不往卡片上方插东西，选项和确认拍板条不被挤动（护栏 10）。
 */
export function TodayPanel({ play, controller, snapshot }: { play: Play; controller: GameController; snapshot: GameSnapshot }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const { state, derived, decision, ending, lastDecisionOutcome: outcome } = snapshot;
  const next = FIXED_DECISIONS.find((item) => item.day > state.day);
  // v4 起 D4~D28 的 8 个决策日到当天才按阵容和经营态势抽事件：预告只写日子，不写可能抽不到的经典标题。
  const drawn = next !== undefined && RULE_FEATURES[state.rules].dynamicEvents && DYNAMIC_DAYS.includes(next.day);
  // 与顶栏「暂停 / 继续日历」按钮同源：只看手动暂停，抽屉打开和拍板后 1 秒的自动停顿不改这句话。
  const paused = snapshot.clock.manualPause;
  const [closing, setClosing] = useState<{ view: DecisionView; option: OptionId } | null>(null);
  useEffect(() => {
    if (!closing) return;
    const timer = setTimeout(() => setClosing(null), DECISION_RESUME_DELAY_MS);
    return () => clearTimeout(timer);
  }, [closing]);
  const card = decision ?? closing?.view ?? null;
  // 先记下收起状态再拍板：引擎了结决策的同一次渲染里卡片还在，盖章、1 秒后收起。
  const decide = (view: DecisionView, option: OptionId) => {
    setClosing({ view, option });
    controller.act({ type: view.source.kind === 'fixed' ? 'decide' : 'decideCrisis', option });
    // 现金告急 C「协商裁员 1 人」：决策还没了结，等选裁员对象（卡片进入第 2 步），这时不盖章、不收起。
    if (controller.getSnapshot().decision?.awaitingLayoffTarget) setClosing(null);
  };
  const layoff = (view: DecisionView, option: OptionId, staffId: string) => {
    setClosing({ view: { ...view, awaitingLayoffTarget: false }, option });
    controller.act({ type: 'layoff', staffId });
  };
  return (
    <section aria-labelledby="today-title" className="relative flex flex-col gap-4">
      <StageBanner stage={derived.stage} />
      <header className="flex h-10 items-center justify-between gap-3">
        <h2 id="today-title" className="text-title font-semibold text-ink-1">
          {t('ui.play.today', { day: state.day })}
        </h2>
        {/* 有决策卡时，「公式」入口放在卡片正上方这一行的右端：行高固定 40px、右侧本来空着，不占决策卡标题的宽度。 */}
        {!ending && card && <Formulas rules={state.rules} />}
      </header>
      {/* 卡片收起后才出现今日概况，两者不同时占位。 */}
      <AnimatePresence mode="wait">
        {ending ? (
          <p key="over" className="text-emph font-medium text-ink-1">
            {t('ui.play.over')} · {t(`content.endings.${ending.code}.name`)}
          </p>
        ) : card ? (
          <motion.div
            key={`decision-${card.day}`}
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
            transition={spring.enter}
          >
            <DecisionCard
              play={play}
              snapshot={snapshot}
              view={card}
              decided={closing?.option ?? null}
              onDecide={(option) => decide(card, option)}
              onLayoff={(option, staffId) => layoff(card, option, staffId)}
            />
          </motion.div>
        ) : (
          // 日历状态和下一个决策日写在最上面，上次拍板的回执排在它下面：一眼先看到「现在在等 D7」，回执关掉时这句也不跳。
          <motion.div key="running" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col gap-4">
            <p className="text-body text-ink-2">
              {!next
                ? t(paused ? 'ui.play.pausedNoMore' : 'ui.play.noMoreDecisions')
                : drawn
                  ? t(paused ? 'ui.play.pausedDrawn' : 'ui.play.runningDrawn', { day: next.day })
                  : t(paused ? 'ui.play.paused' : 'ui.play.running', { day: next.day, title: t(`content.events.${next.event}.title`) })}
            </p>
            <AnimatePresence>
              {outcome && <OutcomeReceipt key={outcome.day} controller={controller} snapshot={snapshot} outcome={outcome} />}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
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
