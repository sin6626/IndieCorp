import { createGame } from '@indiecorp/engine';
import { ArrowDown, ArrowRight, Play, Trophy, TriangleAlert } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { productName, useI18n, usePlay, usePlays, useRuntime } from '../../app/runtime.tsx';
import type { SavedGame } from '../../app/runtime.tsx';
import { Brand, TopBar } from '../../app/TopBar.tsx';
import { CURRENT_RULES, SITE_URL_MAX, clearSave, formatMoney, readSave, useStore } from '../../core/index.ts';
import type { Idea, RestoreResult, SiteInspectResult } from '../../core/index.ts';
import { Button } from '../../ui/Button.tsx';
import { Field } from '../../ui/Field.tsx';
import { AsiOneLink } from '../play/drawers/AgentLink.tsx';
import { SiteImport } from './SiteImport.tsx';
import type { SiteContext } from './SiteImport.tsx';

const PRESETS = ['relayPost', 'vetBuddy', 'beanPass', 'locaQuest'] as const;
/** 首屏「先玩再说」按钮用的预设，和点预设列表第一行走同一条开局路径。 */
const FEATURED = PRESETS[0];
/** PRD 4.1：一句话描述去掉首尾空白后 10~200 个字符。 */
const PITCH = { min: 10, max: 200 };
const NAME_MAX = 40;
const USERS_MAX = 80;
/** 开局资金和 MRR 直接取引擎开局状态：每局都一样，服务端才能按同一起点重放 D30 榜单的提交。 */
const START = createGame(0, CURRENT_RULES);

