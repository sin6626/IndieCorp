/**
 * 面试、立场、资产、私聊四条 uAgent 流程（PRD 5.4~5.6、7.4、8.6、9）。
 *
 * - 面试：每名候选人 1 次成功；失败不扣次数，可以换题重试。面试在开局前就会发生，所以面试条目归这里管。
 * - 立场与资产：`attach` 后订阅控制器。出现决策卡就并行给倡议者发立场；日志里出现已了结的决策、知识库里还没有它的
 *   资产时，给执行人发资产。不管拍板是谁调的 `controller.act`，资产都不会漏发；CEO 拍板从不等待立场。
 * - 私聊：每阶段 3 次；只有答复到达才写「私聊已答复」扣额度，失败不扣。在途的私聊先占住额度，防止并发超额。
 * - 对局内的条目都存进控制器（随存档保存），重试沿用同一个位置 id。
 */

import { EngineError, currentDecision, replay, stageOf } from '@indiecorp/engine';
import type { CrisisId, DecisionOptionView, DecisionSource, DecisionView, FixedEventId, GameState, OptionId, StaffId } from '@indiecorp/engine';
import { translate } from '../../i18n/runtime.ts';
import type { Lang, MessageKey } from '../../i18n/runtime.ts';
import type { AssetType, ChatContext, DecisionBody, Idea, RequestPayload } from '../api/types.ts';
import type { GameController, GameSnapshot } from './controller.ts';
import type { AiEntry } from './save.ts';
import type { EntryPatch, GameSession } from './session.ts';

export const entryId = {
  stance: (day: number, option: OptionId) => `stance:${day}:${option}`,
  asset: (day: number) => `asset:${day}`,
  chat: (n: number) => `chat:${n}`,
  note: (chatId: string) => `note:${chatId}`,
  interview: (staffId: StaffId) => `interview:${staffId}`,
};

/** PRD 10.1 的资产来源。 */
const FIXED_ASSETS: Record<FixedEventId, AssetType> = {
  positioning: 'positioning',
  launch: 'launch_post',
  pricing: 'pricing',
  complaints: 'objection_reply',
  landing: 'landing_hero',
  growthPlay: 'launch_post',
  competitor: 'competitor_counter',
  scaleCrisis: 'objection_reply',
  sprint: 'pricing',
  finale: 'launch_post',
};
const CRISIS_ASSETS: Record<CrisisId, AssetType> = { cashCrunch: 'pricing', outage: 'objection_reply', reviewStorm: 'objection_reply', bigDeal: 'pricing' };

const CHAT_HISTORY = 3;
const CHAT_ANSWER_LIMIT = 600;

export function assetTypeOf(source: DecisionSource): AssetType {
  return source.kind === 'fixed' ? FIXED_ASSETS[source.event] : CRISIS_ASSETS[source.crisis];
}

/** 决策卡的标题和选项标题，按给定语言取本地化模板。 */
export function decisionBody(view: DecisionView, lang: Lang): DecisionBody {
  const base = view.source.kind === 'fixed' ? `content.events.${view.source.event}` : `content.crises.${view.source.crisis}`;
  return {
    day: view.day,
    title: translate(lang, `${base}.title` as MessageKey),
    options: view.options.map((option) => ({ id: option.id, title: translate(lang, `${base}.${option.id}` as MessageKey) })),
  };
}

export interface PastDecision {
  day: number;
  option: OptionId;
  /** 拍板那条日志的下标：用它之前的日志重放，就得到当时的决策卡。 */
  logIndex: number;
}

/** 日志里已经了结的决策。协商裁员选了但还在等裁员对象的不算。 */
export function pastDecisions(state: GameState): PastDecision[] {
  const past: PastDecision[] = [];
  state.log.forEach((entry, logIndex) => {
    if (entry.type !== 'decide' && entry.type !== 'decideCrisis') return;
    if (state.decision && state.day === entry.day) return;
    past.push({ day: entry.day, option: entry.option, logIndex });
  });
  return past;
}

export function decisionAt(state: GameState, logIndex: number): DecisionView | null {
  return currentDecision(replay(state.seed, state.log.slice(0, logIndex), state.rules));
}

/**
 * PRD 5.4 第 8 步：执行人是选中选项的倡议者。没有倡议者（或倡议者已不在岗、失联）时，
 * 取该选项主导属性最高的在线员工，同分取入职更早的人。没有在线员工时返回 null。
 */
export function executorOf(state: GameState, option: DecisionOptionView): StaffId | null {
  const online = state.staff.filter((employee) => !employee.offline);
  if (option.speaker !== null && online.some((employee) => employee.profile.id === option.speaker)) return option.speaker;
  let best = online[0];
  for (const employee of online) if (best && employee.profile.attrs[option.lead] > best.profile.attrs[option.lead]) best = employee;
  return best?.profile.id ?? null;
}

