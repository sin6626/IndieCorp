import { CircleAlert } from 'lucide-react';
import { useRef, useState } from 'react';
import { productName, useI18n, useStaffLabels } from '../../app/runtime.tsx';
import type { Play } from '../../app/runtime.tsx';
import { entryId, useStore } from '../../core/index.ts';
import type { AiEntry } from '../../core/index.ts';
import { Button } from '../../ui/Button.tsx';
import { Drawer } from '../../ui/Drawer.tsx';
import { Field } from '../../ui/Field.tsx';
import { OptionRadio, OptionRadioGroup } from '../../ui/OptionRadio.tsx';
import { Receipt, Thinking } from '../../ui/Receipt.tsx';
import { RichText } from '../../ui/RichText.tsx';

const QUESTIONS = ['firstWeek', 'biggestRisk', 'whyYou'] as const;
type Choice = (typeof QUESTIONS)[number] | 'custom';
/** PRD 7.4：自填题 1~100 个字符。 */
const CUSTOM_MAX = 100;

export type InterviewDrawerProps = {
  play: Play;
  /** 关闭动画期间仍保留最后一位候选人，内容不提前消失。 */
  staffId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  address: string | undefined;
};

export function InterviewDrawer({ play, staffId, open, onOpenChange, address }: InterviewDrawerProps) {
  const { t } = useI18n();
  const labels = useStaffLabels();
  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('ui.interview.title', { name: staffId ? labels.name(staffId) : '' })}
      description={t('ui.interview.description')}
      closeLabel={t('ui.close')}
    >
      {staffId && <Interview key={staffId} play={play} staffId={staffId} address={address} />}
    </Drawer>
  );
}

// 问题区和回答区都是固定尺寸：等待、失败、重试、到达只替换回答区里的内容，抽屉高度不跳（护栏 11）。
function Interview({ play, staffId, address }: { play: Play; staffId: string; address: string | undefined }) {
  const { t } = useI18n();
  const labels = useStaffLabels();
  const id = entryId.interview(staffId);
  const entry = useStore(play.flows).interviews.find((item) => item.id === id);
  const product = productName(play.idea, t);
  // 重新打开时还原当时问的那道题；换过语言、对不上预设题时按自填题原文显示。
  const asked = entry?.request?.kind === 'interview' ? entry.request.question : '';
  const preset = QUESTIONS.find((key) => t(`content.interview.${key}`, { product }) === asked);
  const [choice, setChoice] = useState<Choice>(preset ?? (asked ? 'custom' : 'firstWeek'));
  const [custom, setCustom] = useState(asked && !preset ? asked : '');
  const answer = useRef<HTMLElement>(null);
  const question = choice === 'custom' ? custom.trim() : t(`content.interview.${choice}`, { product });
  // 成功或正在等待时锁住；失败不扣次数，可以换题再问。
  const locked = entry !== undefined && entry.status !== 'failed';

  const ask = () => {
    play.flows.interview(staffId, question);
    answer.current?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="-mx-4">
        <OptionRadioGroup label={t('ui.interview.question')} value={choice} onValueChange={setChoice} disabled={locked}>
          {QUESTIONS.map((key) => (
            <OptionRadio key={key} value={key} title={t(`content.interview.${key}`, { product })} />
          ))}
          <OptionRadio value="custom" title={t('ui.interview.custom')} />
        </OptionRadioGroup>
      </div>
      <Field
        label={t('ui.interview.customLabel')}
        value={custom}
        onValueChange={setCustom}
        maxLength={CUSTOM_MAX}
        description={t('ui.interview.customRule')}
        disabled={locked || choice !== 'custom'}
      />
      <Button variant="primary" disabled={locked || question.length === 0} onClick={ask} className="min-w-28 self-end">
        {t('ui.interview.ask')}
      </Button>
      <section ref={answer} aria-label={t('ui.interview.answer')} className="flex h-72 shrink-0 flex-col gap-2 border-t border-rule pt-4">
        <div aria-live="polite" aria-busy={entry?.status === 'pending'} className="min-h-0 flex-1 overflow-y-auto text-body text-ink-1">
          <Answer entry={entry} name={labels.name(staffId)} onRetry={() => play.flows.retry(id)} />
        </div>
        {entry && <Receipt entry={entry} address={address} />}
      </section>
    </div>
  );
}

function Answer({ entry, name, onRetry }: { entry: AiEntry | undefined; name: string; onRetry: () => void }) {
  const { t } = useI18n();
  if (!entry) return <p className="text-ink-2">{t('ui.interview.idle', { name })}</p>;
  if (entry.status === 'pending')
    return (
      <p className="text-ink-2">
        <Thinking since={entry.requestedAt} />
      </p>
    );
  if (entry.status === 'failed')
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex items-center gap-2">
          <CircleAlert aria-hidden className="shrink-0 text-loss" />
          {t(`content.status.${entry.statusKey ?? 'agent.undelivered'}`)}
        </p>
        <Button onClick={onRetry} className="min-w-28">
          {t('ui.interview.retry')}
        </Button>
      </div>
    );
  return <RichText text={entry.text ?? ''} />;
}
