/**
 * 面试、立场、资产、私聊四条 uAgent 流程（PRD 5.4~5.6、7.4、8.6、9），加上 v2 的外部员工失联与恢复、复盘官（PRD 7.5、11.4）。
 *
 * - 面试：每名候选人 1 次成功；失败不扣次数，可以换题重试。面试在开局前就会发生，所以面试条目归这里管。
 * - 立场与资产：`attach` 后订阅控制器。出现决策卡就并行给倡议者发立场；日志里出现已了结的决策、知识库里还没有它的
 *   资产时，给执行人发资产。不管拍板是谁调的 `controller.act`，资产都不会漏发；CEO 拍板从不等待立场。
 * - 私聊：每阶段 3 次；只有答复到达才写「私聊已答复」扣额度，失败不扣。在途的私聊先占住额度，防止并发超额。
 * - 对局内的条目都存进控制器（随存档保存），重试沿用同一个位置 id。
 * - 外部员工失联与恢复都写进操作日志：在职外部员工的请求以 agent.unresponsive 失败 → agentOffline；
 *   失联员工的请求成功回复或 offline_retry 恢复 → agentOnline（引擎：次日起在线）。所有请求都经这里的回调，不会漏写。
 * - 每个关键决策日，给在这天之前就已失联、还没排定恢复的外部员工各发 1 次 offline_retry。
 * - 对局结束（v2 起）后发 1 次 roast，摘要只来自引擎状态（game/roast.ts）。
 * - 人事摊牌（v3）：每轮到一名员工，就给他发 1 次 resignation 写离职信。同一天多人时引擎按心情从低到高排队，
 *   前一位处理完 `ultimatum.staffId` 切换，下一轮 sync 给下一位发。离职信失败不挡 CEO 做选择，界面给重试。
 * - 立场预取（PRD 8.2）：决策卡关闭后，在后台给下一个固定决策日的官方倡议者发立场请求，结果先放在这里，不进存档、不写日志。
 *   到那天时语言、在职名单（含在线或失联）和每个选项的倡议者都没变，就直接复用：已到达的立场立刻显示，在途的接着收同一个请求的回复。
 *   任何一项变了就作废，按原路径重新请求；作废的那批请求晚到的回复不会写进决策卡。开局前不预取，本地种子局和额度不够时也不预取。
 */

import { EngineError, chemistryPairs, stageOf } from '@indiecorp/engine';
import type { Action, CrisisId, DecisionOptionView, DecisionSource, Derived, EventId, GameState, OptionId, StaffId } from '@indiecorp/engine';
import type { Lang } from '../../i18n/runtime.ts';
import { wireIdea } from '../api/types.ts';
import type { AssetType, ChatContext, DecisionBody, Idea, RequestPayload, ResignationReasons, TeamMember } from '../api/types.ts';
import { decisionAt, decisionBody, pastDecisions, rejectedInARow, rivalsOf } from './decisions.ts';
import type { PastDecision } from './decisions.ts';
import { PREFETCH_RESERVE, SESSION_REQUEST_LIMIT, nextFixedDay, rosterSignature, upcomingDecision } from './prefetch.ts';
import { promptName, roastSummary } from './roast.ts';
import type { GameController, GameSnapshot } from './controller.ts';
import type { AiEntry } from './save.ts';
import type { EntryPatch, GameSession } from './session.ts';

export { decisionAt, decisionBody, pastDecisions } from './decisions.ts';
export type { PastDecision } from './decisions.ts';

export const entryId = {
  stance: (day: number, option: OptionId) => `stance:${day}:${option}`,
  asset: (day: number) => `asset:${day}`,
  chat: (n: number) => `chat:${n}`,
  note: (chatId: string) => `note:${chatId}`,
  interview: (staffId: StaffId) => `interview:${staffId}`,
  /** 关键决策日给失联外部员工的恢复检查 */
  retry: (day: number, staffId: StaffId) => `retry:${day}:${staffId}`,
  /** 人事摊牌的离职信：`day` 是摊牌那天（日终结算的那一天） */
  resignation: (day: number, staffId: StaffId) => `resignation:${day}:${staffId}`,
};
/** 结局页的复盘官复盘：一局只有一条。 */
export const ROAST_ID = 'roast';

