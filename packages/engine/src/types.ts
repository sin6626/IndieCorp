/** v4 = v3 全部特性加动态事件：D4~D28 的 8 个决策日从事件池里按阵容和经营态势抽牌。 */
export type Rules = 'v1' | 'v2' | 'v3' | 'v4';

export type Attr = 'ENG' | 'UX' | 'GRO' | 'RES';
export type Attributes = Readonly<Record<Attr, number>>;

/** 岗位决定化学反应组合（PRD 7.3），外部员工继承所选岗位。 */
export type RoleId = 'architect' | 'designer' | 'growth' | 'success' | 'legal' | 'intern' | 'sales' | 'data' | 'sre';

export type OfficialStaffId = 'atlas' | 'mira' | 'blaze' | 'juno' | 'lex' | 'pip' | 'rex' | 'nova' | 'forge';
export type StaffId = string;

export interface StaffProfile {
  readonly id: StaffId;
  readonly role: RoleId;
  readonly attrs: Attributes;
  readonly dailyRate: number;
  readonly external: boolean;
}

export interface Employee {
  readonly profile: StaffProfile;
  /** 当前日费率，降薪与提价留人会改变它。 */
  dailyRate: number;
  mood: number;
  offline: boolean;
  /** 失联后恢复的生效日（PRD 11.4：恢复后从次日起计为在线）。 */
  returnDay: number | null;
}

export type PriceTier = 9 | 29 | 79;
export type OptionId = 'A' | 'B' | 'C';

/** PRD 6.4 效果词表。倍率类效果保存原始倍率 `m`，执行时才计算 `m - 1`。 */
export type Effect =
  | { readonly kind: 'cash'; readonly amount: number }
  | { readonly kind: 'cashTimesMrr'; readonly k: number }
  | { readonly kind: 'nps'; readonly delta: number }
  | { readonly kind: 'npsTarget'; readonly delta: number; readonly days: number }
  | { readonly kind: 'acquisition'; readonly m: number; readonly days: number }
  | { readonly kind: 'churn'; readonly m: number; readonly days: number }
  | { readonly kind: 'waitlist'; readonly count: number }
  | { readonly kind: 'paidUsers'; readonly count: number }
  | { readonly kind: 'mrr'; readonly amount: number }
  | { readonly kind: 'price'; readonly tier: PriceTier }
  | { readonly kind: 'priceRaise'; readonly m: number }
  | { readonly kind: 'annualPrepay'; readonly p: number }
  | { readonly kind: 'mood'; readonly delta: number }
  | { readonly kind: 'overhead'; readonly m: number }
  | { readonly kind: 'wageCut'; readonly m: number }
  | { readonly kind: 'layoff' };

export interface DecisionOption {
  readonly id: OptionId;
  readonly lead: Attr;
  readonly effects: readonly Effect[];
}

export type FixedEventId =
  | 'positioning'
  | 'launch'
  | 'pricing'
  | 'complaints'
  | 'landing'
  | 'growthPlay'
  | 'competitor'
  | 'scaleCrisis'
  | 'sprint'
  | 'finale';
/** v4 新增的 16 张动态事件：9 张员工专属（对应岗位在职才会抽到），7 张经营态势分支（指标满足条件才会抽到）。 */
export type DynamicEventId =
  | 'growthBan'
  | 'designViral'
  | 'ossLicense'
  | 'ceaseDesist'
  | 'llmBillSpike'
  | 'whaleRefund'
  | 'enterpriseSqueeze'
  | 'ddosExtortion'
  | 'internBreakout'
  | 'microVcOffer'
  | 'cloneAttack'
  | 'phLaunchSurge'
  | 'cashFreelance'
  | 'podcastInvite'
  | 'acquireRival'
  | 'teamBurnout';
export type EventId = FixedEventId | DynamicEventId;
/** 决策卡的事件类别：经典核心事件、员工专属事件、经营态势分支。 */
export type EventCategory = 'core' | 'role' | 'state';
export type CrisisId = 'cashCrunch' | 'outage' | 'reviewStorm' | 'bigDeal';

/** `fixed` 是关键决策日的决策卡（v4 起事件是抽出来的，仍叫 fixed：决策日本身固定），`crisis` 是突发危机。 */
export type DecisionSource = { readonly kind: 'fixed'; readonly event: EventId } | { readonly kind: 'crisis'; readonly crisis: CrisisId };

export type ModifierKind = 'acquisition' | 'churn' | 'npsTarget';
export interface Modifier {
  readonly kind: ModifierKind;
  readonly value: number;
  /** 最后生效日，含当天。 */
  readonly until: number;
}

