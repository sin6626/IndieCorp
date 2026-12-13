import { applyEffects, cashCost, effectDirections, findEmployee, halvedForLex, hasStaff, onlineStaff, removeEmployee } from './effects.ts';
import type { EffectDirections } from './effects.ts';
import { grade } from './endings.ts';
import { isSeed } from './rng.ts';
import {
  dailyBurn,
  dailyIncome,
  inConflict,
  inSynergy,
  isProfitable,
  morale,
  runwayDays,
  scheduleCrisis,
  settleDay,
  takeSnapshot,
  ultimatumQueue,
} from './settle.ts';
import type { Failure } from './settle.ts';
import { advocacyScale, assignSpeakers } from './speakers.ts';
import {
  BASE_EVENTS,
  CRISIS_RULES,
  ECONOMY,
  MOOD,
  OFFICIAL_STAFF,
  RULE_FEATURES,
  STAFFING,
  TOTAL_DAYS,
  fixedDecisionOn,
  officialProfile,
  optionsOf,
  stageOf,
} from './tables.ts';
import { EngineError } from './types.ts';
import type {
  Action,
  Attr,
  DecisionOption,
  DecisionSource,
  Ending,
  EndingCode,
  EngineErrorCode,
  GameState,
  HireSpec,
  OptionId,
  Phase,
  PriceTier,
  Rules,
  StaffId,
  StaffProfile,
} from './types.ts';

const OPTION_IDS: readonly OptionId[] = ['A', 'B', 'C'];

export function createGame(seed: number, rules: Rules): GameState {
  if (!isSeed(seed)) throw new EngineError('invalidSeed', `种子必须是 32 位无符号整数，收到 ${seed}`);
  if (!Object.hasOwn(RULE_FEATURES, rules)) throw new EngineError('notInRules', `未知规则版本 ${String(rules)}`);
  return {
    rules,
    seed,
    rng: seed,
    day: 1,
    phase: 'founding',
    cash: ECONOMY.startingCash,
    mrr: 0,
    nps: ECONOMY.startingNps,
    paidUsers: 0,
    waitlist: 0,
    price: null,
    newUserPrice: null,
    prepaidShare: 0,
    overheadMultiplier: 1,
    seatCap: STAFFING.startingSeats,
    staff: [],
    departed: [],
    modifiers: [],
    decision: null,
    ultimatumQueue: [],
    mediated: [],
    crisis: { scheduled: null, count: 0, lastDay: null, seen: [] },
    chatsUsed: [0, 0, 0, 0, 0],
    lastStrain: 0,
    dayEnd: null,
    history: [],
    log: [],
    ending: null,
  };
}

/** 唯一的状态推进入口：克隆一次，执行操作并写入操作日志。非法操作抛出 `EngineError`，原状态不变。 */
export function applyAction(state: GameState, action: Action): GameState {
  const draft = JSON.parse(JSON.stringify(state)) as GameState;
  step(draft, action);
  return draft;
}

export function endDay(state: GameState): GameState {
  return applyAction(state, { type: 'endDay' });
}

export function ending(state: GameState): Ending | null {
  return state.ending;
}

function fail(code: EngineErrorCode, message: string): never {
  throw new EngineError(code, message);
}

function requirePhase(game: GameState, ...allowed: Phase[]): void {
  if (!allowed.includes(game.phase)) fail('wrongPhase', `当前阶段 ${game.phase} 不能执行该操作`);
}

function requireEmployee(game: GameState, id: StaffId) {
  return findEmployee(game, id) ?? fail('notEmployed', `${id} 不在职`);
}

/** 外部员工的 id 就是它的 uAgents 地址（PRD 11.1），不会与官方员工或复盘官的 id 相撞。 */
const AGENT_ADDRESS = /^agent1q[0-9a-z]+$/;

/**
 * 官方员工按数据表雇佣。外部员工的属性和日费率等于所选岗位的官方员工（PRD 11.1）：
 * 日志里只读岗位，不读任何属性或日费率，伪造的日志改不了外部员工的数值。
 */
function resolveProfile(game: GameState, spec: HireSpec): StaffProfile {
  const official = officialProfile(spec.staffId);
  if (official) return official;
  if (!RULE_FEATURES[game.rules].externals) fail('notInRules', `${game.rules} 规则不开放外部员工`);
  const template = OFFICIAL_STAFF.find((profile) => profile.role === spec.role);
  if (!template || !AGENT_ADDRESS.test(spec.staffId)) fail('invalidProfile', `外部员工 ${spec.staffId} 的地址或岗位无效`);
  return { ...template, id: spec.staffId, external: true };
}