/** PRD 10.1 的资产来源；v4 的 16 张动态事件各自对应最贴近的资产类型。 */
const FIXED_ASSETS: Record<EventId, AssetType> = {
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
  growthBan: 'launch_post',
  designViral: 'landing_hero',
  ossLicense: 'objection_reply',
  ceaseDesist: 'positioning',
  llmBillSpike: 'pricing',
  whaleRefund: 'objection_reply',
  enterpriseSqueeze: 'pricing',
  ddosExtortion: 'objection_reply',
  internBreakout: 'launch_post',
  microVcOffer: 'positioning',
  cloneAttack: 'competitor_counter',
  phLaunchSurge: 'launch_post',
  cashFreelance: 'positioning',
  podcastInvite: 'launch_post',
  acquireRival: 'competitor_counter',
  teamBurnout: 'positioning',
};
const CRISIS_ASSETS: Record<CrisisId, AssetType> = { cashCrunch: 'pricing', outage: 'objection_reply', reviewStorm: 'objection_reply', bigDeal: 'pricing' };

const CHAT_HISTORY = 3;
const CHAT_ANSWER_LIMIT = 600;

export function assetTypeOf(source: DecisionSource): AssetType {
  return source.kind === 'fixed' ? FIXED_ASSETS[source.event] : CRISIS_ASSETS[source.crisis];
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

const round1 = (value: number) => Math.round(value * 10) / 10;
const MAX_REJECTED = 10;

/** 离职信的原因素材（PRD 6.8）：心情、跑道、冲突对象、连续被否决的次数。冲突对象只写姓名或缩写地址。 */
export function resignationReasons(state: GameState, derived: Derived, staffId: StaffId): ResignationReasons {
  const employee = state.staff.find((item) => item.profile.id === staffId);
  return {
    mood: round1(employee?.mood ?? 0),
    runwayDays: derived.runwayDays === null ? null : round1(derived.runwayDays),
    conflictWith: chemistryPairs(state).flatMap((pair) =>
      pair.kind === 'conflict' && (pair.a === staffId || pair.b === staffId) ? [promptName(pair.a === staffId ? pair.b : pair.a)] : [],
    ),
    rejectedInARow: Math.min(MAX_REJECTED, rejectedInARow(state, staffId)),
  };
}

/** 立场请求：`against` 与工位标签「For X · Against Y」都取自 `rivalsOf`（v6-M1），员工反驳的就是工位上写的选项。 */
export function stanceRequest(options: readonly DecisionOptionView[], option: OptionId, speaker: StaffId, decision: DecisionBody): RequestPayload {
  const against = rivalsOf(options, speaker).map((rival) => ({ option: rival.option, name: promptName(rival.staffId) }));
  return { kind: 'stance', agentId: speaker, decision, option, against };
}

/** 请求里的在职名单（v4-M1）：员工只能提名单上的同事。外部员工和复盘摘要一样只写缩写地址。 */
export function teamOf(state: GameState | undefined): TeamMember[] {
  return (state?.staff ?? []).map((employee) => ({ name: promptName(employee.profile.id), role: employee.profile.role }));
}

/** 私聊和离职信都带的当前日期与 4 项指标。 */
function stateBrief(state: GameState, derived: Derived): ChatContext['state'] {
  return { day: state.day, cash: Math.round(state.cash), mrr: Math.round(state.mrr), nps: Math.round(state.nps), morale: Math.round(derived.morale) };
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

/** 一个预取的立场：复用时把它写进 `target`（当时那局的控制器），之后到达的进展也跟着写过去。 */
interface PrefetchSlot {
  speaker: StaffId;
  /** 发出时 send() 就会写入 */
  entry: AiEntry | null;
  target: Store | null;
}

interface Prefetch {
  day: number;
  /** 预判的那张决策卡的事件：v4 到那天真实抽到的可能不同，不同就整个作废 */
  event: EventId;
  lang: Lang;
  roster: string;
  slots: Map<OptionId, PrefetchSlot>;
}

export class AgentFlows {
  private readonly deps: FlowDeps;
  private controller: GameController | null = null;
  private stopWatching: () => void = () => {};
  private checkedLog = -1;
  private syncing = false;
  private prefetch: Prefetch | null = null;
  /** 上一次同步时有没有打开的决策卡：从有到无就是「决策卡关闭」 */
  private decisionOpen = false;
  /** 作废的预取发出去的请求数：不在存档里，但占了单局额度 */
  private wasted = 0;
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
    this.discardPrefetch();
    this.wasted = 0;
    this.decisionOpen = controller.getSnapshot().decision !== null;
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
      ...(chat.external ? { external: true } : {}),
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

  /** 决策卡失联位的「重试一次」（PRD 11.4）：同一位置只能重试 1 次。 */
  retryOnce(id: string): boolean {
    const store = this.gameStore();
    const entry = store.read(id);
    if (!entry || entry.retried || entry.status !== 'failed' || !entry.request) return false;
    this.send(store, entry, entry.request, { retried: true });
    return true;
  }

  /** 决策卡失联位的「跳过」。 */
  skip(id: string): boolean {
    const store = this.gameStore();
    const entry = store.read(id);
    if (!entry || entry.status !== 'failed') return false;
    store.write({ ...entry, skipped: true });
    return true;
  }

  dispose(): void {
    this.stopWatching();
    this.discardPrefetch();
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
    const snapshot = this.game().getSnapshot();
    const { state, derived, decision, ultimatum } = snapshot;
    // 每次都读最新的条目：复用预取会在这一轮里写进新条目。
    const has = (id: string) => this.game().getSnapshot().texts.some((entry) => entry.id === id);
    this.settlePrefetch(state, decision, has);
    if (ultimatum && !has(entryId.resignation(state.day, ultimatum.staffId))) this.sendLetter(state, derived, ultimatum.staffId);
    if (decision) {
      const body = decisionBody(decision, this.deps.lang());
      for (const option of decision.options) {
        const id = entryId.stance(decision.day, option.id);
        if (option.speaker === null || has(id)) continue;
        this.send(this.gameStore(), { id, kind: 'stance', agentId: option.speaker, day: decision.day }, stanceRequest(decision.options, option.id, option.speaker, body));
      }
      // 当天才失联的人不查：决策位上有「重试一次」。
      for (const employee of state.staff) {
        const agentId = employee.profile.id;
        const id = entryId.retry(decision.day, agentId);
        const since = state.log.findLast((entry) => entry.type === 'agentOffline' && entry.staffId === agentId)?.day;
        if (!employee.offline || employee.returnDay !== null || since === undefined || since >= decision.day || has(id)) continue;
        this.send(this.gameStore(), { id, kind: 'offline_retry', agentId, day: decision.day }, { kind: 'offline_retry', agentId });
      }
    }
    if (state.ending && state.rules !== 'v1' && !has(ROAST_ID)) {
      this.send(this.gameStore(), { id: ROAST_ID, kind: 'roast', agentId: 'roast', day: state.day }, { kind: 'roast', agentId: 'roast', summary: roastSummary(state, this.deps.lang()) });
    }
    const closed = this.decisionOpen && !decision;
    this.decisionOpen = decision !== null;
    if (state.log.length !== this.checkedLog) {
      this.checkedLog = state.log.length;
      for (const past of pastDecisions(state)) if (!has(entryId.asset(past.day))) this.sendAsset(state, past);
    }
    if (closed) this.startPrefetch(snapshot);
  }

  /** 决策卡刚关闭：给下一个固定决策日的官方倡议者发立场请求。外部员工不预取（他们没回应会被记失联，预取不能写日志）。 */
  private startPrefetch({ state, texts, sessionId }: GameSnapshot): void {
    const day = nextFixedDay(state.day);
    if (state.phase !== 'open' || state.ending || sessionId === null || day === null || this.prefetch?.day === day) return;
    const view = upcomingDecision(state, day);
    const external = (id: StaffId) => state.staff.some((employee) => employee.profile.id === id && employee.profile.external);
    const options = view?.options.filter((option) => option.speaker !== null && !external(option.speaker)) ?? [];
    const used = texts.filter((entry) => entry.request).length + this.snapshot.interviews.length + this.wasted;
    if (!view || view.source.kind !== 'fixed' || options.length === 0 || used + options.length > SESSION_REQUEST_LIMIT - PREFETCH_RESERVE) return;

    const lang = this.deps.lang();
    const body = decisionBody(view, lang);
    const prefetch: Prefetch = { day, event: view.source.event, lang, roster: rosterSignature(state), slots: new Map() };
    this.prefetch = prefetch;
    for (const option of options) {
      const speaker = option.speaker!;
      const slot: PrefetchSlot = { speaker, entry: null, target: null };
      const store: Store = {
        read: () => slot.entry ?? undefined,
        write: (entry) => {
          slot.entry = entry;
          slot.target?.write(entry);
        },
      };
      prefetch.slots.set(option.id, slot);
      this.send(store, { id: entryId.stance(day, option.id), kind: 'stance', agentId: speaker, day }, stanceRequest(view.options, option.id, speaker, body));
    }
  }

  /**
   * 每次同步先核对预取：语言或在职名单变了、日子过了、对局结束就作废；到了那个固定决策日，事件不是预判的那张（v4 抽牌）也整个作废；
   * 倡议者没变、还没失败的选项直接复用，其余选项按原路径由调用方重新请求。
   */
  private settlePrefetch(state: GameState, decision: GameSnapshot['decision'], has: (id: string) => boolean): void {
    const prefetch = this.prefetch;
    if (!prefetch) return;
    if (prefetch.lang !== this.deps.lang() || prefetch.roster !== rosterSignature(state) || state.day > prefetch.day || state.ending) return this.discardPrefetch();
    if (decision?.day !== prefetch.day || decision.source.kind !== 'fixed') return;
    if (decision.source.event !== prefetch.event) return this.discardPrefetch();
    const target = this.gameStore();
    for (const option of decision.options) {
      const slot = prefetch.slots.get(option.id);
      if (!slot?.entry || slot.speaker !== option.speaker || slot.entry.status === 'failed' || has(slot.entry.id)) continue;
      slot.target = target;
      target.write(slot.entry);
      prefetch.slots.delete(option.id);
    }
    this.discardPrefetch();
  }

  /** 没被复用的预取请求就此作废：它们晚到的回复只写进各自的预取槽，不会进任何一局的决策卡。 */
  private discardPrefetch(): void {
    this.wasted += this.prefetch?.slots.size ?? 0;
    this.prefetch = null;
  }

  private sendLetter(state: GameState, derived: Derived, agentId: StaffId): void {
    const request: RequestPayload = { kind: 'resignation', agentId, state: stateBrief(state, derived), reasons: resignationReasons(state, derived, agentId) };
    this.send(this.gameStore(), { id: entryId.resignation(state.day, agentId), kind: 'resignation', agentId, day: state.day }, request);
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

  private send(store: Store, slot: Pick<AiEntry, 'id' | 'kind' | 'agentId' | 'day'>, request: RequestPayload, extra: Partial<AiEntry> = {}): void {
    const base: AiEntry = { id: slot.id, kind: slot.kind, agentId: slot.agentId, day: slot.day, status: 'pending', request, requestedAt: new Date().toISOString(), ...extra };
    store.write(base);
    const team = teamOf(this.controller?.getSnapshot().state);
    this.deps.session.send({ ...request, lang: this.deps.lang(), idea: wireIdea(this.deps.idea), team }, (patch: EntryPatch) => {
      const current = store.read(slot.id);
      if (!current) return;
      store.write({ ...current, ...patch });
      if (patch.status === 'arrived' && slot.kind === 'chat') this.act({ type: 'chatAnswered', staffId: slot.agentId });
      if (patch.status) this.trackPresence(slot.agentId, patch);
    });
  }

  /** PRD 11.4：在职外部员工没回应就记失联；失联员工又回应了（含 offline_retry 恢复）就记恢复，次日起在线。 */
  private trackPresence(staffId: StaffId, patch: EntryPatch): void {
    const employee = this.controller?.getSnapshot().state.staff.find((item) => item.profile.id === staffId);
    if (!employee?.profile.external) return;
    if (patch.status === 'failed' && patch.statusKey === 'agent.unresponsive' && !employee.offline) this.act({ type: 'agentOffline', staffId });
    if (patch.status === 'arrived' && employee.offline && employee.returnDay === null) this.act({ type: 'agentOnline', staffId });
  }

  /**
   * 回复到达时才写的日志事件（私聊已答复、失联、恢复）。答复可能晚到：员工已离开、对局已结束或正在人事摊牌时引擎会拒绝，
   * 这时只显示文字、不写日志。
   */
  private act(action: Action): void {
    try {
      this.controller?.act(action);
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
    return { state: stateBrief(state, derived), recentDecisions, history };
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
