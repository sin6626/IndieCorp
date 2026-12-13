import { stageOf } from '@indiecorp/engine';
import { CircleAlert } from 'lucide-react';
import { useRef, useState } from 'react';
import { useI18n, useRuntime, useStaffLabels } from '../../../app/runtime.tsx';
import type { Play } from '../../../app/runtime.tsx';
import { entryId, useStore } from '../../../core/index.ts';
import type { AiEntry, GameSnapshot } from '../../../core/index.ts';
import { Button } from '../../../ui/Button.tsx';
import { Field } from '../../../ui/Field.tsx';
import { Receipt, Thinking } from '../../../ui/Receipt.tsx';
import { RichText } from '../../../ui/RichText.tsx';

/** 服务端的私聊问题上限（services/agents api_requests.py）。 */
const QUESTION_MAX = 200;
const LAST_STAGE = 5;

/**
 * 私聊（PRD 9）：顶部常驻「本阶段剩余 N/3」（在途的私聊先占住额度，与核心层的判断一致）；
 * 额度用完时发送不可用，原因直接写出来（「下一阶段恢复」）。答复用 RichText + Receipt，下方「收入知识库」收录后变「已收入」。
 */
export function ChatDrawer({ play, snapshot, staffId }: { play: Play; snapshot: GameSnapshot; staffId: string }) {
  const { t } = useI18n();
  const market = useStore(useRuntime().market);
  const [question, setQuestion] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const { state, derived, texts } = snapshot;
  const name = useStaffLabels().name(staffId);
  const employee = state.staff.find((item) => item.profile.id === staffId);
  const inFlight = texts.filter((entry) => entry.kind === 'chat' && entry.status === 'pending' && stageOf(entry.day) === derived.stage).length;
  const left = Math.max(0, derived.chatsLeft - inFlight);
  const blocked =
    state.phase === 'over'
      ? t('ui.chat.closed')
      : !employee || employee.offline
        ? t('ui.chat.offline', { name })
        : left === 0
          ? t(derived.stage < LAST_STAGE ? 'content.hints.chatsNextStage' : 'content.hints.chatsUsedUp')
          : null;
  const chats = texts.filter((entry) => entry.kind === 'chat' && entry.agentId === staffId);
  const saved = new Set(texts.filter((entry) => entry.kind === 'chat_note').map((entry) => entry.id));
  const trimmed = question.trim();

  const send = () => {
    if (blocked || !trimmed || !play.flows.chat(staffId, trimmed)) return;
    setQuestion('');
    requestAnimationFrame(() => end.current?.scrollIntoView({ block: 'nearest' }));
  };

  return (
    <div className="flex flex-col gap-4">
      <p data-anchor="chats-left" className="flex items-baseline justify-between gap-3 border-y border-rule py-2 text-small">
        <span className="text-ink-2">{t('ui.chat.left')}</span>
        <span className="w-[3ch] text-right font-mono font-medium text-ink-1">{left}/3</span>
      </p>
      <ol className="flex flex-col gap-4">
        {chats.length === 0 && <li className="text-body text-ink-2">{t('ui.chat.empty', { name })}</li>}
        {chats.map((entry) => (
          <li key={entry.id} className="flex flex-col gap-2 border-b border-rule pb-4">
            <p className="text-small text-ink-2">
              <span className="font-medium text-ink-1">{t('ui.chat.you')}</span> · {entry.request?.kind === 'chat' ? entry.request.question : ''}
            </p>
            <Answer entry={entry} onRetry={() => play.flows.retry(entry.id)} />
            <Receipt entry={entry} address={market.agents[staffId]?.address} />
            {entry.status === 'arrived' && (
              <Button disabled={saved.has(entryId.note(entry.id))} onClick={() => play.flows.saveChatNote(entry.id)} className="min-w-32 self-start">
                {t(saved.has(entryId.note(entry.id)) ? 'ui.chat.saved' : 'ui.chat.save')}
              </Button>
            )}
          </li>
        ))}
      </ol>
      <div ref={end} className="flex flex-col gap-3">
        <Field
          label={t('ui.chat.question')}
          value={question}
          onValueChange={setQuestion}
          maxLength={QUESTION_MAX}
          multiline
          disabled={blocked !== null}
          description={t('ui.chat.questionRule')}
        />
        <div className="flex items-center justify-between gap-3">
          <p aria-live="polite" className="min-w-0 text-small text-warn">
            {blocked}
          </p>
          <Button variant="primary" disabled={blocked !== null || !trimmed} onClick={send} className="min-w-28">
            {t('ui.chat.send')}
          </Button>
        </div>
      </div>
    </div>
  );
}

function Answer({ entry, onRetry }: { entry: AiEntry; onRetry: () => void }) {
  const { t } = useI18n();
  if (entry.status === 'arrived') return <RichText text={entry.text ?? ''} className="text-body text-ink-1" />;
  if (entry.status === 'pending')
    return (
      <p className="text-body text-ink-2">
        <Thinking since={entry.requestedAt} />
      </p>
    );
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p className="flex items-center gap-2 text-body text-ink-1">
        <CircleAlert aria-hidden className="shrink-0 text-loss" />
        {t(`content.status.${entry.statusKey ?? 'agent.undelivered'}`)}
      </p>
      <Button onClick={onRetry} className="min-w-24">
        {t('ui.decision.retry')}
      </Button>
    </div>
  );
}