function hire(game: GameState, spec: HireSpec, free: boolean): void {
  const profile = resolveProfile(game, spec);
  if (findEmployee(game, profile.id)) fail('alreadyEmployed', `${profile.id} 已在职`);
  if (game.departed.includes(profile.id)) fail('departed', `${profile.id} 本局已离开，不可再雇`);
  if (!free) {
    if (game.staff.length >= game.seatCap) fail('noFreeSeat', '没有空工位');
    if (game.cash < profile.dailyRate) fail('insufficientCash', `现金少于签约费 $${profile.dailyRate}`);
    game.cash -= profile.dailyRate;
  }
  game.staff.push({ profile, dailyRate: profile.dailyRate, mood: MOOD.hired, offline: false, returnDay: null });
}

function fire(game: GameState, id: StaffId, replacement: HireSpec | undefined): void {
  if (!RULE_FEATURES[game.rules].firing) fail('notInRules', `${game.rules} 规则不开放解雇`);
  const employee = requireEmployee(game, id);
  const awol = employee.profile.external && employee.offline;
  if (game.staff.length === 1 && !(awol && replacement)) fail('lastEmployee', '最后 1 名在职员工不可解雇');
  if (replacement && game.staff.length !== 1) fail('invalidAction', '只有解雇失联的最后 1 名员工时才能同时补招');
  const severance = awol ? 0 : STAFFING.severanceDays * employee.dailyRate;
  // 免遣散费时不看现金：决策花费可能让日内现金暂时为负。
  if (severance > 0 && game.cash < severance) fail('insufficientCash', `现金少于遣散费 $${severance}`);
  removeEmployee(game, id, !awol, MOOD.fired);
  if (replacement) hire(game, replacement, true);
}

function isDisabled(game: GameState, option: DecisionOption): boolean {
  return option.effects.some((effect) => effect.kind === 'layoff') && game.staff.length <= 1;
}

/** PRD 5.4 第 7 步：应用选项效果和倡议者心情。 */
function resolveDecision(game: GameState, option: OptionId, layoffTarget: StaffId | null): void {
  const decision = game.decision ?? fail('wrongPhase', '当前没有待拍板的决策');
  const index = OPTION_IDS.indexOf(option);
  const chosen = optionsOf(decision.source)[index] ?? fail('invalidAction', `未知选项 ${option}`);
  const advocateId = decision.speakers[index] ?? null;
  const advocate = advocateId === null ? undefined : findEmployee(game, advocateId);
  applyEffects(game, chosen.effects, advocacyScale(advocate, chosen), layoffTarget);

  const conflicts = RULE_FEATURES[game.rules].chemistry;
  decision.speakers.forEach((speakerId, speakerIndex) => {
    const speaker = speakerId === null ? undefined : findEmployee(game, speakerId);
    if (!speaker || speaker.offline) return;
    if (speakerIndex === index) speaker.mood += MOOD.chosenSpeaker;
    else speaker.mood -= conflicts && advocate && inConflict(speaker, advocate) ? MOOD.conflictRejectedSpeaker : MOOD.rejectedSpeaker;
  });
  game.decision = null;
  game.phase = 'open';
}

function choose(game: GameState, kind: DecisionSource['kind'], option: OptionId): void {
  requirePhase(game, 'decision');
  const decision = game.decision;
  if (!decision || decision.source.kind !== kind || decision.chosen !== null) fail('wrongPhase', '当前决策不接受该选择');
  const picked = optionsOf(decision.source)[OPTION_IDS.indexOf(option)] ?? fail('invalidAction', `未知选项 ${option}`);
  if (isDisabled(game, picked)) fail('optionDisabled', `选项 ${option} 当前不可选`);
  if (picked.effects.some((effect) => effect.kind === 'layoff')) decision.chosen = option;
  else resolveDecision(game, option, null);
}

/** 新一天开始：失联恢复、基础事件冲击、排出当天的决策与倡议者。 */
function startDay(game: GameState): void {
  for (const employee of game.staff) {
    if (employee.returnDay === game.day) {
      employee.offline = false;
      employee.returnDay = null;
    }
  }
  const baseEvent = BASE_EVENTS[game.day];
  if (baseEvent) applyEffects(game, hasStaff(game, 'lex') ? baseEvent.map(halvedForLex) : baseEvent, 1);

  const fixed = fixedDecisionOn(game.day);
  let source: DecisionSource | null = fixed ? { kind: 'fixed', event: fixed.event } : null;
  if (!source && game.crisis.scheduled) {
    source = { kind: 'crisis', crisis: game.crisis.scheduled };
    if (game.crisis.scheduled === 'outage') applyEffects(game, [{ kind: 'nps', delta: CRISIS_RULES.outageShock }], 1);
    game.crisis.scheduled = null;
  }
  game.decision = source && {
    source,
    speakers: assignSpeakers(game.staff, optionsOf(source)),
    variant: fixed?.event === 'scaleCrisis' ? (game.lastStrain > 0 ? 'outage' : 'reviews') : null,
    chosen: null,
  };
  game.phase = source ? 'decision' : 'open';
}

