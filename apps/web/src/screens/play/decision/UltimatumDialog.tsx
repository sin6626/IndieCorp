import { AlertDialog } from '@base-ui/react/alert-dialog';
import type { UltimatumChoice, UltimatumView } from '@indiecorp/engine';
import { CircleAlert, TriangleAlert } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef } from 'react';
import type { ReactNode, RefObject } from 'react';
import { useI18n, useStaffLabels } from '../../../app/runtime.tsx';
import type { Play } from '../../../app/runtime.tsx';
import { entryId, formatMoney } from '../../../core/index.ts';
import type { GameController, GameSnapshot } from '../../../core/index.ts';
import { Button } from '../../../ui/Button.tsx';
import { cx } from '../../../ui/cx.ts';
import { spring } from '../../../ui/motion.ts';
import { Receipt, Thinking } from '../../../ui/Receipt.tsx';
import { RichText } from '../../../ui/RichText.tsx';
import { Tooltip } from '../../../ui/Tooltip.tsx';
import { VerifiedBadge } from '../drawers/External.tsx';

/**
 * 人事摊牌（PRD 6.8，UI 2.6）：引擎进入摊牌阶段时弹出，日历由引擎暂停；不能点遮罩或按 Esc 关掉，必须选 1 个处理。
 * 同一天多人时引擎按心情从低到高排队，处理完一人内容就换成下一人（重新写离职信），全部处理完对话框关闭、日历 1 秒后恢复。
 * 离职信在定高区里替换（思考中 / 到达 / 发言未送达 + 重试），3 个处理按钮从一开始就能点，不等离职信。
 */