export interface FlowDeps {
  session: GameSession;
  /** 每次发请求时读当前界面语言（切换语言后，新请求用新语言）。 */
  lang: () => Lang;
  idea: Idea;
}

export interface FlowsSnapshot {
  interviews: readonly AiEntry[];
}

type Store = { read(id: string): AiEntry | undefined; write(entry: AiEntry): void };

export class AgentFlows {
  private readonly deps: FlowDeps;
  private controller: GameController | null = null;
  private stopWatching: () => void = () => {};
  private checkedLog = -1;
  private syncing = false;
  private snapshot: FlowsSnapshot = { interviews: [] };
  private readonly listeners = new Set<() => void>();
  private readonly interviewStore: Store = {
    read: (id) => this.snapshot.interviews.find((entry) => entry.id === id),
    write: (entry) => {
      const { interviews } = this.snapshot;
      const known = interviews.some((item) => item.id === entry.id);
      this.snapshot = { interviews: known ? interviews.map((item) => (item.id === entry.id ? entry : item)) : [...interviews, entry] };
      for (const listener of this.listeners) listener();
    },
  };

  constructor(deps: FlowDeps) {
    this.deps = deps;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): FlowsSnapshot => this.snapshot;

  /** 面试一名候选人。已经面试成功或正在面试时返回 false；失败过的可以再问（不扣次数）。 */
  interview(staffId: StaffId, question: string): boolean {
    const id = entryId.interview(staffId);
    const existing = this.interviewStore.read(id);
    if (existing && existing.status !== 'failed') return false;
    const day = this.controller?.getSnapshot().state.day ?? 0;
    this.send(this.interviewStore, { id, kind: 'interview', agentId: staffId, day }, { kind: 'interview', agentId: staffId, question });
    return true;
  }

  /** 开局后接上控制器：开始自动发立场和资产。 */
  attach(controller: GameController): void {
    this.stopWatching();
    this.controller = controller;
    this.checkedLog = -1;
    this.stopWatching = controller.subscribe(() => this.sync());
    this.sync();
  }

  /** 私聊一名在职、在线的员工。额度不够（含在途占位）或员工不可私聊时返回 null，否则返回位置 id。 */
  chat(staffId: StaffId, question: string): string | null {
    const snapshot = this.game().getSnapshot();
    if (!this.canChat(snapshot, staffId)) return null;
    const id = entryId.chat(snapshot.texts.filter((entry) => entry.kind === 'chat').length + 1);
    const request: RequestPayload = { kind: 'chat', agentId: staffId, question, ...this.chatContext(snapshot, staffId) };
    this.send(this.gameStore(), { id, kind: 'chat', agentId: staffId, day: snapshot.state.day }, request);
    return id;
  }

  /** 私聊答复下方的「收入知识库」：生成一条 chat_note 资产。 */
  saveChatNote(chatId: string): void {
    const store = this.gameStore();
    const chat = store.read(chatId);
    if (!chat || chat.status !== 'arrived' || chat.request?.kind !== 'chat' || store.read(entryId.note(chatId))) return;
    const answer = chat.text ?? '';
    store.write({
      id: entryId.note(chatId),
      kind: 'chat_note',
      agentId: chat.agentId,
      day: chat.day,
      status: 'arrived',
      text: answer,
      ...(chat.meta ? { meta: chat.meta } : {}),
      asset: { question: chat.request.question, answer },
    });
  }

  /** 「生成失败」「发言未送达」旁边的重试：按当前语言原样重发。私聊重试仍受额度约束。 */
  retry(id: string): boolean {
    const store = id.startsWith('interview:') ? this.interviewStore : this.gameStore();
    const entry = store.read(id);
    if (!entry || entry.status !== 'failed' || !entry.request) return false;
    if (entry.kind === 'chat' && !this.canChat(this.game().getSnapshot(), entry.agentId)) return false;
    this.send(store, entry, entry.request);
    return true;
  }

  dispose(): void {
    this.stopWatching();
    this.listeners.clear();
  }

  /** 自己写条目也会触发控制器通知，嵌套进来的那次直接跳过：外层这一轮会处理完所有位置。 */
  private sync(): void {
    if (this.syncing) return;
    this.syncing = true;
    try {
      this.syncNow();
    } finally {
      this.syncing = false;
    }
  }

