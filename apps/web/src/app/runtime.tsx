import { createContext, use, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { HireSpec, RoleId } from '@indiecorp/engine';
import { AgentFlows, CURRENT_RULES, GameController, GameSession, ROLE_STAFF, clearSave, staffName, translate, useStore } from '../core/index.ts';
import type { CoreRuntime, Idea, Lang, MarketListing, MessageKey, RestoreResult } from '../core/index.ts';

export type SavedGame = Extract<RestoreResult, { ok: true }>['game'];

/** 一局的 AI 链路：开局前只有会话和面试流程，点「开局」或「继续上局」后才有控制器。 */
export type Play = { idea: Idea; session: GameSession; flows: AgentFlows; controller: GameController | null };

/** 首页、阵容页和经营页共用的对局：换一局时先释放旧的定时器、事件流和订阅。 */
export class PlayStore {
  private readonly runtime: CoreRuntime;
  private play: Play | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(runtime: CoreRuntime) {
    this.runtime = runtime;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): Play | null => this.play;

  /** 首页选好点子：进入阵容页，会话等首次面试或开局时再签发。 */
  newGame(idea: Idea): void {
    const session = new GameSession(this.sessionDeps());
    this.replace({ idea, session, flows: this.flows(session, idea), controller: null });
  }

  /** 阵容页「开局」：复用面试时签发的会话；签发失败时用本地种子开局（不可上榜）。旧存档就此作废。外部员工用 hireSpec() 给出地址加岗位。 */
  async start(team: readonly (string | HireSpec)[]): Promise<void> {
    const play = this.play;
    if (!play || play.controller) return;
    const { seed, sessionId } = await play.session.start();
    if (this.play !== play) return;
    clearSave(this.runtime.storage);
    const controller = GameController.create({ seed, rules: CURRENT_RULES, sessionId, idea: play.idea, team }, this.controllerDeps());
    play.flows.attach(controller);
    this.set({ ...play, controller });
  }

  /** 首页「继续上局」：回到最近一次日终，同一会话接着发请求。 */
  resume(game: SavedGame): void {
    const session = GameSession.resume(this.sessionDeps(), game.sessionId);
    const flows = this.flows(session, game.idea);
    const controller = new GameController(game, this.controllerDeps());
    flows.attach(controller);
    this.replace({ idea: game.idea, session, flows, controller });
  }

  private sessionDeps() {
    const { api, openEvents, storage } = this.runtime;
    return { api, openEvents, storage };
  }

  private controllerDeps() {
    const { scheduler, storage, visibility } = this.runtime;
    return { scheduler, storage, visibility };
  }

  private flows(session: GameSession, idea: Idea): AgentFlows {
    return new AgentFlows({ session, idea, lang: this.runtime.i18n.getLang });
  }

  private replace(next: Play): void {
    const old = this.play;
    old?.controller?.dispose();
    old?.flows.dispose();
    old?.session.dispose();
    this.set(next);
  }

  private set(play: Play): void {
    this.play = play;
    for (const listener of this.listeners) listener();
  }
}

const RuntimeContext = createContext<{ runtime: CoreRuntime; plays: PlayStore } | null>(null);

export function RuntimeProvider({ runtime, children }: { runtime: CoreRuntime; children: ReactNode }) {
  const [plays] = useState(() => new PlayStore(runtime));
  return <RuntimeContext value={{ runtime, plays }}>{children}</RuntimeContext>;
}

function useContext() {
  const value = use(RuntimeContext);
  if (!value) throw new Error('缺少 RuntimeProvider');
  return value;
}

export function useRuntime(): CoreRuntime {
  return useContext().runtime;
}

export function usePlays(): PlayStore {
  return useContext().plays;
}

export function usePlay(): Play | null {
  return useStore(usePlays());
}

export type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

/** 当前界面语言和翻译函数：切换语言时所有用到它的组件重渲染，不刷新页面。 */
export function useI18n(): { lang: Lang; t: Translate; setLang: (lang: Lang) => void } {
  const { i18n } = useRuntime();
  const lang = useSyncExternalStore(i18n.subscribe, i18n.getLang);
  return { lang, t: (key, params) => translate(lang, key, params), setLang: (next) => i18n.setLang(next) };
}

/** 产品名留空时显示当前语言的「我的产品」（PRD 4.1）。 */
export function productName(idea: Idea, t: Translate): string {
  return idea.name || t('content.defaults.productName');
}

/** PRD 7.1：uAgent 地址显示前 10 位和后 4 位。 */
export function shortAddress(address: string): string {
  return `${address.slice(0, 10)}…${address.slice(-4)}`;
}

/**
 * 员工的显示名与岗位。外部员工的 id 是 uAgent 地址：名字取人才市场里作者填的；市场还没拉到、编排服务离线或已下架时
 * 显示缩短的地址（前 10 后 4），65 位原串不进界面。岗位按所选岗位的官方员工显示（PRD 11.1）；导出和知识库也要传同一份 `market`。
 */
export function useStaffLabels() {
  const { t } = useI18n();
  const market = useStore(useRuntime().market).agents;
  return {
    market,
    name: (id: string) => {
      const name = staffName(id, market);
      return name === id && id.startsWith('agent1q') ? shortAddress(id) : name;
    },
    /** uAgent 地址：官方员工从人才市场取（没加载时为空），外部员工的 id 本身就是地址。 */
    address: (id: string): string | undefined => market[id]?.address ?? (id.startsWith('agent1q') ? id : undefined),
    role: (id: string, role?: RoleId) => {
      const listed: MarketListing | undefined = market[id];
      const known = role ?? (listed && !listed.official ? listed.role : undefined);
      const staff = id.startsWith('agent1q') ? known && ROLE_STAFF[known] : id;
      return staff ? t(`content.staff.${staff}.role` as MessageKey) : '';
    },
  };
}
