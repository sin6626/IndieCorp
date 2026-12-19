/**
 * 对局控制器：包住引擎状态、操作日志、AI 文本条目和唯一的日历时钟，对外只给订阅和只读快照。
 *
 * 全控制器只创建一个定时器：它按固定间隔检查时钟，走满一天就推进日终。浏览器能力（时间、定时器、页面可见性、存储）
 * 全部由构造参数注入，node --test 不依赖任何浏览器全局对象。
 */

import { applyAction, createGame, currentDecision, currentUltimatum, derived, ending } from '@indiecorp/engine';
import type { Action, DecisionView, Derived, Ending, GameState, HireSpec, Rules, StaffId, UltimatumChoice, UltimatumView } from '@indiecorp/engine';
import { Clock } from './clock.ts';
import type { ClockSnapshot, Speed } from './clock.ts';
import { afterDayEnd, decisionOutcome } from './outcome.ts';
import type { DecisionOutcome } from './outcome.ts';
import { writeSave } from './save.ts';
import { studioView } from './studio.ts';
import type { StudioView } from './studio.ts';
import type { AiEntry, Idea, KeyValueStorage, SavedGame } from './save.ts';

export interface Scheduler {
  now(): number;
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface VisibilitySource {
  hidden(): boolean;
  /** 页面可见性变化时回调，返回取消订阅函数。 */
  subscribe(listener: (hidden: boolean) => void): () => void;
}

export interface ControllerDeps {
  scheduler: Scheduler;
  storage?: KeyValueStorage;
  visibility?: VisibilitySource;
  /** 检查时钟的间隔；日终最多晚这么久触发。 */
  tickMs?: number;
}

/** 新开的对局用这套规则；存档和日志按自己记下的规则重放。 */
export const CURRENT_RULES: Rules = 'v4';

export interface GameSetup {
  seed: number;
  /** 默认 CURRENT_RULES */
  rules?: Rules;
  sessionId: string | null;
  idea: Idea;
  /** 官方员工只写 id；外部员工用 hireSpec() 给出地址加岗位 */
  team: readonly (StaffId | HireSpec)[];
}

export interface GameSnapshot {
  state: GameState;
  derived: Derived;
  decision: DecisionView | null;
  /** 人事摊牌对话框：当前轮到的员工、能否调解、提价后的日费率和排在后面的人（v3） */
  ultimatum: UltimatumView | null;
  /** 2D 工作室：8 个固定工位与各自的状态、争论连线、全场景警报和庆祝 */
  studio: StudioView;
  ending: Ending | null;
  clock: ClockSnapshot;
  idea: Idea;
  startedAt: string;
  /** null 表示编排服务签发失败、用本地种子开局：不可上榜（R7）。 */
  sessionId: string | null;
  texts: readonly AiEntry[];
  /**
   * 最近一次拍板（固定决策或危机，协商裁员要等选完对象）的回执，之后每次日终更新 betweenDays。只在内存里，读档和重开为 null。
   * 一直留到界面调 dismissDecisionOutcome() 或下一次拍板换成新的：下一张决策卡出现时还在，带着之间几天的变化。
   */
  lastDecisionOutcome: DecisionOutcome | null;
}

/** 决策卡、摊牌对话框关闭 1 秒后日历恢复推进（PRD 5.4 第 10 步）。 */
export const DECISION_RESUME_DELAY_MS = 1000;
const DECISION_ACTIONS = new Set<Action['type']>(['decide', 'decideCrisis', 'layoff', 'ultimatum']);
/** 能让决策卡结算的操作：选完选项（协商裁员的选项要等选完对象） */
const RESOLVING_ACTIONS = new Set<Action['type']>(['decide', 'decideCrisis', 'layoff']);

export class GameController {
  readonly clock: Clock;
  private state: GameState;
  private texts: AiEntry[];
  private readonly idea: Idea;
  private readonly startedAt: string;
  private readonly sessionId: string | null;
  private readonly deps: ControllerDeps;
  private readonly timer: unknown;
  private readonly stopWatchingVisibility: () => void;
  private readonly listeners = new Set<() => void>();
  private snapshot: GameSnapshot | null = null;
  private savedDays: number;
  private outcome: DecisionOutcome | null = null;

  static create(setup: GameSetup, deps: ControllerDeps): GameController {
    let state = createGame(setup.seed, setup.rules ?? CURRENT_RULES);
    for (const member of setup.team) state = applyAction(state, { type: 'hire', ...(typeof member === 'string' ? { staffId: member } : member) });
    const startedAt = new Date(deps.scheduler.now()).toISOString();
    return new GameController({ state, idea: setup.idea, startedAt, sessionId: setup.sessionId, texts: [] }, deps);
  }

