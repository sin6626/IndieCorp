import { Info } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useI18n, useRuntime } from '../../app/runtime.tsx';
import { BrandLink, TopBar } from '../../app/TopBar.tsx';
import { ListingFlow, useStore } from '../../core/index.ts';
import type { ListingSnapshot } from '../../core/index.ts';
import { Button } from '../../ui/Button.tsx';
import { cx } from '../../ui/cx.ts';
import { HandshakeSteps } from './HandshakeSteps.tsx';
import { draftErrors, EMPTY_DRAFT, ListingFields, toListingForm } from './ListingFields.tsx';
import { PassedSample } from './PassedSample.tsx';
import { PreviewCard } from './PreviewCard.tsx';

/**
 * `/list-agent`：外部开发者挂牌（PRD 11.1、11.2）。左边表单，右边人才市场预览卡和握手 5 步表，表单下方是「通过后是什么样」；
 * 窄屏依次排列表单、预览卡、握手表，「通过后是什么样」在最后。
 * 底部 sticky 条写明下架同意，右端一个定宽按钮原位切换「提交挂牌 → 重试 → 开一局去雇它」，状态文字在它左边预留的 2 行里替换。
 */
export function ListAgentScreen() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const navigate = useNavigate();
  const [flow] = useState(() => new ListingFlow(runtime));
  useEffect(() => () => flow.dispose(), [flow]);
  const snapshot = useStore(flow);
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  // 失败原因里的「该 Agent 已上架」链接指向提交时的地址，不随之后的编辑变化。
  const [submitted, setSubmitted] = useState({ address: '', name: '' });
  const reduced = useReducedMotion();
  const result = useRef<HTMLDivElement>(null);

  const errors = draftErrors(draft);
  const busy = snapshot.phase === 'submitting' || snapshot.phase === 'verifying';
  const locked = busy || snapshot.phase === 'listed';
  const retry = snapshot.phase === 'failed' || snapshot.phase === 'rejected';

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (errors.size > 0 || locked || !draft.role) return;
    const form = toListingForm({ ...draft, role: draft.role });
    setSubmitted({ address: form.address, name: form.name });
    void flow.submit(form);
    // 填到表单底部才点提交的人看不见右栏：把预览卡（盖章处）和握手 5 步滚到顶栏下面。右栏顶已在屏幕上半截时不动。
    const column = result.current;
    if (!column) return;
    const { top } = column.getBoundingClientRect();
    if (top < parseFloat(getComputedStyle(column).scrollMarginTop) || top > innerHeight / 2) column.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
  };

  return (
    <>
      <TopBar>
        <BrandLink />
        <span className="truncate text-small text-ink-2">{t('ui.listAgent.pageLabel')}</span>
      </TopBar>
      <main className="mx-auto flex max-w-300 flex-col gap-6 px-4 pt-6 pb-8 sm:gap-10 sm:px-6 sm:pt-12">
        <header className="flex max-w-180 flex-col gap-3">
          <h1 className="text-headline font-semibold text-ink-1 sm:text-display-sm sm:font-medium">{t('ui.listAgent.title')}</h1>
          <p className="text-body text-ink-2 sm:text-emph sm:font-normal">{t('ui.listAgent.subtitle')}</p>
        </header>
        {/* 宽屏右栏跨两行；第二行用 1fr，表单那一行只按表单本身的高度，「通过后是什么样」紧贴表单下方。 */}
        <div className="grid grid-cols-1 gap-8 md:grid-cols-2 md:grid-rows-[auto_1fr] md:gap-12">
          <section aria-labelledby="listing-form-title" className="flex flex-col gap-3 md:col-start-1 md:row-start-1">
            <h2 id="listing-form-title" className="text-title font-semibold text-ink-1">
              {t('ui.listAgent.form')}
            </h2>
            <form id="listing-form" onSubmit={submit} noValidate>
              <ListingFields draft={draft} errors={errors} disabled={locked} onChange={setDraft} />
            </form>
          </section>
          <div ref={result} className="flex scroll-mt-20 flex-col gap-8 md:col-start-2 md:row-span-2 md:row-start-1">
            <PreviewCard draft={draft} addressValid={draft.address.trim() !== '' && !errors.has('address')} snapshot={snapshot} />
            <HandshakeSteps snapshot={snapshot} agent={submitted} />
          </div>
          <PassedSample className="md:col-start-1 md:row-start-2 md:self-start" />
        </div>
      </main>

      <div className="sticky bottom-0 z-10 border-t border-rule bg-paper-0 pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-300 flex-col gap-2 px-4 py-3 sm:px-6">
          <p className="flex items-start gap-2 text-meta text-ink-2">
            <Info aria-hidden size={16} className="mt-px shrink-0 text-ink-3" />
            {t('content.hints.listingConsent')}
          </p>
          <div className="flex items-center gap-4">
            <div className="flex h-10 min-w-0 flex-1 items-center">
              <p aria-live="polite" data-anchor="listing-status" className={cx('line-clamp-2 text-small', statusTone(snapshot))}>
                {statusText(snapshot, t)}
              </p>
            </div>
            {snapshot.phase === 'listed' ? (
              <Button data-anchor="listing-action" variant="primary" onClick={() => navigate('/')} className="w-36 sm:w-44">
                {t('ui.listAgent.hire')}
              </Button>
            ) : (
              <Button data-anchor="listing-action" type="submit" form="listing-form" variant="primary" disabled={busy || errors.size > 0} className="w-36 sm:w-44">
                {t(retry ? 'ui.listAgent.retry' : 'ui.listAgent.submit')}
              </Button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

const STATUS_TONE: Record<ListingSnapshot['phase'], string> = {
  idle: 'text-ink-2',
  submitting: 'text-ink-2',
  verifying: 'text-ink-1',
  listed: 'text-verified',
  failed: 'text-loss',
  rejected: 'text-loss',
};

// 握手中事件流断开时写「AI 服务暂时不可用」（警戒色）；提交被拒的原因按失败色。
const statusTone = (snapshot: ListingSnapshot) => (snapshot.statusKey && snapshot.phase === 'verifying' ? 'text-warn' : STATUS_TONE[snapshot.phase]);

function statusText(snapshot: ListingSnapshot, t: ReturnType<typeof useI18n>['t']): string {
  if (snapshot.statusKey) return t(`content.status.${snapshot.statusKey}`);
  if (snapshot.phase === 'verifying') {
    const current = snapshot.steps.findLastIndex((step) => step !== null);
    return t('ui.listAgent.progress', { step: Math.max(1, current + 1) });
  }
  if (snapshot.phase === 'listed') return t('ui.listAgent.listedNote');
  if (snapshot.phase === 'failed') return t('ui.listAgent.failedNote');
  return t(snapshot.phase === 'submitting' ? 'ui.listAgent.submitting' : 'ui.listAgent.idle');
}
