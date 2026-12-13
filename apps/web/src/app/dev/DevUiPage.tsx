import { BadgeCheck, BookOpen, Download, Languages, Lock, LockOpen, Pause, Play, Stamp as StampIcon } from 'lucide-react';
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'motion/react';
import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '../../ui/Button.tsx';
import { cx } from '../../ui/cx.ts';
import { Dialog, DialogClose } from '../../ui/Dialog.tsx';
import { Drawer } from '../../ui/Drawer.tsx';
import { Field } from '../../ui/Field.tsx';
import { IconButton } from '../../ui/IconButton.tsx';
import { MoodMeter } from '../../ui/MoodMeter.tsx';
import { spring } from '../../ui/motion.ts';
import { OptionRadio, OptionRadioGroup } from '../../ui/OptionRadio.tsx';
import { Popover } from '../../ui/Popover.tsx';
import { SegmentedToggle } from '../../ui/SegmentedToggle.tsx';
import { Stamp } from '../../ui/Stamp.tsx';
import { toast, Toaster } from '../../ui/Toast.tsx';
import { Tooltip } from '../../ui/Tooltip.tsx';
import { COPY, LANGS, type Copy, type Lang } from './samples.ts';
import { useI18n } from '../runtime.tsx';
import type { AiEntry } from '../../core/index.ts';
import { Receipt as AiReceipt, Thinking } from '../../ui/Receipt.tsx';
import { RichText } from '../../ui/RichText.tsx';
import './dev.css';

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

const SWATCHES = [
  ['paper-0', 'bg-paper-0'],
  ['paper-1', 'bg-paper-1'],
  ['paper-2', 'bg-paper-2'],
  ['paper-3', 'bg-paper-3'],
  ['ink-1', 'bg-ink-1'],
  ['ink-2', 'bg-ink-2'],
  ['ink-3', 'bg-ink-3'],
  ['rule', 'bg-rule'],
  ['rule-strong', 'bg-rule-strong'],
  ['control-edge', 'bg-control-edge'],
  ['accent', 'bg-accent'],
  ['accent-soft', 'bg-accent-soft'],
  ['profit', 'bg-profit'],
  ['profit-soft', 'bg-profit-soft'],
  ['warn', 'bg-warn'],
  ['warn-soft', 'bg-warn-soft'],
  ['warn-mark', 'bg-warn-mark'],
  ['loss', 'bg-loss'],
  ['loss-soft', 'bg-loss-soft'],
  ['verified', 'bg-verified'],
  ['verified-soft', 'bg-verified-soft'],
] as const;

const TYPE_SCALE = [
  ['meta', 'text-meta'],
  ['small', 'text-small'],
  ['body', 'text-body'],
  ['emph', 'text-emph font-medium'],
  ['title', 'text-title font-semibold'],
  ['headline', 'text-headline font-semibold'],
  ['figure', 'text-figure font-medium'],
  ['display', 'text-display-sm font-medium sm:text-display'],
] as const;

const AMOUNTS = ['$4,000', '$1,111', '$8,888', '−$12,480', '+$38', '$10,000'];

// 立场区按 3 行正文 + 1 行回执预留高度，立场到达、思考中、未送达都只替换内容（UI 3.6）。
const STANCE_BOX = 'flex h-[calc(var(--text-body--line-height)*3+var(--text-meta--line-height)+4px)] flex-col gap-1';