  constructor(game: SavedGame, deps: ControllerDeps) {
    this.state = game.state;
    this.idea = game.idea;
    this.startedAt = game.startedAt;
    this.sessionId = game.sessionId;
    this.texts = game.texts;
    this.deps = deps;
    this.savedDays = game.state.history.length;
    this.clock = new Clock(() => deps.scheduler.now(), game.state.day);
    this.clock.setGate(game.state.phase !== 'open');
    if (deps.visibility?.hidden()) this.clock.pause('hidden');
    this.stopWatchingVisibility = deps.visibility?.subscribe((hidden) => this.changeClock(() => (hidden ? this.clock.pause('hidden') : this.clock.resume('hidden')))) ?? (() => {});
    this.timer = deps.scheduler.setInterval(() => this.tick(), deps.tickMs ?? 100);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): GameSnapshot => {
    if (this.snapshot) return this.snapshot;
    const facts = derived(this.state);
    const decision = currentDecision(this.state);
    this.snapshot = {
      state: this.state,
      derived: facts,
      decision,
      ultimatum: currentUltimatum(this.state),
      studio: studioView({ state: this.state, derived: facts, decision, texts: this.texts }),
      ending: ending(this.state),
      clock: this.clock.snapshot(),
      idea: this.idea,
      startedAt: this.startedAt,
      sessionId: this.sessionId,
      texts: this.texts,
      lastDecisionOutcome: this.outcome,
    };
    return this.snapshot;
  };

  /** 玩家操作（雇佣、解雇、拍板、私聊已答复等）。非法操作抛出引擎的 EngineError，状态不变。 */
  act(action: Action): void {
    const before = this.state;
    const decision = RESOLVING_ACTIONS.has(action.type) ? currentDecision(before) : null;
    this.state = applyAction(this.state, action);
    if (decision && this.state.decision === null) {
      const option = action.type === 'layoff' ? before.decision?.chosen : 'option' in action ? action.option : undefined;
      if (option) this.outcome = decisionOutcome(before, this.state, decision, option);
    }
    if (DECISION_ACTIONS.has(action.type) && this.state.phase === 'open') this.clock.hold(DECISION_RESUME_DELAY_MS);
    this.afterChange();
  }

  /** 人事摊牌（PRD 6.8）：对当前轮到的员工提价留人、调解或放手。同一天多人时引擎按心情从低到高排好，下一位随后弹出。 */
  resolveUltimatum(choice: UltimatumChoice): void {
    const current = currentUltimatum(this.state);
    if (!current) throw new Error('当前没有人事摊牌');
    this.act({ type: 'ultimatum', staffId: current.staffId, choice });
  }

  /** 界面关掉拍板回执。 */
  dismissDecisionOutcome(): void {
    if (this.outcome === null) return;
    this.outcome = null;
    this.emit();
  }

  pause(): void {
    this.changeClock(() => this.clock.pause('manual'));
  }

  resume(): void {
    this.changeClock(() => this.clock.resume('manual'));
  }

  openPanel(): void {
    this.changeClock(() => this.clock.pause('panel'));
  }

  closePanel(): void {
    this.changeClock(() => this.clock.resume('panel'));
  }

  setSpeed(speed: Speed): void {
    this.changeClock(() => this.clock.setSpeed(speed));
  }

  /** 按 id 新增或整条替换一个 AI 位置。对局结束后不再有日终，资产和私聊到达时就地补写存档。 */
  upsertText(entry: AiEntry): void {
    const index = this.texts.findIndex((item) => item.id === entry.id);
    this.texts = index < 0 ? [...this.texts, entry] : this.texts.map((item, i) => (i === index ? entry : item));
    if (this.state.phase === 'over') this.save();
    this.emit();
  }

  dispose(): void {
    this.deps.scheduler.clearInterval(this.timer);
    this.stopWatchingVisibility();
    this.listeners.clear();
  }

  private tick(): void {
    const wasPaused = this.clock.paused;
    if (this.clock.due()) {
      this.state = applyAction(this.state, { type: 'endDay' });
      this.afterChange();
    } else if (wasPaused && !this.clock.paused) {
      // 决策后的 1 秒停顿到期，时钟恢复推进。
      this.emit();
    }
  }

  private changeClock(change: () => void): void {
    change();
    this.emit();
  }

  private afterChange(): void {
    if (this.state.day !== this.clock.day) this.clock.startDay(this.state.day);
    this.clock.setGate(this.state.phase !== 'open');
    // 引擎每结束一天就多一条快照：这时存档（PRD 15「每天日终」），回执量到这次日终。
    if (this.state.history.length > this.savedDays) {
      this.savedDays = this.state.history.length;
      if (this.outcome) this.outcome = afterDayEnd(this.outcome, this.state.history.at(-1)!);
      this.save();
    }
    this.emit();
  }

  private save(): void {
    if (this.deps.storage) writeSave(this.deps.storage, { state: this.state, idea: this.idea, startedAt: this.startedAt, sessionId: this.sessionId, texts: this.texts });
  }

  private emit(): void {
    this.snapshot = null;
    for (const listener of this.listeners) listener();
  }
}
