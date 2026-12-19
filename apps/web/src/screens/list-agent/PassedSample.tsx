import { BadgeCheck, CircleCheck } from 'lucide-react';
import { useEffect } from 'react';
import { useI18n, useRuntime } from '../../app/runtime.tsx';
import { formatMoney, STEP_KEYS, useStore } from '../../core/index.ts';
import { cx } from '../../ui/cx.ts';
import { Stamp } from '../../ui/Stamp.tsx';
import { AgentLink } from '../play/drawers/AgentLink.tsx';
import { externalListings, ExternalMeta } from '../play/drawers/External.tsx';
import { roleLabel, roleProfile } from './ListingFields.tsx';
import { CommunityTag } from './PreviewCard.tsx';

/**
 * 「通过后是什么样」（Merry Shipmas 试玩反馈）：人才市场里有可雇的社区 Agent 时，原样展示排在最前的一个，字段全部来自 `/api/market`；
 * 市场里没有、或者拉不到时，换成标明「示例」的 5 步全部通过的终态，不写任何名字和数字。拉取中不显示。
 * 这一块在页面最后（宽屏在表单下方），内容换了不推动别的区块。
 */
export function PassedSample({ className }: { className?: string }) {
  const { t } = useI18n();
  const { market } = useRuntime();
  const { status, agents } = useStore(market);
  useEffect(() => {
    void market.load();
  }, [market]);
  if (status === 'idle' || status === 'loading') return null;
  const live = externalListings(agents).find((listing) => listing.hireable);
  return (
    <section aria-labelledby="sample-title" className={cx('flex flex-col gap-3', className)}>
      <div className="flex flex-col gap-1">
        <h2 id="sample-title" className="text-title font-semibold text-ink-1">
          {t('ui.listAgent.sample')}
        </h2>
        <p className="text-small text-ink-2">{t(live ? 'ui.listAgent.sampleLive' : 'ui.listAgent.sampleNone')}</p>
      </div>
      {live ? (
        <article data-anchor="sample" data-live className="flex flex-col gap-3 rounded-card border border-rule bg-paper-1 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="min-w-0 text-emph font-medium wrap-break-word text-ink-1">{live.name}</span>
                <CommunityTag />
              </p>
              <p className="text-small text-ink-2">
                {t(roleLabel(live.role))} · {t('ui.lineup.perDay', { amount: formatMoney(roleProfile(live.role).dailyRate) })}
              </p>
            </div>
            <Stamp tone="verified" icon={BadgeCheck}>
              {t('ui.listAgent.sampleStamp')}
            </Stamp>
          </div>
          <p className="text-small wrap-break-word text-ink-1">{live.persona}</p>
          <div className="flex flex-col items-start gap-1 border-t border-rule pt-3">
            <ExternalMeta listing={live} />
            <AgentLink address={live.address} name={live.name} />
          </div>
        </article>
      ) : (
        <article data-anchor="sample" className="flex flex-col gap-3 rounded-card border border-dashed border-rule-strong p-4">
          <div className="flex items-center justify-between gap-3">
            <span className="rounded-tag border border-rule-strong px-1 text-meta text-ink-1">{t('ui.listAgent.example')}</span>
            <span className="text-meta font-medium text-verified">{t('ui.listAgent.examplePassed')}</span>
          </div>
          <ol className="flex flex-col gap-1">
            {STEP_KEYS.map((key, index) => (
              <li key={key} className="flex items-center gap-2 text-small text-ink-1">
                <CircleCheck aria-hidden size={16} className="shrink-0 text-verified" />
                {index + 1}. {t(`content.listing.steps.${key}`)}
              </li>
            ))}
          </ol>
          <p className="text-meta text-ink-2">{t('ui.listAgent.exampleEnd', { badge: t('content.market.verified') })}</p>
        </article>
      )}
    </section>
  );
}