function finish(game: GameState, code: EndingCode): void {
  game.ending = { code, day: game.day };
  game.phase = 'over';
}

/** 结束这一天：写快照；命中失败条件或摊牌后无人在职时结束对局，否则排定危机，再定级或进入次日。 */
function closeDay(game: GameState, failure: Failure | null): void {
  const dayEnd = game.dayEnd ?? fail('wrongPhase', '当天还没有日终结算');
  game.history.push(takeSnapshot(game, dayEnd.income, dayEnd.burn));
  game.dayEnd = null;
  if (failure) return finish(game, failure);
  if (game.staff.length === 0) return finish(game, 'F2');
  scheduleCrisis(game, dayEnd.capacity);
  if (game.day === TOTAL_DAYS) return finish(game, grade(game));
  game.day += 1;
  startDay(game);
}

function settle(game: GameState): void {
  const { income, burn, capacity, failure } = settleDay(game);
  game.dayEnd = { income, burn, capacity };
  if (failure) return closeDay(game, failure);
  game.ultimatumQueue = ultimatumQueue(game);
  if (game.ultimatumQueue.length) game.phase = 'ultimatum';
  else closeDay(game, null);
}

function ultimatum(game: GameState, id: StaffId, choice: 'raise' | 'mediate' | 'release'): void {
  requirePhase(game, 'ultimatum');
  if (game.ultimatumQueue[0] !== id) fail('ultimatumOrder', `下一位摊牌的员工是 ${game.ultimatumQueue[0]}`);
  const employee = requireEmployee(game, id);
  if (choice === 'raise') {
    employee.dailyRate *= MOOD.raiseRate;
    employee.mood = MOOD.raisedMood;
  } else if (choice === 'mediate') {
    if (game.mediated.includes(id)) fail('mediationUsed', `${id} 本局已调解过`);
    game.mediated.push(id);
    employee.mood += MOOD.mediate;
  } else if (choice === 'release') {
    removeEmployee(game, id, false, MOOD.released);
  } else {
    fail('invalidAction', `未知摊牌选项 ${String(choice)}`);
  }
  game.ultimatumQueue.shift();
  if (game.ultimatumQueue.length === 0) closeDay(game, null);
}

function requireExternal(game: GameState, id: StaffId) {
  const employee = requireEmployee(game, id);
  if (!employee.profile.external) fail('notExternal', `${id} 不是外部员工，不会失联或恢复`);
  return employee;
}

/** 在草稿上校验并执行一条操作，成功后追加日志条目。实时操作和重放都只走这里。 */
export function step(game: GameState, action: Action): void {
  const entry = { ...action, seq: game.log.length, day: game.day };
  switch (action.type) {
    case 'hire':
      requirePhase(game, 'founding', 'open');
      hire(game, action, game.phase === 'founding');
      if (game.phase === 'founding' && game.staff.length === STAFFING.startingSeats) startDay(game);
      break;
    case 'fire':
      requirePhase(game, 'open');
      fire(game, action.staffId, action.replacement);
      break;
    case 'decide':
      choose(game, 'fixed', action.option);
      break;
    case 'decideCrisis':
      choose(game, 'crisis', action.option);
      break;
    case 'layoff': {
      requirePhase(game, 'decision');
      const chosen = game.decision?.chosen ?? fail('wrongPhase', '没有等待裁员对象的协商裁员');
      requireEmployee(game, action.staffId);
      resolveDecision(game, chosen, action.staffId);
      break;
    }
    case 'chatAnswered': {
      requirePhase(game, 'decision', 'open');
      const employee = requireEmployee(game, action.staffId);
      if (employee.offline) fail('staffOffline', `${action.staffId} 失联中，不可私聊`);
      const stage = stageOf(game.day) - 1;
      if ((game.chatsUsed[stage] ?? 0) >= STAFFING.chatsPerStage) fail('chatQuotaExceeded', `第 ${stage + 1} 阶段的私聊额度已用完`);
      game.chatsUsed[stage] = (game.chatsUsed[stage] ?? 0) + 1;
      employee.mood += MOOD.chatAnswered;
      break;
    }
    case 'agentOffline': {
      requirePhase(game, 'decision', 'open');
      const employee = requireExternal(game, action.staffId);
      if (employee.offline) fail('invalidAction', `${action.staffId} 已经失联`);
      employee.offline = true;
      break;
    }
    case 'agentOnline': {
      requirePhase(game, 'decision', 'open');
      const employee = requireExternal(game, action.staffId);
      if (!employee.offline || employee.returnDay !== null) fail('invalidAction', `${action.staffId} 不在失联状态`);
      employee.returnDay = game.day + 1;
      break;
    }
    case 'ultimatum':
      ultimatum(game, action.staffId, action.choice);
      break;
    case 'endDay':
      requirePhase(game, 'open');
      settle(game);
      break;
    default:
      fail('invalidAction', `未知操作 ${String((action as { type?: unknown }).type)}`);
  }
  game.log.push(entry);
}

