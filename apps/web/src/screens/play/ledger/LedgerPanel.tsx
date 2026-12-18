import { Tabs } from '@base-ui/react/tabs';
import type { DailySnapshot } from '@indiecorp/engine';
import { motion, useReducedMotion } from 'motion/react';
import { useRef, useState } from 'react';
import { useI18n, useStaffLabels } from '../../../app/runtime.tsx';
import type { Translate } from '../../../app/runtime.tsx';
import { formatMoney, vaultEntries, vaultType } from '../../../core/index.ts';
import type { GameSnapshot, MessageKey } from '../../../core/index.ts';
import { LineChart } from '../../../ui/chart/LineChart.tsx';
import type { DayValue, LineChartProps } from '../../../ui/chart/LineChart.tsx';
import { cx } from '../../../ui/cx.ts';
import { spring } from '../../../ui/motion.ts';
import { ASSET_STATUS_LABEL, assetStatus } from '../assetStatus.ts';
import type { AssetStatus } from '../assetStatus.ts';
import { Formulas } from '../Formulas.tsx';
import { deltaTone, signedMoney } from '../shell/format.ts';

export type Metric = 'cash' | 'mrr' | 'reputation' | 'morale';
export const METRICS: readonly Metric[] = ['cash', 'mrr', 'reputation', 'morale'];
export const LABEL_KEY: Record<Metric, MessageKey> = {
  cash: 'content.export.cash',
  mrr: 'content.export.mrr',
  reputation: 'content.export.reputation',
  morale: 'content.export.morale',
};
/** 流水和资产都是固定行数的容器：新行进来时下面的区块不被推走（护栏 11）。 */
const FLOW_ROWS = 8;
const ASSET_ROWS = 3;
const HEADROOM = 1.15;

/**
 * 右栏账本（UI 3.6）：4 格指标切换下方的 30 天曲线（UI 2.3「指标就是图表的 Tab」），
 * 每日流水（新行在上），最新资产预览。
 */
export function LedgerPanel({ snapshot }: { snapshot: GameSnapshot }) {
  const { t } = useI18n();
  const [metric, setMetric] = useState<Metric>('mrr');
  return (
    <section aria-labelledby="ledger-title" className="flex flex-col gap-4">
      <div className="flex h-10 items-center justify-between gap-3">
        <h2 id="ledger-title" className="text-title font-semibold text-ink-1">
          {t('ui.play.ledger')}
        </h2>
        <Formulas rules={snapshot.state.rules} />
      </div>
      <Tabs.Root value={metric} onValueChange={(next: Metric) => setMetric(next)} className="flex flex-col gap-3">
        {/* 每个 Tab 用 ::before 上下各延伸 4px：窄屏触控区 40px 高，布局不变。 */}
        <Tabs.List className="grid grid-cols-4 gap-1 rounded-control bg-paper-2 p-1">
          {METRICS.map((item) => (
            <Tabs.Tab
              key={item}
              value={item}
              className="relative h-8 min-w-0 rounded-tag px-1 text-small text-ink-2 transition-surface select-none before:absolute before:inset-x-0 before:-inset-y-1 before:content-[''] hover:text-ink-1 data-active:bg-paper-1 data-active:font-medium data-active:text-ink-1 data-active:shadow-pop sm:h-6"
            >
              {/* 截断放在里层：外层 overflow 不隐藏，::before 延伸出来的触控区才不会被裁掉。 */}
              <span className="block truncate">{t(LABEL_KEY[item])}</span>
            </Tabs.Tab>
          ))}
        </Tabs.List>
        {METRICS.map((item) => (
          <Tabs.Panel key={item} value={item}>
            <LineChart {...metricChart(item, snapshot, t)} />
          </Tabs.Panel>
        ))}
      </Tabs.Root>
      <Flow history={snapshot.state.history} />
      <Assets snapshot={snapshot} />
    </section>
  );
}

