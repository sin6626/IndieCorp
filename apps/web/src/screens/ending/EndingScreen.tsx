import { Tabs } from '@base-ui/react/tabs';
import { Download, RotateCcw, TriangleAlert } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { productName, useI18n, useRuntime, useStaffLabels } from '../../app/runtime.tsx';
import type { Play } from '../../app/runtime.tsx';
import { TopBar } from '../../app/TopBar.tsx';
import { ROAST_ID, exportMarkdown, formatMoney, teamChanges, useGame, useStore, vaultEntries } from '../../core/index.ts';
import type { GameController } from '../../core/index.ts';
import { Button } from '../../ui/Button.tsx';
import { cx } from '../../ui/cx.ts';
import { LineChart } from '../../ui/chart/LineChart.tsx';
import { Stamp } from '../../ui/Stamp.tsx';
import { toast } from '../../ui/Toast.tsx';
import { LABEL_KEY, METRICS, metricChart } from '../play/ledger/LedgerPanel.tsx';
import type { Metric } from '../play/ledger/LedgerPanel.tsx';
import { AgentLink } from '../play/drawers/AgentLink.tsx';
import { GRADE_TONE } from '../leaderboard/parts.tsx';
import { LeaderboardActions } from './LeaderboardActions.tsx';
import { RoastSection } from './RoastSection.tsx';

/**
 * 结局页（PRD 6.9、10.3）：7 种等级章盖下，结局名与触发条件淡入；4 格终局指标即下方 30 天曲线的 Tabs（UI 2.3）；
 * 团队与变动（全部雇佣、解雇和离职，每人带 uAgent 地址）；「导出 Markdown」旁常驻生成中资产数量；本地种子局写明不可上榜；「再来一局」回首页。
 * v4 起按钮组下面一行是「提交到排行榜」「下载战报卡」和上榜说明。
 * v2 起按钮组下方是复盘官区：结局页先显示，复盘到达后再填入，按钮坐标不受影响。
 */