export interface DecisionOptionView {
  id: OptionId;
  lead: Attr;
  speaker: StaffId | null;
  scale: number;
  cashCost: number;
  directions: EffectDirections;
  disabled: boolean;
}

export interface DecisionView {
  day: number;
  source: DecisionSource;
  variant: 'outage' | 'reviews' | null;
  awaitingLayoffTarget: boolean;
  options: DecisionOptionView[];
}

export function currentDecision(state: GameState): DecisionView | null {
  const decision = state.decision;
  if (!decision) return null;
  return {
    day: state.day,
    source: decision.source,
    variant: decision.variant,
    awaitingLayoffTarget: decision.chosen !== null,
    options: optionsOf(decision.source).map((option, index) => {
      const speaker = decision.speakers[index] ?? null;
      return {
        id: option.id,
        lead: option.lead,
        speaker,
        scale: advocacyScale(speaker === null ? undefined : findEmployee(state, speaker), option),
        cashCost: cashCost(state, option.effects),
        directions: effectDirections(option.effects),
        disabled: isDisabled(state, option),
      };
    }),
  };
}

/** 人事摊牌对话框（PRD 6.8）：当前轮到的员工和 3 个选项的可用性。 */
export interface UltimatumView {
  staffId: StaffId;
  mood: number;
  /** 调解每名员工每局 1 次 */
  canMediate: boolean;
  /** 提价留人后的日费率 */
  raisedRate: number;
  /** 当天排在他后面、还要摊牌的员工 */
  waiting: StaffId[];
}

export function currentUltimatum(state: GameState): UltimatumView | null {
  const [staffId, ...waiting] = state.phase === 'ultimatum' ? state.ultimatumQueue : [];
  const employee = staffId === undefined ? undefined : findEmployee(state, staffId);
  if (!employee) return null;
  return { staffId: employee.profile.id, mood: employee.mood, canMediate: !state.mediated.includes(employee.profile.id), raisedRate: employee.dailyRate * MOOD.raiseRate, waiting };
}

export interface ChemistryPair {
  kind: 'synergy' | 'conflict';
  /** 按入职顺序，a 先入职 */
  a: StaffId;
  b: StaffId;
}

/** 在职员工之间生效的化学反应组合（PRD 7.3），v3 起才有；失联的外部员工也算在职。 */
export function chemistryPairs(state: GameState): ChemistryPair[] {
  if (!RULE_FEATURES[state.rules].chemistry) return [];
  return state.staff.flatMap((a, index) =>
    state.staff.slice(index + 1).flatMap((b): ChemistryPair[] => {
      const kind = inSynergy(a, b) ? 'synergy' : inConflict(a, b) ? 'conflict' : null;
      return kind ? [{ kind, a: a.profile.id, b: b.profile.id }] : [];
    }),
  );
}

export interface Derived {
  stage: number;
  dailyBurn: number;
  dailyIncome: number;
  profitable: boolean;
  runwayDays: number | null;
  prepaidShare: number;
  paidUsers: number;
  averagePrice: number | null;
  newUserPrice: number | null;
  price: PriceTier | null;
  waitlist: number;
  morale: number;
  headcount: number;
  onlineHeadcount: number;
  seatCap: number;
  chatsLeft: number;
}

export function derived(state: GameState): Derived {
  const stage = stageOf(state.day);
  return {
    stage,
    dailyBurn: dailyBurn(state),
    dailyIncome: dailyIncome(state),
    profitable: isProfitable(state),
    runwayDays: runwayDays(state),
    prepaidShare: state.prepaidShare,
    paidUsers: state.paidUsers,
    averagePrice: state.paidUsers !== 0 ? state.mrr / state.paidUsers : state.newUserPrice,
    newUserPrice: state.newUserPrice,
    price: state.price,
    waitlist: state.waitlist,
    morale: morale(state),
    headcount: state.staff.length,
    onlineHeadcount: onlineStaff(state).length,
    seatCap: state.seatCap,
    chatsLeft: STAFFING.chatsPerStage - (state.chatsUsed[stage - 1] ?? 0),
  };
}
