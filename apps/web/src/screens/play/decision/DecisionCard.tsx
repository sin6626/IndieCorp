import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import type { CrisisId, DecisionOptionView, DecisionView, EffectDirections, OptionId } from '@indiecorp/engine';
import { Activity, CornerDownLeft, Siren, TriangleAlert, UserMinus } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { productName, useI18n, useStaffLabels } from '../../../app/runtime.tsx';
import type { Play } from '../../../app/runtime.tsx';
import { ROLE_STAFF, entryId, formatMoney } from '../../../core/index.ts';
import type { AiEntry, GameSnapshot, MessageKey } from '../../../core/index.ts';
import { Button } from '../../../ui/Button.tsx';
import { OptionRadio, OptionRadioGroup } from '../../../ui/OptionRadio.tsx';
import { cx } from '../../../ui/cx.ts';
import { Stamp } from '../../../ui/Stamp.tsx';
import { signedMoney } from '../shell/format.ts';
import { ROLE_ICON } from '../studio/parts.tsx';
import { RecapBand } from './OutcomeReceipt.tsx';
import { Stance } from './Stance.tsx';

const DIRECTIONS: readonly (keyof EffectDirections)[] = ['nps', 'acquisition', 'churn', 'mood'];
const ARROW = { up: '▲', down: '▼' } as const;
// 滚进视口时让开经营页的粘性顶栏（顶栏 + 指标条，桌面约 160px）和底部确认栏（桌面 64、移动 56 + 安全区）。
const SCROLL_MARGIN = 'scroll-mt-48 scroll-mb-24';

export type DecisionCardProps = {
  play: Play;
  snapshot: GameSnapshot;
  view: DecisionView;
  /** 拍板后的 1 秒里仍显示这张卡：选中行盖章，其余两行降到 60% 透明度。 */
  decided: OptionId | null;
  onDecide: (option: OptionId) => void;
  /** 现金告急 C「协商裁员 1 人」的第 2 步：选定离职的员工后再了结这次决策（PRD 6.6）。 */
  onLayoff: (option: OptionId, staffId: string) => void;
};

/**
 * 决策卡（UI 3.6）：在主舞台内渲染，不做模态；唯一一层 paper-1 面板，3 个选项是发丝线分隔的行。
 * 每行的立场区从一开始就是固定高度，立场到达、失败、重试都不推动下面的选项和底栏。
 * 底栏固定高度（桌面 64、移动 56 + 安全区）：左侧 2 行截断区放「已选」或现金为负的警告，右侧「确认拍板」坐标不变。
 * 键盘：卡片出现时焦点进入选项区，方向键切换（RadioGroup），Enter 确认。拍板不等待未到达的立场。
 */
