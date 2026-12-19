import { I18n } from '../i18n/runtime.ts';
import { Api, logCall } from './api/client.ts';
import { asi1ProfileUrl } from './api/types.ts';
import type { SiteInspectResult } from './api/types.ts';
import { closeOnPageHide } from './api/sse.ts';
import type { OpenEventSource, PageLifecycle } from './api/sse.ts';
import type { Scheduler, VisibilitySource } from './game/controller.ts';
import { Market } from './game/market.ts';
import { Leaderboard } from './leaderboard/leaderboard.ts';
import { safeStorage } from './game/save.ts';
import type { KeyValueStorage } from './game/save.ts';

declare global {
  interface ImportMetaEnv {
    readonly VITE_API_BASE?: string;
    /** Blaze 在 ASI:One 认领的 handle（G2），不配时全站不显示 ASI:One 入口 */
    readonly VITE_BLAZE_ASI1_HANDLE?: string;
  }
}

export interface CoreRuntime {
  /** 编排服务客户端：基址取 VITE_API_BASE，开发环境打印每次调用。 */
  api: Api;
  openEvents: OpenEventSource;
  /** 全球盈利排行榜：同源的 /api/leaderboard（Pages Functions），开发环境打印每次调用并抹掉令牌。 */
  leaderboard: Leaderboard;
  /** 人才市场：页面需要时调 market.load()，失败不影响开局；打开人才市场时调 market.refresh() 取最新的外部 Agent。 */
  market: Market;
  /** 控制器唯一的定时器和时间来源。 */
  scheduler: Scheduler;
  /** 页面隐藏按面板暂停处理，回到前台自动恢复。 */
  visibility: VisibilitySource;
  /** 存档只留 1 局。 */
  storage: KeyValueStorage;
  /** 多语言：按浏览器语言自动选择，手动选择优先，切换时改 html lang 不刷新页面。 */
  i18n: I18n;
  /** 官网体检（POST /api/inspect-url）：失败抛 `SiteInspectFailure`，原因码见 `SiteInspectError`。 */
  inspectUrl(rawUrl: string): Promise<SiteInspectResult>;
  /** 去 ASI:One 直接和 Blaze 聊天的链接，取构建时的 VITE_BLAZE_ASI1_HANDLE；没配或不合法时为 null，界面不显示入口。 */
  readonly blazeAsi1Url: string | null;
}

/**
 * 唯一读取浏览器全局对象和 import.meta.env 的地方：core 的其余模块只通过这里注入的对象访问它们。
 * 只在浏览器里调用；Node（node --test、scripts/e2e-local.ts）导入本模块不会读 import.meta.env，自己注入 fetch 和 EventSource。
 * `import.meta.env.DEV` 必须原样写在这里：生产构建把它替换成 false，`logCall` 没有引用，整段日志代码被摇树删掉。
 */
export function bootstrap(): CoreRuntime {
  const storage = safeStorage(() => window.localStorage);
  const api = new Api({ base: import.meta.env.VITE_API_BASE ?? '', fetch: (input, init) => fetch(input, init), log: import.meta.env.DEV ? logCall : undefined });
  const page: PageLifecycle = {
    subscribe(listener) {
      const hide = () => listener(false);
      const show = (event: PageTransitionEvent) => event.persisted && listener(true);
      window.addEventListener('pagehide', hide);
      window.addEventListener('pageshow', show);
      return () => {
        window.removeEventListener('pagehide', hide);
        window.removeEventListener('pageshow', show);
      };
    },
  };
  return {
    api,
    openEvents: closeOnPageHide((url) => new EventSource(url), page),
    market: new Market(api),
    leaderboard: new Leaderboard({ fetch: (input, init) => fetch(input, init), log: import.meta.env.DEV ? logCall : undefined, storage }),
    scheduler: {
      now: () => Date.now(),
      setInterval: (callback, ms) => window.setInterval(callback, ms),
      clearInterval: (handle) => window.clearInterval(handle as number),
    },
    visibility: {
      hidden: () => document.hidden,
      subscribe(listener) {
        const onChange = () => listener(document.hidden);
        document.addEventListener('visibilitychange', onChange);
        return () => document.removeEventListener('visibilitychange', onChange);
      },
    },
    storage,
    i18n: new I18n({
      browserLanguage: () => navigator.language,
      storage,
      setDocumentLang: (lang) => {
        document.documentElement.lang = lang;
      },
    }),
    blazeAsi1Url: asi1ProfileUrl(import.meta.env.VITE_BLAZE_ASI1_HANDLE),
    inspectUrl: (rawUrl) => api.inspectUrl(rawUrl),
  };
}