  private syncNow(): void {
    const { state, decision, texts } = this.game().getSnapshot();
    const has = (id: string) => texts.some((entry) => entry.id === id);
    if (decision) {
      const body = decisionBody(decision, this.deps.lang());
      for (const option of decision.options) {
        const id = entryId.stance(decision.day, option.id);
        if (option.speaker === null || has(id)) continue;
        this.send(this.gameStore(), { id, kind: 'stance', agentId: option.speaker, day: decision.day }, { kind: 'stance', agentId: option.speaker, decision: body, option: option.id });
      }
    }
    if (state.log.length === this.checkedLog) return;
    this.checkedLog = state.log.length;
    for (const past of pastDecisions(state)) if (!has(entryId.asset(past.day))) this.sendAsset(state, past);
  }

  private sendAsset(state: GameState, past: PastDecision): void {
    const view = decisionAt(state, past.logIndex);
    const option = view?.options.find((item) => item.id === past.option);
    if (!view || !option) return;
    const id = entryId.asset(past.day);
    const agentId = executorOf(state, option);
    // 没有在线员工时先不发：日志再变化（例如有人恢复在线）时会再检查一次。
    if (agentId === null) return;
    const assetType = assetTypeOf(view.source);
    const price = assetType === 'pricing' && state.newUserPrice !== null ? { newUserPrice: state.newUserPrice } : {};
    const request: RequestPayload = { kind: 'asset', agentId, assetType, decision: decisionBody(view, this.deps.lang()), choice: past.option, ...price };
    this.send(this.gameStore(), { id, kind: 'asset', agentId, day: past.day }, request);
  }

  private send(store: Store, slot: Pick<AiEntry, 'id' | 'kind' | 'agentId' | 'day'>, request: RequestPayload): void {
    const base: AiEntry = { id: slot.id, kind: slot.kind, agentId: slot.agentId, day: slot.day, status: 'pending', request, requestedAt: new Date().toISOString() };
    store.write(base);
    this.deps.session.send({ ...request, lang: this.deps.lang(), idea: this.deps.idea }, (patch: EntryPatch) => {
      const current = store.read(slot.id);
      if (!current) return;
      store.write({ ...current, ...patch });
      if (patch.status === 'arrived' && slot.kind === 'chat') this.chatAnswered(slot.agentId);
    });
  }

  /** 答复到达时扣额度。日历在私聊打开时暂停，极少数情况下答复晚到、员工已离开或对局已结束，引擎会拒绝，答复照常显示。 */
  private chatAnswered(staffId: StaffId): void {
    try {
      this.controller?.act({ type: 'chatAnswered', staffId });
    } catch (error) {
      if (!(error instanceof EngineError)) throw error;
    }
  }

  private canChat(snapshot: GameSnapshot, staffId: StaffId): boolean {
    const { state, derived, texts } = snapshot;
    const employee = state.staff.find((item) => item.profile.id === staffId);
    if (!employee || employee.offline || (state.phase !== 'open' && state.phase !== 'decision')) return false;
    const inFlight = texts.filter((entry) => entry.kind === 'chat' && entry.status === 'pending' && stageOf(entry.day) === derived.stage).length;
    return derived.chatsLeft - inFlight > 0;
  }

  /** PRD 9：点子、当前日期和 4 项指标、最近 3 次决策、与该员工最近 3 轮私聊。 */
  private chatContext(snapshot: GameSnapshot, staffId: StaffId): ChatContext {
    const { state, derived, texts } = snapshot;
    const lang = this.deps.lang();
    const recentDecisions = pastDecisions(state)
      .slice(-CHAT_HISTORY)
      .flatMap((past) => {
        const view = decisionAt(state, past.logIndex);
        if (!view) return [];
        const body = decisionBody(view, lang);
        return [{ day: past.day, title: body.title, choice: body.options.find((option) => option.id === past.option)?.title ?? past.option }];
      });
    const history = texts
      .flatMap((entry) =>
        entry.agentId === staffId && entry.status === 'arrived' && entry.request?.kind === 'chat'
          ? [{ question: entry.request.question, answer: (entry.text ?? '').slice(0, CHAT_ANSWER_LIMIT) }]
          : [],
      )
      .slice(-CHAT_HISTORY);
    return {
      state: { day: state.day, cash: Math.round(state.cash), mrr: Math.round(state.mrr), nps: Math.round(state.nps), morale: Math.round(derived.morale) },
      recentDecisions,
      history,
    };
  }

  private game(): GameController {
    if (!this.controller) throw new Error('开局前只能面试：先调用 attach(controller)');
    return this.controller;
  }

  private gameStore(): Store {
    const controller = this.game();
    return {
      read: (id) => controller.getSnapshot().texts.find((entry) => entry.id === id),
      write: (entry) => controller.upsertText(entry),
    };
  }
}