export function DecisionCard({ play, snapshot, view, decided, onDecide, onLayoff }: DecisionCardProps) {
  const { t } = useI18n();
  const labels = useStaffLabels();
  const [choice, setChoice] = useState<OptionId | null>(decided);
  const [target, setTarget] = useState<string | null>(null);
  // 选了「协商裁员」后引擎还在等裁员对象：选项锁住、不盖章，卡片下方列出在职员工（选项本身在仅 1 人时不可选，不会裁到 0 人）。
  const awaiting = view.awaitingLayoffTarget && decided === null;
  const group = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const base = view.source.kind === 'fixed' ? `content.events.${view.source.event}` : `content.crises.${view.source.crisis}`;
  const background = view.source.kind === 'fixed' && view.source.event === 'scaleCrisis' ? `${base}.${view.variant ?? 'outage'}` : `${base}.background`;
  const titleOf = (option: OptionId) => t(`${base}.${option}` as MessageKey);
  const selected = view.options.find((option) => option.id === choice);
  const negative = decided === null && selected !== undefined && snapshot.state.cash - selected.cashCost < 0;
  const reduced = useReducedMotion();
  // 上次拍板的回顾条只看卡片挂载那一刻：这张卡拍板后回执换成新的，回顾条也不在盖章那 1 秒里消失、把选项往上拉。
  const [recap] = useState(() => (snapshot.lastDecisionOutcome && snapshot.lastDecisionOutcome.day < view.day ? snapshot.lastDecisionOutcome : null));
  // 键盘走到的选项、第 2 步的裁员名单滚进粘性顶栏和确认栏之间；已经露全的不动。
  const reveal = (element: Element | null | undefined) => element?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });

  // 卡片出现时焦点进入第一个可选项。等一帧：单选组登记完各项之前聚焦，第 1 次方向键会落回这一项本身、什么也选不中。
  useEffect(() => {
    const frame = requestAnimationFrame(() => group.current?.querySelector<HTMLElement>('[role=radio]:not([data-disabled])')?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, []);

  const confirm = () => {
    if (awaiting) {
      if (target && choice) onLayoff(choice, target);
    } else if (choice && decided === null) onDecide(choice);
  };
  // 只接单选上的 Enter：选项行里的「展开」「重试」「跳过」和地址链接按 Enter 照常触发它们自己。
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || !(event.target as HTMLElement).closest('[role=radio]')) return;
    event.preventDefault();
    confirm();
  };
  // 进入裁员第二步：原选项都不可用了，整份名单滚进视口，焦点移到第一个人，同样方向键选人、Enter 确认裁员。
  const layoff = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!awaiting) return;
    const frame = requestAnimationFrame(() => {
      layoff.current?.querySelector<HTMLElement>('[role=radio]:not([data-disabled])')?.focus({ preventScroll: true });
      // 聚焦会先把第 1 个人滚进来；随后滚整份名单，后一次平滑滚动接替前一次。
      reveal(layoff.current);
    });
    return () => cancelAnimationFrame(frame);
    // reveal 每次渲染都是新函数：只在进入第 2 步时滚一次。
  }, [awaiting]);

  return (
    <div className="flex flex-col rounded-panel border border-rule bg-paper-1">
      {recap && <RecapBand outcome={recap} />}
      {view.source.kind === 'crisis' && <CrisisBand crisis={view.source.crisis} snapshot={snapshot} />}
      <BranchBand view={view} snapshot={snapshot} />
      <header className="flex flex-col gap-2 px-4 pt-4 pb-4 sm:px-6 sm:pt-6">
        <h3 id={titleId} className="text-title font-semibold text-ink-1 sm:text-headline">
          D{view.day} · {t(`${base}.title` as MessageKey)}
        </h3>
        <p className="text-body text-ink-2">{t(background as MessageKey, { product: productName(play.idea, t) })}</p>
      </header>
      {/* Enter 在外层接：直接传给 RadioGroup 的 onKeyDown 会顶掉它自己的方向键处理。 */}
      <div ref={group} onKeyDown={onKeyDown} onFocus={(event) => reveal((event.target as HTMLElement).closest('[data-option]'))}>
        <RadioGroup<OptionId | null>
          aria-labelledby={titleId}
          value={choice}
          onValueChange={(next) => setChoice(next)}
          disabled={decided !== null || awaiting}
          className="flex flex-col divide-y divide-rule border-t border-rule"
        >
          {view.options.map((option) => {
            const id = entryId.stance(view.day, option.id);
            return (
              <OptionRow
                key={option.id}
                day={view.day}
                option={option}
                title={titleOf(option.id)}
                checked={choice === option.id}
                decided={decided}
                frozen={awaiting}
                entry={snapshot.texts.find((entry) => entry.id === id)}
                name={option.speaker ? labels.name(option.speaker) : ''}
                address={option.speaker ? labels.address(option.speaker) : undefined}
                onSelect={() => setChoice(option.id)}
                onRetry={() => play.flows.retry(id)}
                onRetryOnce={() => play.flows.retryOnce(id)}
                onSkip={() => play.flows.skip(id)}
              />
            );
          })}
        </RadioGroup>
      </div>
      {awaiting && (
        <section ref={layoff} data-layoff aria-label={t('content.hints.pickLayoff')} className={cx('flex flex-col gap-2 border-t border-rule pt-4', SCROLL_MARGIN)}>
          <p className="flex items-center gap-2 px-4 text-small font-medium text-ink-1 sm:px-6">
            <UserMinus aria-hidden size={16} className="shrink-0 text-loss" />
            {t('content.hints.pickLayoff')}
          </p>
          <div
            onKeyDown={onKeyDown}
            onFocus={(event) => reveal((event.target as HTMLElement).closest('label'))}
            className="border-t border-rule [&_label]:scroll-mt-48 [&_label]:scroll-mb-24 sm:[&_label]:px-6"
          >
            <OptionRadioGroup label={t('content.hints.pickLayoff')} value={target} onValueChange={setTarget}>
              {snapshot.state.staff.map((employee) => {
                const id = employee.profile.id;
                return (
                  <OptionRadio key={id} value={id} title={labels.name(id)} aside={t('ui.lineup.perDay', { amount: formatMoney(employee.dailyRate) })}>
                    {labels.role(id, employee.profile.role)} · {t('ui.ultimatum.mood', { mood: Math.round(employee.mood) })}
                  </OptionRadio>
                );
              })}
            </OptionRadioGroup>
          </div>
        </section>
      )}
      {/* 底栏：桌面在卡片底部吸附，移动端固定在视口底部；高度固定，左侧最多 2 行。 */}
      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-rule bg-paper-1 pb-[env(safe-area-inset-bottom)] sm:sticky sm:rounded-b-panel sm:pb-0">
        <div data-anchor="confirm-bar" className="flex h-14 items-center gap-3 px-4 sm:h-16 sm:px-6">
          <p aria-live="polite" className={cx('line-clamp-2 min-w-0 flex-1 text-small', negative ? 'text-warn' : 'text-ink-2')}>
            {negative && <TriangleAlert aria-hidden size={16} className="mr-1 inline align-[-3px] text-warn-mark" />}
            {awaiting
              ? target
                ? t('ui.decision.layoffPicked', { name: labels.name(target) })
                : t('content.hints.pickLayoff')
              : negative
                ? t('content.hints.negativeCash')
                : selected
                  ? t('ui.decision.picked', { option: selected.id, title: titleOf(selected.id) })
                  : t('ui.decision.pick')}
          </p>
          {/* 第 2 步时同一个按钮原位换成「确认裁员」，选了人才可点。 */}
          <Button
            data-anchor="confirm"
            variant="primary"
            disabled={awaiting ? !target : !choice || decided !== null}
            onClick={confirm}
            className="min-w-32 sm:min-w-44"
          >
            {t(awaiting ? 'ui.decision.confirmLayoff' : 'ui.decision.confirm')}
            <CornerDownLeft aria-hidden />
          </Button>
        </div>
      </div>
    </div>
  );
}