export function EndingScreen({ play, controller }: { play: Play; controller: GameController }) {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const runtime = useRuntime();
  const market = useStore(runtime.market);
  const labels = useStaffLabels();
  const snapshot = useGame(controller);
  const { statusKey } = useStore(play.session);
  const [metric, setMetric] = useState<Metric>('mrr');
  const { state, derived, ending, texts, sessionId } = snapshot;

  useEffect(() => {
    void runtime.market.load();
  }, [runtime.market]);

  if (!ending) return null;
  const name = productName(play.idea, t);
  const pending = vaultEntries(texts).filter((entry) => entry.status === 'pending').length;
  const finals: Record<Metric, string> = {
    cash: formatMoney(Math.round(state.cash)),
    mrr: formatMoney(Math.round(state.mrr)),
    reputation: String(Math.round(state.nps)),
    morale: String(Math.round(derived.morale)),
  };
  const details: [string, string, string?][] = [
    [t('content.export.paidUsers'), String(Math.round(derived.paidUsers))],
    [t('content.export.averagePrice'), derived.averagePrice === null ? '—' : formatMoney(Math.round(derived.averagePrice))],
    [t('content.export.dailyIncome'), formatMoney(Math.round(derived.dailyIncome))],
    [t('content.export.dailyBurn'), formatMoney(Math.round(derived.dailyBurn))],
    derived.profitable
      ? [t('ui.ending.profitStatus'), `${t('content.ledger.profitable')} ▲`, 'text-profit']
      : [t('ui.ending.profitStatus'), t('content.ledger.notProfitable'), 'text-ink-2'],
  ];
  const changes = teamChanges(state);
  // 外部员工的岗位：在职的读档案，已离开的从雇佣日志里找（补招和雇佣一样带岗位）；官方员工按 id。
  const hiredAs = state.log.flatMap((entry) => (entry.type === 'hire' ? [entry] : entry.type === 'fire' && entry.replacement ? [entry.replacement] : []));
  const roleOf = (id: string) => state.staff.find((employee) => employee.profile.id === id)?.profile.role ?? hiredAs.find((spec) => spec.staffId === id)?.role;
  const CHANGE_LABEL = { hired: 'ui.ending.hiredOn', fired: 'ui.ending.firedOn', left: 'ui.ending.leftOn' } as const;

  const download = () => {
    const { filename, content } = exportMarkdown(snapshot, lang, new Date(), market.agents);
    const url = URL.createObjectURL(new Blob([content], { type: 'text/markdown;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast({ title: t('ui.ending.exported', { filename }) });
  };

  return (
    <>
      <TopBar status={statusKey}>
        <span className="text-emph font-semibold text-ink-1">{t('ui.brand')}</span>
        <span title={name} className="max-w-60 truncate text-small text-ink-2">
          {name}
        </span>
      </TopBar>
      <main className="mx-auto flex max-w-300 flex-col gap-10 px-4 pt-8 pb-12 sm:px-6 sm:pt-12">
        <section aria-labelledby="ending-title" className="grid items-center gap-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-10">
          <div className="justify-self-start">
            <Stamp size="grade" tone={GRADE_TONE[ending.code]}>
              {ending.code === 'survived' ? `D${ending.day}` : ending.code}
            </Stamp>
          </div>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.2, duration: 0.3 }} className="flex flex-col gap-3">
            <p className="text-small text-ink-2">{t('ui.ending.endedOn', { day: ending.day })}</p>
            <h1 id="ending-title" className="text-display-sm font-medium text-ink-1 sm:text-display">
              {t(`content.endings.${ending.code}.name`)}
            </h1>
            <p className="max-w-180 text-body text-ink-2">{t(`content.endings.${ending.code}.reason`)}</p>
            {sessionId === null && (
              <p className="flex items-center gap-2 text-small text-warn">
                <TriangleAlert aria-hidden className="shrink-0 text-warn-mark" />
                {t('content.hints.notRanked')}
              </p>
            )}
          </motion.div>
        </section>

        <section aria-labelledby="ending-metrics" className="flex flex-col gap-4">
          <h2 id="ending-metrics" className="text-title font-semibold text-ink-1">
            {t('ui.ending.metrics')}
          </h2>
          <Tabs.Root value={metric} onValueChange={(next: Metric) => setMetric(next)} className="flex flex-col gap-4">
            <Tabs.List className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {METRICS.map((item) => (
                <Tabs.Tab
                  key={item}
                  value={item}
                  className="flex flex-col items-start gap-1 rounded-control border border-rule px-4 py-3 text-left transition-surface hover:bg-paper-2 data-active:border-accent data-active:bg-accent-soft"
                >
                  <span className="text-meta text-ink-3">{t(LABEL_KEY[item])}</span>
                  <span className="text-title font-medium text-ink-1 md:text-figure">{finals[item]}</span>
                </Tabs.Tab>
              ))}
            </Tabs.List>
            {/* PRD 6.9：终局 4 项指标之外，还要付费用户、平均单价、日收入、日支出和是否盈利。 */}
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-y border-rule py-3 sm:grid-cols-5">
              {details.map(([label, value, tone]) => (
                <div key={label} className="flex min-w-0 flex-col">
                  <dt className="truncate text-meta text-ink-3">{label}</dt>
                  <dd className={cx('text-emph font-medium', tone ?? 'text-ink-1')}>{value}</dd>
                </div>
              ))}
            </dl>
            {METRICS.map((item) => (
              <Tabs.Panel key={item} value={item} className="max-w-180">
                <LineChart {...metricChart(item, snapshot, t)} />
              </Tabs.Panel>
            ))}
          </Tabs.Root>
        </section>

        <section aria-labelledby="ending-team" className="flex flex-col gap-3">
          <h2 id="ending-team" className="text-title font-semibold text-ink-1">
            {t('ui.ending.team')}
          </h2>
          <ul className="flex max-w-180 flex-col divide-y divide-rule border-y border-rule">
            {changes.map(({ day, change, staffId }, index) => (
              <li key={`${index}-${staffId}`} data-change={change} className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1 py-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                <span className={cx('font-mono text-meta whitespace-nowrap', change === 'hired' ? 'text-ink-3' : 'text-loss')}>{t(CHANGE_LABEL[change], { day })}</span>
                <span className="min-w-0 wrap-break-word">
                  <span className="text-emph font-medium text-ink-1">{labels.name(staffId)}</span>
                  <span className="text-small text-ink-2"> · {labels.role(staffId, roleOf(staffId))}</span>
                </span>
                <span className="col-start-2 sm:col-start-auto">
                  <AgentLink address={labels.address(staffId)} name={labels.name(staffId)} />
                </span>
              </li>
            ))}
          </ul>
        </section>

        {/* 第一行是原有按钮组，坐标不动；上榜和战报卡另起一行。 */}
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" onClick={download} className="min-w-44">
              <Download aria-hidden />
              {t('ui.ending.export')}
            </Button>
            {/* 计数位定宽定高（最长是英文「10 generating」，高度是一行 text-small）：资产陆续到达、计数清零时，「再来一局」不挪动，计数位自身也不变高。 */}
            <span data-anchor="pending" className="h-5 w-28 shrink-0 text-small whitespace-nowrap text-ink-2 tabular-nums">
              {pending > 0 ? t('ui.ending.pending', { count: pending }) : ''}
            </span>
            <Button onClick={() => navigate('/')} className="min-w-32">
              <RotateCcw aria-hidden />
              {t('ui.ending.replay')}
            </Button>
          </div>
          <LeaderboardActions play={play} snapshot={snapshot} />
        </div>

        {state.rules !== 'v1' && <RoastSection entry={texts.find((entry) => entry.id === ROAST_ID)} onRetry={() => play.flows.retry(ROAST_ID)} />}
      </main>
    </>
  );
}