export default function DevUiPage() {
  const { lang, setLang } = useI18n();
  const reduced = useReducedMotion();
  const t = COPY[lang];

  return (
    <main className="mx-auto flex max-w-300 flex-col px-4 pb-16 sm:px-6">
      <header className="sticky top-0 z-1 flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-rule bg-paper-0 py-3">
        <h1 className="font-mono text-title font-medium">/dev/ui</h1>
        <SegmentedToggle
          label={t.langLabel}
          value={lang}
          onValueChange={setLang}
          itemWidth={40}
          options={LANGS.map((value) => ({ value, label: <span className="font-mono">{value.toUpperCase()}</span> }))}
        />
        <span className="text-meta text-ink-3">
          {t.reducedMotion}: {reduced ? t.on : t.off}
        </span>
      </header>
      <p className="max-w-160 py-4 text-body text-ink-2">{t.intro}</p>

      <Section name="Tokens">
        <ul className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4 lg:grid-cols-6">
          {SWATCHES.map(([name, bg]) => (
            <li key={name} className="flex items-center gap-2">
              <span className={cx('size-8 shrink-0 rounded-tag border border-rule', bg)} />
              <span className="font-mono text-meta text-ink-2">{name}</span>
            </li>
          ))}
        </ul>
        <ul className="flex flex-col gap-3">
          {TYPE_SCALE.map(([name, cls]) => (
            <li key={name} className="grid grid-cols-[72px_1fr] items-baseline gap-4">
              <span className="font-mono text-meta text-ink-3">{name}</span>
              <span className={cx('min-w-0', cls)}>{t.longEvent}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section name="tabular-nums">
        <div className="grid max-w-120 grid-cols-3 gap-x-6 text-emph">
          <Caption>Plex · tabular</Caption>
          <Caption>system-ui · proportional</Caption>
          <Caption>Plex Mono</Caption>
          {AMOUNTS.map((amount) => (
            <div key={amount} className="contents">
              <span className="text-right">{amount}</span>
              <span className="text-right font-[system-ui] proportional-nums">{amount}</span>
              <span className="text-right font-mono">{amount}</span>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <span className="inline-block w-[6ch] font-mono text-emph">D7/30</span>
          <span className="inline-block w-[6ch] font-mono text-emph">D30/30</span>
          <span className="text-emph text-profit">+$38 · {t.profit}</span>
          <span className="text-emph text-loss">−$120 · {t.notYet}</span>
        </div>
      </Section>

      <Section name="Long copy">
        <Row label="max-w 240 + title">
          <span className="block max-w-60 truncate text-emph font-medium" title={t.longName}>
            {t.longName}
          </span>
        </Row>
        <Row label="line-clamp 2">
          <p className="line-clamp-2 max-w-140 text-body text-ink-2">{t.longPitch}</p>
        </Row>
        <Row label="role / event / ending">
          <div className="flex flex-col gap-1">
            <span className="text-emph font-medium">{t.longRole}</span>
            <span className="text-title font-semibold">{t.longEvent}</span>
            <span className="text-display-sm font-medium sm:text-display">{t.longEnding}</span>
          </div>
        </Row>
      </Section>

      <Section name="Button">
        <Row label="primary / secondary / ghost">
          <Button variant="primary">{t.start}</Button>
          <Button variant="primary" className="min-w-44">
            {t.confirm}
          </Button>
          <Button>{t.hire}</Button>
          <Button variant="ghost">{t.cancel}</Button>
          <Button>
            <Download size={16} />
            {t.exportMd}
          </Button>
        </Row>
        <Row label="disabled">
          <Button variant="primary" disabled>
            {t.start}
          </Button>
          <Button disabled>{t.hire}</Button>
          <Button variant="ghost" disabled>
            {t.cancel}
          </Button>
        </Row>
        <Row label="disabled + Tooltip (focusableWhenDisabled)">
          <Tooltip content={t.lockedReason}>
            <Button disabled focusableWhenDisabled>
              {t.fire}
            </Button>
          </Tooltip>
        </Row>
      </Section>

      <Section name="IconButton">
        <Row label="toggle / tooltip / disabled">
          <PauseToggle t={t} />
          <Tooltip content={t.vault}>
            <IconButton icon={BookOpen} label={t.vault} />
          </Tooltip>
          <IconButton icon={Languages} label={t.langLabel} />
          <IconButton icon={BookOpen} label={t.vault} disabled />
        </Row>
      </Section>

      <Section name="Dialog">
        <Row label="Esc / Tab / Enter">
          <Dialog
            trigger={<Button>{t.fire}</Button>}
            title={t.dialogTitle}
            description={t.dialogBody}
            closeLabel={t.close}
            footer={
              <>
                <DialogClose render={<Button variant="ghost">{t.cancel}</Button>} />
                <DialogClose render={<Button variant="primary">{t.fire}</Button>} />
              </>
            }
          />
        </Row>
      </Section>

      <Section name="Drawer">
        <Row label="< 640 bottom, ≥ 640 right">
          <Drawer trigger={<Button>{t.chatTitle}</Button>} title={t.chatTitle} description={t.chatDesc} closeLabel={t.close}>
            <p className="text-body font-medium text-ink-1">{t.chatQuestion}</p>
            <p className="text-body text-ink-2">{t.longAi}</p>
            <Receipt t={t} />
            <Button className="self-start">{t.saveToVault}</Button>
          </Drawer>
        </Row>
      </Section>

      <Section name="Popover + Tooltip">
        <Row label="Popover">
          <Popover trigger={<Button variant="ghost">{t.expand}</Button>} title={t.stanceTitle}>
            <p className="text-body text-ink-2">{t.longAi}</p>
          </Popover>
        </Row>
        <Row label="Tooltip">
          <Tooltip content={t.pause}>
            <IconButton icon={Pause} label={t.pause} />
          </Tooltip>
        </Row>
      </Section>

      <Section name="Toast">
        <Row label="info / profit / warn / loss / verified">
          <Button onClick={() => toast({ tone: 'info', title: t.toastInfoTitle, description: t.toastInfoBody })}>info</Button>
          <Button onClick={() => toast({ tone: 'profit', title: t.toastProfitTitle, description: t.toastProfitBody })}>profit</Button>
          <Button onClick={() => toast({ tone: 'warn', title: t.toastWarnTitle, description: t.toastWarnBody })}>warn</Button>
          <Button onClick={() => toast({ tone: 'loss', title: t.toastLossTitle, description: t.toastLossBody })}>loss</Button>
          <Button onClick={() => toast({ tone: 'verified', title: t.toastVerifiedTitle, description: t.toastVerifiedBody })}>
            verified
          </Button>
        </Row>
      </Section>

      <Section name="SegmentedToggle">
        <SegmentedDemo t={t} />
      </Section>

      <Section name="OptionRadio">
        <DecisionDemo t={t} />
      </Section>

      <Section name="RichText + Receipt">
        <AiTextDemo t={t} lang={lang} />
      </Section>

      <Section name="MoodMeter">
        <div className="grid max-w-120 grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
          {([['Mira', 82], ['Blaze', 50], ['Juno', 34], ['Pip', 0], ['Forge', 100]] as const).map(([name, value]) => (
            <MoodMeter key={name} label={`${name} · ${t.mood}`} value={value} lowLabel={t.moodLow} />
          ))}
        </div>
      </Section>

      <Section name="Field">
        <FieldDemo key={lang} t={t} />
      </Section>

      <Section name="Stamp + Motion">
        <MotionDemo t={t} />
      </Section>

      <Section name="reveal-on-hover">
        <div className="group flex max-w-120 items-center justify-between gap-4 border-y border-rule py-2">
          <span className="min-w-0 truncate text-body">
            <span className="font-medium">Forge</span> <span className="text-ink-2">{t.longRole}</span>
          </span>
          <Button variant="ghost" className="reveal-on-hover">
            {t.chatTitle}
          </Button>
        </div>
      </Section>

      <Toaster closeLabel={t.close} />
    </main>
  );
}

function Section({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section className="grid gap-4 border-t border-rule py-8 md:grid-cols-[200px_1fr]">
      <h2 className="font-mono text-emph font-medium">{name}</h2>
      <div className="flex min-w-0 flex-col gap-6">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <Caption>{label}</Caption>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

function Caption({ children }: { children: ReactNode }) {
  return <span className="font-mono text-meta text-ink-3">{children}</span>;
}

function Receipt({ t }: { t: Copy }) {
  return (
    <span className="truncate font-mono text-meta text-ink-3">agent1qx7…a3f2 · asi1-mini · 3.2s · {t.delivered}</span>
  );
}

function PauseToggle({ t }: { t: Copy }) {
  const [paused, setPaused] = useState(false);
  return (
    <IconButton icon={paused ? Play : Pause} label={paused ? t.resume : t.pause} onClick={() => setPaused(!paused)} />
  );
}

function SegmentedDemo({ t }: { t: Copy }) {
  const [speed, setSpeed] = useState<'1' | '2'>('1');
  const [filter, setFilter] = useState<'all' | 'decision' | 'chat' | 'interview'>('all');
  return (
    <>
      <Row label="itemWidth 40 (1× / 2×)">
        <SegmentedToggle
          label={t.speed}
          value={speed}
          onValueChange={setSpeed}
          itemWidth={40}
          options={[
            { value: '1', label: <span className="font-mono">1×</span> },
            { value: '2', label: <span className="font-mono">2×</span> },
          ]}
        />
      </Row>
      <Row label="auto width">
        <SegmentedToggle
          label={t.assetType}
          value={filter}
          onValueChange={setFilter}
          options={[
            { value: 'all', label: t.filterAll },
            { value: 'decision', label: t.filterDecision },
            { value: 'chat', label: t.filterChat },
            { value: 'interview', label: t.filterInterview },
          ]}
        />
      </Row>
    </>
  );
}

function DecisionDemo({ t }: { t: Copy }) {
  const [choice, setChoice] = useState<'a' | 'b' | 'c' | null>(null);
  const chosen = { a: t.optionA, b: t.optionB, c: t.optionC };
  return (
    <>
      <div className="max-w-170 overflow-hidden rounded-panel bg-paper-1">
        <div className="flex flex-col gap-1 px-4 pt-4 pb-3">
          <h3 className="text-title font-semibold">{t.event}</h3>
          <p className="text-body text-ink-2">{t.eventBody}</p>
        </div>
        <div className="border-t border-rule">
          <OptionRadioGroup label={t.event} value={choice} onValueChange={setChoice}>
            <OptionRadio value="a" title={t.optionA} aside={t.cashAfter}>
              <div className={STANCE_BOX}>
                <p className="line-clamp-3">{t.longAi}</p>
                <span className="flex min-w-0 items-center gap-2">
                  <Receipt t={t} />
                  <Popover trigger={<button className="shrink-0 text-meta text-accent underline">{t.expand}</button>} title={t.stanceTitle}>
                    <p className="text-body text-ink-2">{t.longAi}</p>
                  </Popover>
                </span>
              </div>
            </OptionRadio>
            <OptionRadio value="b" title={t.optionB} aside={t.cashAfter}>
              <div className={STANCE_BOX}>
                <p className="text-ink-3">
                  <span className="inline-block min-w-[4ch]">{t.thinking}</span>
                </p>
                <span className="mt-auto font-mono text-meta text-ink-3">agent1qz2…9k0d · {t.sending}</span>
              </div>
            </OptionRadio>
            <OptionRadio value="c" title={t.optionC} aside={t.noBacker}>
              <div className={STANCE_BOX}>
                <p className="flex items-center gap-2 text-loss">
                  {t.undelivered}
                  <Button>{t.retry}</Button>
                </p>
              </div>
            </OptionRadio>
          </OptionRadioGroup>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-rule px-4 py-3">
          <span className="line-clamp-2 min-w-0 text-small text-ink-2">{choice ? chosen[choice] : '—'}</span>
          <Button variant="primary" className="min-w-44" disabled={!choice}>
            {t.confirm}
          </Button>
        </div>
      </div>
      <Row label="disabled group">
        <div className="w-full max-w-170 overflow-hidden rounded-panel bg-paper-1">
          <OptionRadioGroup label={t.lockedGroup} value="a" onValueChange={() => {}} disabled>
            <OptionRadio value="a" title={t.optionA} aside={t.lockedGroup} />
            <OptionRadio value="b" title={t.optionB} />
          </OptionRadioGroup>
        </div>
      </Row>
    </>
  );
}

function FieldDemo({ t }: { t: Copy }) {
  const [name, setName] = useState(t.longName);
  const [pitch, setPitch] = useState(t.longPitch);
  return (
    <div className="grid max-w-160 gap-6">
      <Field label={t.productName} value={name} onValueChange={setName} maxLength={40} description={t.nameHint} />
      <Field label={t.pitch} value={pitch} onValueChange={setPitch} maxLength={200} multiline />
      <Field label={t.productName} value="" onValueChange={() => {}} maxLength={40} error={t.nameError} />
      <Field label={t.targetUsers} value={t.targetSample} onValueChange={() => {}} disabled />
    </div>
  );
}

function MotionDemo({ t }: { t: Copy }) {
  const [run, setRun] = useState(0);
  const [cash, setCash] = useState(3412);
  return (
    <>
      <Row label="replay">
        <Button
          onClick={() => {
            setRun(run + 1);
            setCash(cash === 3412 ? 4000 : 3412);
          }}
        >
          {t.replay}
        </Button>
      </Row>
      <Row label="stamp">
        <span key={`s${run}`} className="flex flex-wrap items-center gap-4">
          <Stamp icon={StampIcon}>{t.decided}</Stamp>
          <Stamp tone="verified" icon={BadgeCheck}>
            Verified Live uAgent
          </Stamp>
        </span>
      </Row>
      <Row label="grade stamp: S A B C F1">
        <span key={`g${run}`} className="flex flex-wrap items-center gap-6">
          <Stamp size="grade">S</Stamp>
          <Stamp size="grade" tone="profit">
            A
          </Stamp>
          <Stamp size="grade" tone="ink">
            B
          </Stamp>
          <Stamp size="grade" tone="muted">
            C
          </Stamp>
          <Stamp size="grade" tone="loss">
            F1
          </Stamp>
        </span>
      </Row>
      <Row label="enter / figure (bounce 0) / unlock">
        <motion.span
          key={`e${run}`}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={spring.enter}
          className="text-emph text-profit"
        >
          D7 +$38
        </motion.span>
        <Figure value={cash} />
        <motion.span
          key={`u${run}`}
          initial={{ rotate: -12 }}
          animate={{ rotate: 0 }}
          transition={spring.unlock}
          className="inline-grid size-8 place-items-center text-ink-2"
        >
          {run % 2 ? <LockOpen size={20} /> : <Lock size={20} />}
        </motion.span>
      </Row>
    </>
  );
}

// figure Token：金额数字不回弹；减少动态效果时直接跳到终值。
function Figure({ value }: { value: number }) {
  const reduced = useReducedMotion();
  const amount = useMotionValue(value);
  const text = useTransform(amount, (latest) => usd.format(Math.round(latest)));
  useEffect(() => {
    if (reduced) {
      amount.jump(value);
      return;
    }
    const controls = animate(amount, value, spring.figure);
    return () => controls.stop();
  }, [amount, value, reduced]);
  return <motion.span className="inline-block min-w-[9ch] text-right text-figure font-medium">{text}</motion.span>;
}

const SAMPLE_ADDRESS = 'agent1qv2cxfl3r772kxh64javs4t3vgc4dcx2kdf9am0ry05c8f7y35m7zqp0qzf';

// 真实的 RichText 和 Receipt：白名单节点、`<b>` 原样显示、回执行的 5 种状态、AI 文本语言与界面不同时的语言标签。
function AiTextDemo({ t, lang }: { t: Copy; lang: Lang }) {
  const [startedAt] = useState(() => new Date(Date.now() - 7000).toISOString());
  const other: Lang = lang === 'en' ? 'ja' : 'en';
  const meta = (inferenceSource: string, metaLang: Lang) => ({
    messageId: 'msg-sample',
    address: SAMPLE_ADDRESS,
    inferenceSource,
    latencyMs: 3200,
    ackAt: startedAt,
    requestedAt: startedAt,
    lang: metaLang,
  });
  const base = { id: 'stance:1:A', kind: 'stance', agentId: 'mira', day: 1, requestedAt: startedAt } as const;
  const rows: [string, AiEntry][] = [
    ['arrived · local-sim', { ...base, status: 'arrived', text: COPY[lang].aiRich, meta: meta('local-sim', lang) }],
    [`arrived · asi1-mini · ${other}`, { ...base, status: 'arrived', text: COPY[other].aiRich, meta: meta('asi1-mini', other) }],
    ['pending', { ...base, status: 'pending' }],
    ['pending · acked', { ...base, status: 'pending', ackAt: startedAt }],
    ['failed', { ...base, status: 'failed', statusKey: 'agent.undelivered' }],
  ];
  return (
    <div className="flex max-w-160 flex-col divide-y divide-rule">
      {rows.map(([label, entry]) => (
        <div key={label} className="flex flex-col gap-2 py-4">
          <Caption>{label}</Caption>
          <div className="text-body text-ink-1">
            {entry.status === 'arrived' ? <RichText text={entry.text ?? ''} /> : entry.status === 'pending' ? <p className="text-ink-2"><Thinking since={entry.requestedAt} /></p> : <p className="text-ink-2">{t.undelivered}</p>}
          </div>
          <AiReceipt entry={entry} address={SAMPLE_ADDRESS} />
        </div>
      ))}
    </div>
  );
}