export interface PendingDecision {
  readonly source: DecisionSource;
  /** 按选项 A、B、C 排列，`null` 为「无人支持」。 */
  readonly speakers: readonly (StaffId | null)[];
  /** D22 的事件文案：D21 日终扩张压力大于 0 时为服务宕机，否则为差评潮。 */
  readonly variant: 'outage' | 'reviews' | null;
  /** 选了「协商裁员」后等待裁员对象。 */
  chosen: OptionId | null;
}

export type Phase = 'founding' | 'decision' | 'open' | 'ultimatum' | 'over';

export type UltimatumChoice = 'raise' | 'mediate' | 'release';

export interface HireSpec {
  readonly staffId: StaffId;
  /** 外部员工必须带所选岗位，属性和日费率按该岗位的官方员工继承；官方员工从数据表读取。 */
  readonly role?: RoleId;
}

export type Action =
  | ({ readonly type: 'hire' } & HireSpec)
  | { readonly type: 'fire'; readonly staffId: StaffId; readonly replacement?: HireSpec }
  | { readonly type: 'decide'; readonly option: OptionId }
  | { readonly type: 'decideCrisis'; readonly option: OptionId }
  | { readonly type: 'layoff'; readonly staffId: StaffId }
  | { readonly type: 'chatAnswered'; readonly staffId: StaffId }
  | { readonly type: 'agentOffline'; readonly staffId: StaffId }
  | { readonly type: 'agentOnline'; readonly staffId: StaffId }
  | { readonly type: 'ultimatum'; readonly staffId: StaffId; readonly choice: UltimatumChoice }
  | { readonly type: 'endDay' };

export type LogEntry = Action & { readonly seq: number; readonly day: number };

/** 前端数据契约 1：每天日终一条。 */
export interface DailySnapshot {
  readonly day: number;
  readonly stage: number;
  readonly cash: number;
  readonly mrr: number;
  readonly nps: number;
  readonly morale: number;
  readonly headcount: number;
  readonly onlineHeadcount: number;
  readonly paidUsers: number;
  /** 当天第 6 步实际入账的日收入和日支出。 */
  readonly dailyIncome: number;
  readonly dailyBurn: number;
  /** 当天日终现金减前一天日终现金（D1 以 $4,000 为前一天）；逐天从左到右累加恰好等于当天现金减 $4,000。 */
  readonly netCashFlow: number;
  /** 未取整的跑道天数；日收入不低于日支出时为空。 */
  readonly runwayDays: number | null;
  readonly profitable: boolean;
}

export type EndingCode = 'S' | 'A' | 'B' | 'C' | 'F1' | 'F2' | 'F3' | 'survived';
export interface Ending {
  readonly code: EndingCode;
  readonly day: number;
}

export interface CrisisTracker {
  scheduled: CrisisId | null;
  count: number;
  lastDay: number | null;
  seen: CrisisId[];
}

export interface GameState {
  readonly rules: Rules;
  readonly seed: number;
  rng: number;
  day: number;
  phase: Phase;
  cash: number;
  mrr: number;
  nps: number;
  paidUsers: number;
  waitlist: number;
  price: PriceTier | null;
  newUserPrice: number | null;
  prepaidShare: number;
  overheadMultiplier: number;
  seatCap: number;
  /** 按入职顺序排列，入职顺序参与倡议者同分规则。 */
  staff: Employee[];
  departed: StaffId[];
  modifiers: Modifier[];
  decision: PendingDecision | null;
  ultimatumQueue: StaffId[];
  mediated: StaffId[];
  crisis: CrisisTracker;
  /** 每阶段已用的私聊次数，下标为阶段减 1。 */
  chatsUsed: number[];
  /** 最近一次日终的扩张压力，用于 D22 文案。 */
  lastStrain: number;
  /** 当天第 6 步的现金流和第 7 步的服务容量，摊牌处理完后结束这一天时使用。 */
  dayEnd: { income: number; burn: number; capacity: number } | null;
  history: DailySnapshot[];
  log: LogEntry[];
  ending: Ending | null;
  /** 只有 v4 有：本局已经抽到过的动态决策日事件，同一局不重复（v1~v3 的状态里没有这个字段，旧存档的 JSON 不变）。 */
  drawnEvents?: EventId[];
}

export type EngineErrorCode =
  | 'invalidSeed'
  | 'invalidAction'
  | 'wrongPhase'
  | 'notInRules'
  | 'unknownStaff'
  | 'invalidProfile'
  | 'alreadyEmployed'
  | 'departed'
  | 'notEmployed'
  | 'noFreeSeat'
  | 'insufficientCash'
  | 'lastEmployee'
  | 'optionDisabled'
  | 'staffOffline'
  | 'notExternal'
  | 'chatQuotaExceeded'
  | 'mediationUsed'
  | 'ultimatumOrder'
  | 'logOrder';

export class EngineError extends Error {
  readonly code: EngineErrorCode;
  constructor(code: EngineErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}