export function UltimatumDialog({ play, controller, snapshot }: { play: Play; controller: GameController; snapshot: GameSnapshot }) {
  const current = snapshot.ending ? null : snapshot.ultimatum;
  // 关闭动画期间保留最后一人的内容，不提前变空。
  const last = useRef<UltimatumView | null>(current);
  if (current) last.current = current;
  const view = current ?? last.current;
  // 打开时焦点落在离职信区（可滚动、可读），不落在第 1 个处理按钮上，免得一个回车就提价留人。
  const letterRef = useRef<HTMLDivElement>(null);
  return (
    <AlertDialog.Root open={current !== null}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="fixed inset-0 bg-scrim transition-opacity duration-240 data-starting-style:opacity-0 data-ending-style:opacity-0 supports-[-webkit-touch-callout:none]:absolute" />
        <AlertDialog.Popup
          data-ultimatum
          initialFocus={letterRef}
          className="fixed top-1/2 left-1/2 flex max-h-[85dvh] w-[calc(100vw-32px)] max-w-120 -translate-1/2 flex-col overflow-y-auto overscroll-contain rounded-panel bg-paper-1 p-6 shadow-float outline-none transition-[opacity,scale] duration-240 ease-ledger data-starting-style:opacity-0 data-ending-style:opacity-0 motion-safe:data-starting-style:scale-98 motion-safe:data-ending-style:scale-98"
        >
          {view && <Content key={`${snapshot.state.day}:${view.staffId}`} play={play} controller={controller} snapshot={snapshot} view={view} letterRef={letterRef} />}
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

function Content({ play, controller, snapshot, view, letterRef }: { play: Play; controller: GameController; snapshot: GameSnapshot; view: UltimatumView; letterRef: RefObject<HTMLDivElement | null> }) {
  const { t } = useI18n();
  const labels = useStaffLabels();
  const reduced = useReducedMotion();
  const { state } = snapshot;
  const employee = state.staff.find((item) => item.profile.id === view.staffId);
  const name = labels.name(view.staffId);
  const mood = Math.round(view.mood);
  const letterId = entryId.resignation(state.day, view.staffId);
  const letter = snapshot.texts.find((entry) => entry.id === letterId);
  const choose = (choice: UltimatumChoice) => controller.resolveUltimatum(choice);
  // 同一天下一位员工接上时，焦点也移到新的离职信区。
  useEffect(() => letterRef.current?.focus({ preventScroll: true }), [letterRef]);
  const last = state.staff.length === 1;

  return (
    // 换下一位员工时整块内容淡入（不做位移以外的跳动）。
    <motion.div initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={spring.enter} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <AlertDialog.Title className="flex flex-wrap items-center gap-x-2 gap-y-1 text-title font-semibold text-ink-1">
          {t('content.ultimatum.title', { name })}
          {employee?.profile.external && <VerifiedBadge />}
        </AlertDialog.Title>
        <AlertDialog.Description render={<div />} className="flex flex-wrap items-center gap-x-2 text-small text-ink-2">
          <span>{labels.role(view.staffId, employee?.profile.role)}</span>
          <span aria-hidden>·</span>
          <span data-mood className="inline-flex items-center gap-1 text-warn">
            <TriangleAlert aria-hidden size={14} className="text-warn-mark" />
            {t('ui.ultimatum.mood', { mood })}
          </span>
          {employee && (
            <>
              <span aria-hidden>·</span>
              <span>{t('ui.lineup.perDay', { amount: formatMoney(employee.dailyRate) })}</span>
            </>
          )}
        </AlertDialog.Description>
        {view.waiting.length > 0 && <p className="text-meta text-ink-3">{t('content.ultimatum.waiting', { count: view.waiting.length })}</p>}
      </div>

      {/* 离职信定高区：生成中、到达、失败都在里面替换，长信在区内滚动，下面的按钮不被推动。 */}
      <section aria-label={t('content.ultimatum.letter')} className="flex flex-col gap-1">
        <h3 className="text-meta text-ink-3">{t('content.ultimatum.letter')}</h3>
        <div ref={letterRef} tabIndex={0} data-letter={letter?.status ?? 'pending'} className="h-44 overflow-y-auto rounded-control border border-rule bg-paper-0 px-3 py-2 text-body text-ink-2">
          {letter?.status === 'arrived' ? (
            <div className="flex flex-col gap-2">
              <RichText text={letter.text ?? ''} className="text-body text-ink-1" />
              <Receipt entry={letter} address={labels.address(view.staffId)} />
            </div>
          ) : letter?.status === 'failed' ? (
            <div className="flex flex-col items-start gap-2">
              <p className="flex items-center gap-2 text-ink-1">
                <CircleAlert aria-hidden className="shrink-0 text-loss" />
                {t(`content.status.${letter.statusKey ?? 'agent.undelivered'}`)}
              </p>
              <Button data-anchor="letter-retry" onClick={() => play.flows.retry(letterId)} className="min-w-24">
                {t('ui.decision.retry')}
              </Button>
            </div>
          ) : (
            <Thinking since={letter?.requestedAt} />
          )}
        </div>
      </section>

      <div className="flex flex-col gap-2">
        <Choice anchor="raise" title={t('content.ultimatum.raise')} onClick={() => choose('raise')}>
          {t('content.ultimatum.raiseDetail', { from: formatMoney(employee?.dailyRate ?? 0), to: formatMoney(view.raisedRate) })}
        </Choice>
        <Choice
          anchor="mediate"
          title={t('content.ultimatum.mediate')}
          disabled={!view.canMediate}
          reason={view.canMediate ? null : t('content.ultimatum.mediationUsed', { name })}
          onClick={() => choose('mediate')}
        >
          {view.canMediate ? t('content.ultimatum.mediateDetail') : t('content.ultimatum.mediationUsed', { name })}
        </Choice>
        <Choice anchor="release" title={t('content.ultimatum.release')} destructive onClick={() => choose('release')}>
          {last ? t('ui.ultimatum.lastEmployee', { name }) : t('content.ultimatum.releaseDetail', { name })}
        </Choice>
      </div>
    </motion.div>
  );
}

/**
 * 一个处理选项：整块是按钮，标题 + 后果说明。放手按破坏性操作写 loss 色（UI 2.6）。
 * 不可用时用 `aria-disabled` 而不是 `disabled`：原生禁用的按钮收不到悬停和焦点，Tooltip 就出不来；原因同时写在说明里。
 */
function Choice({ anchor, title, disabled, destructive, reason, onClick, children }: { anchor: string; title: string; disabled?: boolean; destructive?: boolean; reason?: string | null; onClick: () => void; children: ReactNode }) {
  const button = (
    <button
      type="button"
      data-anchor={anchor}
      aria-disabled={disabled || undefined}
      onClick={() => !disabled && onClick()}
      className={cx(
        'flex w-full flex-col items-start gap-0.5 rounded-control border px-4 py-3 text-left transition-surface',
        disabled ? 'cursor-not-allowed border-rule bg-paper-2 text-ink-3' : destructive ? 'border-loss text-loss hover:bg-loss-soft' : 'border-rule-strong text-ink-1 hover:bg-paper-2',
      )}
    >
      <span className="text-emph font-medium">{title}</span>
      <span className={cx('text-small', destructive ? 'text-loss' : 'text-ink-2')}>{children}</span>
    </button>
  );
  return reason ? <Tooltip content={reason}>{button}</Tooltip> : button;
}