/** 账本栏和结局页共用：某项指标的 30 天曲线参数。 */
export function metricChart(metric: Metric, { state, derived }: GameSnapshot, t: Translate): LineChartProps {
  const series = (pick: (day: DailySnapshot) => number): DayValue[] => state.history.map((day) => ({ day: day.day, value: pick(day) }));
  const latest = (points: DayValue[], format: (value: number) => string) => {
    const last = points.at(-1);
    return t('ui.play.chartLabel', { metric: t(LABEL_KEY[metric]), value: last ? format(last.value) : '—' });
  };
  const money = (value: number) => formatMoney(Math.round(value));
  const points = (value: number) => String(Math.round(value));
  const empty = t('ui.play.chartEmpty');
  if (metric === 'cash') {
    const data = series((day) => day.cash);
    const values = data.map((point) => point.value);
    return {
      label: latest(data, money),
      points: data,
      domain: [Math.min(0, ...values) * HEADROOM, (Math.max(0, ...values) || 1) * HEADROOM],
      tone: 'ink',
      zero: true,
      empty,
    };
  }
  if (metric === 'mrr') {
    const data = series((day) => day.mrr);
    // 盈亏线 = 当日支出 × 30（UI 3.4）；MRR 第一次越过它的那天是图上唯一的高亮点。
    const breakeven = derived.dailyBurn * 30;
    const crossed = state.history.find((day) => day.profitable);
    return {
      label: latest(data, money),
      points: data,
      domain: [0, Math.max(breakeven, ...data.map((point) => point.value)) * HEADROOM],
      tone: 'accent',
      guide: { value: breakeven, label: t('ui.play.breakeven', { amount: money(breakeven) }) },
      mark: crossed && { day: crossed.day, value: crossed.mrr },
      empty,
    };
  }
  const data = series((day) => (metric === 'reputation' ? day.nps : day.morale));
  return { label: latest(data, points), points: data, domain: [0, 100], tone: 'ink', empty };
}

function Flow({ history }: { history: readonly DailySnapshot[] }) {
  const { t } = useI18n();
  // 进页面时已有的行不做入场动画，之后每个日终新增的那一行从下方升入。
  const atMount = useRef(new Set(history.map((day) => day.day)));
  // 减弱动效时 Motion 跳过位移动画但仍会套用 initial 的位移，所以只给淡入。
  const reduced = useReducedMotion();
  const rows = history.slice(-FLOW_ROWS).reverse();
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-small font-medium text-ink-1">{t('ui.play.flow')}</h3>
      <ol className="flex h-56 flex-col border-t border-rule">
        {rows.length === 0 && <li className="py-2 text-small text-ink-2">{t('ui.play.flowEmpty')}</li>}
        {rows.map((day) => (
          <motion.li
            key={day.day}
            initial={atMount.current.has(day.day) ? false : reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={spring.enter}
            className="grid h-7 shrink-0 grid-cols-[4ch_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2 border-b border-rule text-small"
          >
            <span className="font-mono text-meta text-ink-3">D{day.day}</span>
            <span className={cx('text-right font-medium', deltaTone(day.netCashFlow))}>{signedMoney(day.netCashFlow)}</span>
            <span className="truncate text-right text-ink-2">MRR {formatMoney(Math.round(day.mrr))}</span>
            <span className="truncate text-right text-ink-2">{t('ui.play.flowPaid', { count: Math.round(day.paidUsers) })}</span>
          </motion.li>
        ))}
      </ol>
    </div>
  );
}

const STATUS_TONE: Record<AssetStatus, string> = { pending: 'text-ink-2', failed: 'text-loss', incomplete: 'text-warn', saved: 'text-ink-2' };

function Assets({ snapshot }: { snapshot: GameSnapshot }) {
  const { t } = useI18n();
  const labels = useStaffLabels();
  const latest = vaultEntries(snapshot.texts).slice(-ASSET_ROWS).reverse();
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-small font-medium text-ink-1">{t('ui.play.assets')}</h3>
      <ul className="flex h-21 flex-col border-t border-rule">
        {latest.length === 0 && <li className="py-2 text-small text-ink-2">{t('ui.play.assetsEmpty')}</li>}
        {latest.map((entry) => {
          const status = assetStatus(entry);
          return (
            // 中间「D7 · 名字」列可收窄截断、资产名至少留 6rem：名字再长也只在这一行里省略，不把账本撑出横向滚动条。
            <li key={entry.id} className="grid h-7 shrink-0 grid-cols-[minmax(6rem,1fr)_minmax(0,auto)_auto] items-center gap-2 border-b border-rule text-small">
              <span className="truncate text-ink-1">{t(`content.assets.${vaultType(entry) ?? 'chat_note'}`)}</span>
              <span className="truncate text-meta text-ink-3">
                D{entry.day} · {labels.name(entry.agentId)}
              </span>
              <span className={cx('text-meta', STATUS_TONE[status])}>{t(ASSET_STATUS_LABEL[status])}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