type OptionRowProps = {
  day: number;
  option: DecisionOptionView;
  title: string;
  checked: boolean;
  decided: OptionId | null;
  /** 协商裁员第 2 步：选项锁住，没选中的两行降到 60% 透明度 */
  frozen: boolean;
  entry: AiEntry | undefined;
  name: string;
  address: string | undefined;
  onSelect: () => void;
  onRetry: () => void;
  onRetryOnce: () => void;
  onSkip: () => void;
};

function OptionRow({ day, option, title, checked, decided, frozen, entry, name, address, onSelect, onRetry, onRetryOnce, onSkip }: OptionRowProps) {
  const { t } = useI18n();
  const titleId = useId();
  const locked = option.disabled || decided !== null || frozen;
  const scale = option.scale.toFixed(2);
  // 「重试」「重试一次」「跳过」按下后，按钮会被等待中的占位或跳过说明替换：焦点回到本行的单选，键盘用户不会掉回页面开头。
  const radio = useRef<HTMLElement>(null);
  const keepFocus = (action: () => void) => () => {
    action();
    radio.current?.focus({ preventScroll: true });
  };
  return (
    // 点行内空白处也能选中；行里的按钮和链接（重试、展开、地址）各管各的。
    <div
      data-option={option.id}
      onClick={(event) => {
        if (locked || (event.target as HTMLElement).closest('button, a')) return;
        onSelect();
        // 点在行上时焦点会落回 body，卡片收不到 Enter 和方向键：交给本行的单选，接着按 Enter 就是确认这一项。
        radio.current?.focus({ preventScroll: true });
      }}
      className={cx(
        'relative grid grid-cols-[16px_minmax(0,1fr)] gap-x-3 px-4 py-4 transition-[background-color,opacity] duration-120 ease-ledger sm:px-6',
        SCROLL_MARGIN,
        checked ? 'bg-accent-soft' : !locked && 'hover:bg-paper-2',
        locked ? 'cursor-default' : 'cursor-pointer',
        ((decided !== null && decided !== option.id) || (frozen && !checked)) && 'opacity-60',
      )}
    >
      <Radio.Root
        ref={radio}
        value={option.id}
        disabled={option.disabled}
        aria-labelledby={titleId}
        className="mt-1 grid size-4 place-items-center rounded-full border border-control-edge bg-paper-1 data-checked:border-accent data-disabled:border-rule-strong data-disabled:bg-paper-3"
      >
        <Radio.Indicator className="size-2 rounded-full bg-accent data-unchecked:hidden" />
      </Radio.Root>
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex items-baseline justify-between gap-3">
          <span id={titleId} className="text-emph font-medium text-ink-1">
            {option.id} · {title}
          </span>
          <span className="shrink-0 text-small text-ink-2">
            {t('content.export.cash')}{' '}
            <span className="font-medium text-ink-1">{option.cashCost === 0 ? formatMoney(0) : signedMoney(-option.cashCost)}</span>
          </span>
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-small text-ink-2">
          <span className="flex flex-wrap gap-x-3">
            {DIRECTIONS.map((key) => {
              const direction = option.directions[key];
              return direction === 'none' ? null : (
                <span key={key}>
                  {t(`ui.decision.effects.${key}`)} {ARROW[direction]}
                </span>
              );
            })}
          </span>
          <span>
            {option.speaker
              ? t('content.hints.advocate', { name, scale })
              : `${t('content.hints.noAdvocate')} · ${t('ui.decision.gain', { scale })}`}
          </span>
        </div>
        <Stance speaker={option.speaker} name={name} entry={entry} address={address} onRetry={keepFocus(onRetry)} onRetryOnce={keepFocus(onRetryOnce)} onSkip={keepFocus(onSkip)} />
      </div>
      {decided === option.id && (
        <span className="absolute top-3 right-4 rounded-control bg-accent-soft sm:right-6">
          <Stamp tone="accent">{t('ui.decision.stamped', { day })}</Stamp>
        </span>
      )}
    </div>
  );
}

