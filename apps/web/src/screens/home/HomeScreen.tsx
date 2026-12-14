import { ArrowRight, Trophy, TriangleAlert } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { productName, useI18n, usePlay, usePlays, useRuntime } from '../../app/runtime.tsx';
import type { SavedGame } from '../../app/runtime.tsx';
import { TopBar } from '../../app/TopBar.tsx';
import { clearSave, readSave } from '../../core/index.ts';
import type { Idea, RestoreResult } from '../../core/index.ts';
import { Button } from '../../ui/Button.tsx';
import { Field } from '../../ui/Field.tsx';

const PRESETS = ['relayPost', 'vetBuddy', 'beanPass', 'locaQuest'] as const;
/** PRD 4.1：一句话描述去掉首尾空白后 10~200 个字符。 */
const PITCH = { min: 10, max: 200 };

export function HomeScreen() {
  const { storage } = useRuntime();
  const plays = usePlays();
  const { t } = useI18n();
  const navigate = useNavigate();
  const [saved, setSaved] = useState(() => readSave(storage));
  // 从阵容页回来改点子时，表单带上刚才的点子。
  const play = usePlay();
  const draft = play && !play.controller ? play.idea : null;
  const [name, setName] = useState(draft?.name ?? '');
  const [oneLiner, setOneLiner] = useState(draft?.oneLiner ?? '');
  const [targetUsers, setTargetUsers] = useState(draft?.targetUsers ?? '');

  const pitch = oneLiner.trim();
  const pitchValid = pitch.length >= PITCH.min && pitch.length <= PITCH.max;
  const pitchRule = t('ui.home.oneLinerRule');

  const begin = (idea: Idea) => {
    plays.newGame(idea);
    navigate('/play');
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pitchValid) begin({ name: name.trim(), oneLiner: pitch, targetUsers: targetUsers.trim() });
  };

  return (
    <>
      {/* 挂牌与排行榜入口放在顶栏品牌旁，右端的语言与状态位不动（UI 3.6 固定锚定）；窄屏排行榜只留图标，不挤挂牌入口，也不把预设推出首屏。 */}
      <TopBar>
        <span className="text-emph font-semibold text-ink-1">{t('ui.brand')}</span>
        <Link to="/list-agent" className="block h-10 min-w-0 truncate rounded-control px-2 text-small leading-10 text-ink-2 transition-surface hover:bg-paper-2 hover:text-ink-1 sm:h-auto sm:py-1 sm:leading-5">
          {t('ui.listAgent.entry')}
        </Link>
        <Link
          to="/leaderboard"
          aria-label={t('ui.leaderboard.entry')}
          className="flex size-10 shrink-0 items-center justify-center gap-1 rounded-control text-small text-ink-2 transition-surface hover:bg-paper-2 hover:text-ink-1 sm:size-auto sm:px-2 sm:py-1"
        >
          <Trophy aria-hidden />
          <span className="hidden whitespace-nowrap sm:inline">{t('ui.leaderboard.entry')}</span>
        </Link>
      </TopBar>
      <main className="mx-auto flex max-w-300 flex-col gap-6 px-4 pt-6 pb-12 sm:gap-10 sm:px-6 sm:pt-12">
        <header className="flex max-w-180 flex-col gap-3">
          <h1 className="text-display-sm font-medium break-keep wrap-break-word text-ink-1 sm:text-display">{t('ui.home.title')}</h1>
          <p className="text-body text-ink-2 sm:text-emph sm:font-normal">{t('ui.home.subtitle')}</p>
        </header>

        <ResumeCard
          saved={saved}
          onResume={(game) => {
            plays.resume(game);
            navigate('/play');
          }}
          onDiscard={() => {
            clearSave(storage);
            setSaved(null);
          }}
        />

        <div className="grid gap-8 md:grid-cols-2 md:gap-12">
          <section aria-labelledby="presets-title" className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <h2 id="presets-title" className="text-title font-semibold text-ink-1">
                {t('ui.home.presets')}
              </h2>
              <p className="text-small text-ink-2">{t('ui.home.presetsHint')}</p>
            </div>
            <ul className="-mx-3 flex flex-col divide-y divide-rule border-y border-rule">
              {PRESETS.map((preset) => {
                const idea = {
                  name: t(`content.presets.${preset}.name`),
                  oneLiner: t(`content.presets.${preset}.oneLiner`),
                  targetUsers: t(`content.presets.${preset}.targetUsers`),
                };
                return (
                  <li key={preset}>
                    <button
                      type="button"
                      onClick={() => begin(idea)}
                      className="grid w-full grid-cols-[1fr_auto] items-center gap-x-4 px-3 py-3 text-left transition-surface hover:bg-paper-2"
                    >
                      <span className="flex min-w-0 flex-col">
                        <span className="text-emph font-medium text-ink-1">{idea.name}</span>
                        <span className="truncate text-small text-ink-2 sm:line-clamp-2 sm:whitespace-normal">{idea.oneLiner}</span>
                      </span>
                      <ArrowRight aria-hidden className="text-ink-2" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          <section aria-labelledby="own-title" className="flex flex-col gap-3">
            <h2 id="own-title" className="text-title font-semibold text-ink-1">
              {t('ui.home.own')}
            </h2>
            <form onSubmit={submit} className="flex flex-col gap-4">
              <Field
                label={t('ui.home.productName')}
                value={name}
                onValueChange={setName}
                maxLength={40}
                description={t('ui.home.productNameRule', { fallback: t('content.defaults.productName') })}
              />
              {/* 规则常驻在字段下方；写了但不够长时同一行换成错误色，文字不变，表单高度不变。 */}
              <Field
                label={t('ui.home.oneLiner')}
                value={oneLiner}
                onValueChange={setOneLiner}
                maxLength={PITCH.max}
                multiline
                description={pitchRule}
                error={pitch.length > 0 && !pitchValid ? pitchRule : undefined}
              />
              <Field
                label={t('ui.home.targetUsers')}
                value={targetUsers}
                onValueChange={setTargetUsers}
                maxLength={80}
                description={t('ui.home.targetUsersRule')}
              />
              <Button type="submit" variant="primary" disabled={!pitchValid} className="min-w-44 self-end">
                {t('ui.home.start')}
              </Button>
            </form>
          </section>
        </div>
      </main>
      <footer className="border-t border-rule">
        <div className="mx-auto max-w-300 px-4 py-6 sm:px-6">
          <p className="max-w-180 text-small text-ink-2">{t('content.privacy.footer')}</p>
        </div>
      </footer>
    </>
  );
}

/**
 * PRD 15：未结束的存档显示「继续上局」和「新开一局」；已结束的对局保留到开新局为止，显示「查看上局结局」（可再次导出）和「新开一局」；
 * 版本不一致或损坏时只能新开一局。
 */
function ResumeCard({ saved, onResume, onDiscard }: { saved: RestoreResult; onResume: (game: SavedGame) => void; onDiscard: () => void }) {
  const { t } = useI18n();
  if (!saved) return null;
  const ending = saved.ok ? saved.game.state.ending : null;
  return (
    <section className="flex flex-col gap-3 rounded-card border border-rule bg-paper-1 p-4 sm:flex-row sm:items-center sm:gap-6">
      {saved.ok ? (
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="text-emph font-medium text-ink-1">{t(ending ? 'ui.home.endedTitle' : 'ui.home.resumeTitle')}</h2>
          <p className="truncate text-small text-ink-2">
            {ending
              ? t('ui.home.endedMeta', { product: productName(saved.game.idea, t), ending: t(`content.endings.${ending.code}.name`) })
              : t('ui.home.resumeMeta', { product: productName(saved.game.idea, t), day: saved.game.state.day })}
          </p>
        </div>
      ) : (
        <p className="flex min-w-0 flex-1 items-start gap-2 text-body text-ink-1">
          <TriangleAlert aria-hidden className="mt-1 shrink-0 text-warn-mark" />
          {t(`content.status.${saved.statusKey}`)}
        </p>
      )}
      <div className="flex gap-2">
        {saved.ok && (
          <Button variant="primary" onClick={() => onResume(saved.game)} className="min-w-28 flex-1 sm:flex-none">
            {t(ending ? 'ui.home.viewEnding' : 'ui.home.resume')}
          </Button>
        )}
        <Button onClick={onDiscard} className="min-w-28 flex-1 sm:flex-none">
          {t('ui.home.newGame')}
        </Button>
      </div>
    </section>
  );
}
