import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import type { DecisionOptionView, DecisionView, EffectDirections, OptionId } from '@indiecorp/engine';
import { CornerDownLeft, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { productName, useI18n, useRuntime, useStaffLabels } from '../../../app/runtime.tsx';
import type { Play } from '../../../app/runtime.tsx';
import { entryId, formatMoney } from '../../../core/index.ts';
import type { AiEntry, GameSnapshot, MessageKey } from '../../../core/index.ts';
import { Button } from '../../../ui/Button.tsx';
import { cx } from '../../../ui/cx.ts';
import { Stamp } from '../../../ui/Stamp.tsx';
import { signedMoney } from '../shell/format.ts';
import { Stance } from './Stance.tsx';

const DIRECTIONS: readonly (keyof EffectDirections)[] = ['nps', 'acquisition', 'churn', 'mood'];
const ARROW = { up: '▲', down: '▼' } as const;

export type DecisionCardProps = {
  play: Play;
  snapshot: GameSnapshot;
  view: DecisionView;
  /** 拍板后的 1 秒里仍显示这张卡：选中行盖章，其余两行降到 60% 透明度。 */
  decided: OptionId | null;
  onDecide: (option: OptionId) => void;
};

/**
 * 决策卡（UI 3.6）：在主舞台内渲染，不做模态；唯一一层 paper-1 面板，3 个选项是发丝线分隔的行。
 * 每行的立场区从一开始就是固定高度，立场到达、失败、重试都不推动下面的选项和底栏。
 * 底栏固定高度（桌面 64、移动 56 + 安全区）：左侧 2 行截断区放「已选」或现金为负的警告，右侧「确认拍板」坐标不变。
 * 键盘：卡片出现时焦点进入选项区，方向键切换（RadioGroup），Enter 确认。拍板不等待未到达的立场。
 */
export function DecisionCard({ play, snapshot, view, decided, onDecide }: DecisionCardProps) {
  const { t } = useI18n();
  const runtime = useRuntime();
  const labels = useStaffLabels();
  const [choice, setChoice] = useState<OptionId | null>(decided);
  const group = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const base = view.source.kind === 'fixed' ? `content.events.${view.source.event}` : `content.crises.${view.source.crisis}`;
  const background = view.source.kind === 'fixed' && view.source.event === 'scaleCrisis' ? `${base}.${view.variant ?? 'outage'}` : `${base}.background`;
  const titleOf = (option: OptionId) => t(`${base}.${option}` as MessageKey);
  const selected = view.options.find((option) => option.id === choice);
  const negative = decided === null && selected !== undefined && snapshot.state.cash - selected.cashCost < 0;

  useEffect(() => {
    group.current?.querySelector<HTMLElement>('[role=radio]:not([data-disabled])')?.focus({ preventScroll: true });
    // 「继续上局」不经过阵容页，地址表可能还没拉过；立场未到达时回执行用它显示倡议者的地址。
    void runtime.market.load();
  }, [runtime.market]);

  const confirm = () => {
    if (choice && decided === null) onDecide(choice);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    confirm();
  };

  return (
    <div className="flex flex-col rounded-panel border border-rule bg-paper-1">
      <header className="flex flex-col gap-2 px-4 pt-4 pb-4 sm:px-6 sm:pt-6">
        <h3 id={titleId} className="text-title font-semibold text-ink-1 sm:text-headline">
          D{view.day} · {t(`${base}.title` as MessageKey)}
        </h3>
        <p className="text-body text-ink-2">{t(background as MessageKey, { product: productName(play.idea, t) })}</p>
      </header>
      {/* Enter 在外层接：直接传给 RadioGroup 的 onKeyDown 会顶掉它自己的方向键处理。 */}
      <div ref={group} onKeyDown={onKeyDown}>
        <RadioGroup<OptionId | null>
          aria-labelledby={titleId}
          value={choice}
          onValueChange={(next) => setChoice(next)}
          disabled={decided !== null}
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
      {/* 底栏：桌面在卡片底部吸附，移动端固定在视口底部；高度固定，左侧最多 2 行。 */}
      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-rule bg-paper-1 pb-[env(safe-area-inset-bottom)] sm:sticky sm:rounded-b-panel sm:pb-0">
        <div data-anchor="confirm-bar" className="flex h-14 items-center gap-3 px-4 sm:h-16 sm:px-6">
          <p aria-live="polite" className={cx('line-clamp-2 min-w-0 flex-1 text-small', negative ? 'text-warn' : 'text-ink-2')}>
            {negative && <TriangleAlert aria-hidden size={16} className="mr-1 inline align-[-3px] text-warn-mark" />}
            {negative
              ? t('content.hints.negativeCash')
              : selected
                ? t('ui.decision.picked', { option: selected.id, title: titleOf(selected.id) })
                : t('ui.decision.pick')}
          </p>
          <Button data-anchor="confirm" variant="primary" disabled={!choice || decided !== null} onClick={confirm} className="min-w-32 sm:min-w-44">
            {t('ui.decision.confirm')}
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
  entry: AiEntry | undefined;
  name: string;
  address: string | undefined;
  onSelect: () => void;
  onRetry: () => void;
  onRetryOnce: () => void;
  onSkip: () => void;
};

function OptionRow({ day, option, title, checked, decided, entry, name, address, onSelect, onRetry, onRetryOnce, onSkip }: OptionRowProps) {
  const { t } = useI18n();
  const titleId = useId();
  const locked = option.disabled || decided !== null;
  const scale = option.scale.toFixed(2);
  return (
    // 点行内空白处也能选中；行里的按钮和链接（重试、展开、地址）各管各的。
    <div
      data-option={option.id}
      onClick={(event) => {
        if (!locked && !(event.target as HTMLElement).closest('button, a')) onSelect();
      }}
      className={cx(
        'relative grid grid-cols-[16px_minmax(0,1fr)] gap-x-3 px-4 py-4 transition-[background-color,opacity] duration-120 ease-ledger sm:px-6',
        checked ? 'bg-accent-soft' : !locked && 'hover:bg-paper-2',
        locked ? 'cursor-default' : 'cursor-pointer',
        decided !== null && decided !== option.id && 'opacity-60',
      )}
    >
      <Radio.Root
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
        <Stance speaker={option.speaker} name={name} entry={entry} address={address} onRetry={onRetry} onRetryOnce={onRetryOnce} onSkip={onSkip} />
      </div>
      {decided === option.id && (
        <span className="absolute top-3 right-4 rounded-control bg-accent-soft sm:right-6">
          <Stamp tone="accent">{t('ui.decision.stamped', { day })}</Stamp>
        </span>
      )}
    </div>
  );
}