export { Api, ApiError, INSPECT_TIMEOUT_MS, SiteInspectFailure } from './api/client.ts';
export type { ApiCall, ApiDeps } from './api/client.ts';
export type { EventSourceLike, OpenEventSource } from './api/sse.ts';
export { ASSET_TYPES, HANDSHAKE_REASONS, ROLES, SITE_BRIEF_MAX, SITE_INSPECT_ERRORS, SITE_INSPECT_STATUS, SITE_URL_MAX, asi1ProfileUrl, parseAsi1Handle, profileUrl, wireIdea } from './api/types.ts';
export type {
  AssetContent,
  AssetType,
  ExternalMarketAgent,
  HandshakeReason,
  ListingForm,
  MarketAgent,
  OfficialMarketAgent,
  RequestPayload,
  ResignationReasons,
  RoastSummary,
  SiteInspectError,
  SiteInspectResult,
  SiteInspectStatusKey,
  StatusKey,
  VaultType,
} from './api/types.ts';
export { ListingFlow, STEP_KEYS, listingFieldErrors } from './listings/listing.ts';
export type { ListingDeps, ListingSnapshot } from './listings/listing.ts';
export { Market, authorDomain } from './game/market.ts';
export type { MarketListing, MarketSnapshot } from './game/market.ts';
export { ROLE_STAFF, fireRule, hireSpec } from './game/staffing.ts';
export type { FireRule } from './game/staffing.ts';
export { roastSummary, teamChanges } from './game/roast.ts';
export type { TeamChange } from './game/roast.ts';
export { AgentFlows, ROAST_ID, entryId, executorOf, resignationReasons } from './game/agentFlows.ts';
export type { FlowDeps, FlowsSnapshot } from './game/agentFlows.ts';
export { GameSession } from './game/session.ts';
export type { SessionDeps, SessionSnapshot } from './game/session.ts';
export { CURRENT_RULES, DECISION_RESUME_DELAY_MS, GameController } from './game/controller.ts';
export { ALARM_RUNWAY_DAYS, CELEBRATE_MRR, SEAT_COUNT, seatsFromLog, studioView } from './game/studio.ts';
export type { Alarm, Argument, Celebration, Seat, StudioState, StudioView } from './game/studio.ts';
export type { ControllerDeps, GameSetup, GameSnapshot, Scheduler, VisibilitySource } from './game/controller.ts';
export type { DecisionOutcome, Metrics, MoodDelta } from './game/outcome.ts';
export type { ClockSnapshot, Speed } from './game/clock.ts';
export { INTERRUPTED_KEY, clearSave, loadFromLog, readSave } from './game/save.ts';
export type { AiEntry, AiMeta, Idea, KeyValueStorage, RestoreFailure, RestoreResult } from './game/save.ts';
export { useGame, useStore } from './game/useGame.ts';
export { VAULT_TYPES, entryMarkdown, isExternal, staffName, vaultEntries, vaultType } from './vault/vault.ts';
export type { MarketAgents } from './vault/vault.ts';
export { parseRichText } from './text/markdown.ts';
export type { BlockNode, InlineNode } from './text/markdown.ts';
export { exportMarkdown, productSlug } from './export/markdown.ts';
export type { ExportGame } from './export/markdown.ts';
export { I18n, LANGS, formatMoney, matchLanguage, translate } from '../i18n/runtime.ts';
export type { Lang, MessageKey } from '../i18n/runtime.ts';
export { LEADERBOARD_RULES, LEADERBOARD_STATUS, Leaderboard, LeaderboardError, isLeaderboardEntry, leaderboardSubmission, shareUrl, starAgents } from './leaderboard/leaderboard.ts';
export type {
  Eligibility,
  LeaderboardDeps,
  LeaderboardEntry,
  LeaderboardPreview,
  LeaderboardStatus,
  LeaderboardSubmission,
  SubmitBlock,
  SubmitGame,
  SubmitResult,
  Submitted,
} from './leaderboard/leaderboard.ts';