export function HomeScreen() {
  const { storage } = useRuntime();
  const plays = usePlays();
  const { t } = useI18n();
  const navigate = useNavigate();
  const [saved, setSaved] = useState(() => readSave(storage));
  // 从阵容页回来改点子时，表单带上刚才的点子和官网上下文；否则承接 Blaze 沙盘链接的 ?url= / ?name= / ?pitch= / ?users=。
  const play = usePlay();
  const draft = play && !play.controller ? play.idea : null;
  const [params] = useSearchParams();
  const query = (key: string, max: number) => (params.get(key) ?? '').trim().slice(0, max);
  const linkName = query('name', NAME_MAX);
  const [name, setName] = useState(draft?.name ?? linkName);
  const [oneLiner, setOneLiner] = useState(draft?.oneLiner ?? query('pitch', PITCH.max));
  const [targetUsers, setTargetUsers] = useState(draft?.targetUsers ?? query('users', USERS_MAX));
  const [site, setSite] = useState<SiteContext | null>(draft?.siteBrief ? { brief: draft.siteBrief, url: draft.siteUrl } : null);
  const linkUrl = draft ? '' : query('url', SITE_URL_MAX);
  // 抓取成功：链接里带了产品名就留着它，其余字段换成体检给的建议。
  const fill = (result: SiteInspectResult) => {
    setName(linkName || result.suggestedName.slice(0, NAME_MAX));
    setOneLiner(result.suggestedOneLiner.slice(0, PITCH.max));
    setTargetUsers(result.suggestedTargetUsers.slice(0, USERS_MAX));
    // 规范化后的地址超过存档上限就不带地址，摘要照常带上。
    setSite({ brief: result.siteBrief, url: result.url.length <= SITE_URL_MAX ? result.url : undefined, check: result });
  };

  const pitch = oneLiner.trim();
  const pitchValid = pitch.length >= PITCH.min && pitch.length <= PITCH.max;
  const pitchRule = t('ui.home.oneLinerRule');

  const begin = (idea: Idea) => {
    plays.newGame(idea);
    navigate('/play');
  };
  const presetIdea = (preset: (typeof PRESETS)[number]): Idea => ({
    name: t(`content.presets.${preset}.name`),
    oneLiner: t(`content.presets.${preset}.oneLiner`),
    targetUsers: t(`content.presets.${preset}.targetUsers`),
  });
  const featured = presetIdea(FEATURED);
  // 「填入我的产品 / 网址」：平滑滚到表单区，焦点放进第一个输入框（官网地址），表单区描一圈 accent 边框 1.6 秒再淡出。
  // 减少动态效果时直接跳过去，边框直接出现、直接消失。边框用 outline，不占版面。
  const own = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  const [flash, setFlash] = useState(0);
  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(0), 1600);
    return () => clearTimeout(timer);
  }, [flash]);
  const toOwn = () => {
    own.current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    own.current?.querySelector('input')?.focus({ preventScroll: true });
    setFlash((count) => count + 1);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!pitchValid) return;
    const context = site ? { siteBrief: site.brief, ...(site.url ? { siteUrl: site.url } : {}) } : {};
    begin({ name: name.trim(), oneLiner: pitch, targetUsers: targetUsers.trim(), ...context });
  };

  return (
    <>
      {/* 挂牌与排行榜入口放在顶栏品牌旁，右端的语言与状态位不动（UI 3.6 固定锚定）；窄屏排行榜只留图标，不挤挂牌入口，也不把预设推出首屏。 */}
      <TopBar>
        <Brand />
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
          {/* 首屏一键开玩（Merry Shipmas 试玩反馈）：有存档时「继续上局」是主按钮，这里退成次按钮，同屏只留一个主操作。 */}
          <div className="mt-1 flex flex-col gap-2 sm:flex-row sm:items-center">
            <Button variant={saved?.ok ? 'secondary' : 'primary'} onClick={() => begin(featured)} className="sm:min-w-56">
              <Play aria-hidden />
              {t('ui.home.playNow', { product: featured.name })}
            </Button>
            <Button variant="ghost" onClick={toOwn}>
              {t('ui.home.ownJump')}
              <ArrowDown aria-hidden />
            </Button>
          </div>
          <LiveLine />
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

        {/* 单列时也用 minmax(0, 1fr)：官网体检结果里截断的长域名不会把整列撑出视口。 */}
        <div className="grid grid-cols-1 gap-8 md:grid-cols-2 md:gap-12">
          <section aria-labelledby="presets-title" className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <h2 id="presets-title" className="text-title font-semibold text-ink-1">
                {t('ui.home.presets')}
              </h2>
              <p className="text-small text-ink-2">{t('ui.home.presetsHint')}</p>
            </div>
            <ul className="-mx-3 flex flex-col divide-y divide-rule border-y border-rule">
              {PRESETS.map((preset) => {
                const idea = presetIdea(preset);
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

          {/* scroll-mt 96px：让出吸顶顶栏，标题和高亮边框也都落在嵌框右上角 72px 高的悬浮工具条下方。 */}
          <section
            ref={own}
            aria-labelledby="own-title"
            data-flash={flash ? '' : undefined}
            className="flex scroll-mt-24 flex-col gap-3 rounded-card outline-2 outline-offset-8 outline-transparent data-flash:outline-accent motion-safe:transition-[outline-color] motion-safe:duration-300 motion-safe:ease-ledger"
          >
            <div className="flex flex-col gap-1">
              <h2 id="own-title" className="text-title font-semibold text-ink-1">
                {t('ui.home.own')}
              </h2>
              {/* 为什么不能填自己的营收（Merry Shipmas 试玩反馈）：开局数字统一，D30 榜单才能在服务端公平重放。 */}
              <p className="text-small text-ink-2">{t('ui.home.ownNote', { cash: formatMoney(START.cash), mrr: formatMoney(START.mrr) })}</p>
            </div>
            <SiteImport initialUrl={draft?.siteUrl ?? linkUrl} autoInspect={linkUrl !== ''} site={site} onResult={fill} onClear={() => setSite(null)} />
            <form onSubmit={submit} className="flex flex-col gap-4">
              <Field
                label={t('ui.home.productName')}
                value={name}
                onValueChange={setName}
                maxLength={NAME_MAX}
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
                maxLength={USERS_MAX}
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
 * 副标题下的实时数据：人才市场拉到名录后写在线 uAgent 数（外部 Agent 离线的不算）和累计雇佣次数，有外部 Agent 时再写外部数；拉取中和离线时留空，不提示。
 * 数据行固定高度（窄屏两行、宽屏一行），数据到达不推动下面的预设和表单。ASI:One 入口是构建时配置，宽屏靠行尾，窄屏另起一行。
 */
function LiveLine() {
  const { t } = useI18n();
  const { market, blazeAsi1Url } = useRuntime();
  const { status, agents } = useStore(market);
  useEffect(() => {
    void market.load();
  }, [market]);
  const list = status === 'ready' ? Object.values(agents) : [];
  const external = list.filter((agent) => !agent.official).length;
  const parts = [
    t('ui.home.liveOnline', { online: list.filter((agent) => agent.official || agent.status !== 'offline').length }),
    t('ui.home.liveHires', { hires: list.reduce((sum, agent) => sum + agent.hireCount, 0) }),
    ...(external > 0 ? [t('ui.home.liveExternal', { external })] : []),
  ];
  return (
    <div className="flex flex-col gap-2 text-meta text-ink-3 md:flex-row md:items-center md:justify-between md:gap-4">
      {/* 只在「 · 」处折行，不把一段数据拆到两行。 */}
      <p data-anchor="live" className="h-9 md:h-5">
        {list.length > 0 &&
          parts.map((part, index) => (
            <Fragment key={index}>
              {index > 0 && ' · '}
              <span className="whitespace-nowrap">{part}</span>
            </Fragment>
          ))}
      </p>
      {blazeAsi1Url && <AsiOneLink href={blazeAsi1Url}>{t('ui.asi1.chat')}</AsiOneLink>}
    </div>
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