/**
 * 突发危机决策卡顶部的原因条（PRD 6.6，UI 3.9）：loss 色 + `siren`（静止，同屏呼吸只留给工作室横带）+ 危机名与触发原因。
 * 卡片出现时就在，不会后来插进来推动下面的立场区。
 */
function CrisisBand({ crisis, snapshot }: { crisis: CrisisId; snapshot: GameSnapshot }) {
  const { t } = useI18n();
  const { state, derived } = snapshot;
  const reason = {
    cashCrunch: derived.runwayDays === null ? null : t('ui.crisis.cashCrunch', { days: Math.max(0, Math.floor(derived.runwayDays)) }),
    outage: t('ui.crisis.outage'),
    reviewStorm: t('ui.crisis.reviewStorm', { nps: Math.round(state.nps) }),
    bigDeal: t('ui.crisis.bigDeal', { mrr: formatMoney(Math.round(state.mrr)) }),
  }[crisis];
  return (
    <p data-crisis={crisis} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-rule bg-loss-soft first:rounded-t-panel px-4 py-2 text-small text-loss sm:px-6">
      <Siren aria-hidden size={16} className="shrink-0" />
      <span className="font-medium">
        {t('ui.crisis.label')} · {t(`content.crises.${crisis}.title`)}
      </span>
      {reason && <span>· {reason}</span>}
    </p>
  );
}

/**
 * v4 动态事件的来源条，和危机原因条同一个位置、卡片出现时就在，不会后来插进来：员工专属事件写触发它的人（岗位上没人时写岗位名），
 * 经营态势分支写「指标触发」。经典核心事件、旧规则的事件和突发危机没有这一条。
 */
function BranchBand({ view, snapshot }: { view: DecisionView; snapshot: GameSnapshot }) {
  const { t } = useI18n();
  const labels = useStaffLabels();
  const role = view.category === 'role' ? (view.triggerRole ?? null) : null;
  if (!role && view.category !== 'state') return null;
  const Icon = role ? ROLE_ICON[role] : Activity;
  const holder = role ? snapshot.state.staff.find((employee) => employee.profile.role === role) : undefined;
  const title = role
    ? t('ui.decision.branch.role', { name: holder ? labels.name(holder.profile.id) : t(`content.staff.${ROLE_STAFF[role]}.role`) })
    : t('ui.decision.branch.state');
  return (
    <p data-branch={role ? 'role' : 'state'} className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-rule bg-paper-2 px-4 py-2 text-small text-ink-2 first:rounded-t-panel sm:px-6">
      <Icon aria-hidden size={16} className="shrink-0" />
      <span className="font-medium text-ink-1">{title}</span>
      <span>· {t(role ? 'ui.decision.branch.roleTag' : 'ui.decision.branch.stateTag')}</span>
    </p>
  );
}
