/**
 * 网页与编排服务之间的接口类型（contracts/README.md）和对应的类型守卫。
 *
 * 守卫只检查键和类型；长度等业务规则由服务端校验。`contracts/fixtures/*.json` 的全部样例都必须通过这里的守卫。
 */

import type { EndingCode, OptionId, RoleId } from '@indiecorp/engine';
import { LANGS } from '../../i18n/runtime.ts';
import type { Lang } from '../../i18n/runtime.ts';

export type RequestKind = 'interview' | 'stance' | 'asset' | 'chat' | 'roast' | 'resignation' | 'offline_retry';

/** PRD 10.1 的资产结构，按服务端 assets.py 规整后的字段。`chat_note` 由网页从私聊答复收录。 */
export interface AssetContent {
  positioning: { positioning: string; targetUsers: string; differentiator: string };
  launch_post: { platform: string; body: string; hashtags: string[] };
  pricing: { tiers: { name: string; monthlyPrice: number; perks: string[] }[]; recommendedTier: string; rationale: string };
  objection_reply: { items: { objection: string; reply: string }[] };
  landing_hero: { headline: string; subheadline: string; sellingPoints: string[]; cta: string };
  competitor_counter: { competitor: string; differentiators: string[]; slogan: string };
  chat_note: { question: string; answer: string };
}
export type VaultType = keyof AssetContent;
/** 由 uAgent 生成的资产类型。 */
export type AssetType = Exclude<VaultType, 'chat_note'>;
export type Asset = AssetContent[VaultType];
export const ASSET_TYPES: readonly AssetType[] = ['positioning', 'launch_post', 'pricing', 'objection_reply', 'landing_hero', 'competitor_counter'];

export interface Idea {
  name: string;
  oneLiner: string;
  targetUsers: string;
  /** v3 起可选：POST /api/inspect-url 返回的官网摘要（≤450 字），员工据此点评玩家真实官网；随请求发给编排服务 */
  siteBrief?: string;
  /** v3 起可选：玩家贴的官网地址（≤256 字），只留在网页和存档里，不发给编排服务 */
  siteUrl?: string;
}

export const SITE_BRIEF_MAX = 450;
export const SITE_URL_MAX = 256;

/** 发给编排服务的点子：服务端不认 siteUrl，siteBrief 为空时不带（与旧请求一字不差）。 */
export function wireIdea({ name, oneLiner, targetUsers, siteBrief }: Idea): Idea {
  const brief = siteBrief?.trim().slice(0, SITE_BRIEF_MAX);
  return { name, oneLiner, targetUsers, ...(brief ? { siteBrief: brief } : {}) };
}

/** POST /api/inspect-url 的成功响应（contracts/README.md「官网体检」）。文字都是不可信的网页原文，只能当文本显示。 */
export interface SiteInspectResult {
  url: string;
  domain: string;
  statusCode: number;
  ttfbMs: number;
  title: string;
  h1: string;
  metaDescription: string;
  ctaTexts: string[];
  pricingHints: string[];
  hasOgImage: boolean;
  suggestedName: string;
  suggestedOneLiner: string;
  suggestedTargetUsers: string;
  siteBrief: string;
  /** 编排服务开着本地模拟推理：没有联网，是按域名生成的假数据 */
  simulated: boolean;
}

/** 官网体检失败的原因：前 4 个是编排服务的错误码，`offline` 是连不上编排服务或超时。文案在 `content.status.inspect.<码>`。 */
export type SiteInspectError = 'invalid_url' | 'fetch_failed' | 'not_html' | 'ip_inspect_rate' | 'offline';
export const SITE_INSPECT_ERRORS: readonly SiteInspectError[] = ['invalid_url', 'fetch_failed', 'not_html', 'ip_inspect_rate', 'offline'];
/** 官网体检失败原因到 `content.status.<键>` 的文案键。 */
export const SITE_INSPECT_STATUS = {
  invalid_url: 'inspect.invalidUrl',
  fetch_failed: 'inspect.fetchFailed',
  not_html: 'inspect.notHtml',
  ip_inspect_rate: 'inspect.tooManyInspects',
  offline: 'inspect.offline',
} as const satisfies Record<SiteInspectError, string>;
export type SiteInspectStatusKey = (typeof SITE_INSPECT_STATUS)[SiteInspectError];

/** 前端数据契约 2：每条 uAgent 文本的元数据。 */
export interface AiMeta {
  messageId: string;
  address: string;
  inferenceSource: string;
  latencyMs: number;
  ackAt: string | null;
  requestedAt: string;
  lang: Lang;
}

export interface DecisionBody {
  day: number;
  title: string;
  options: { id: OptionId; title: string }[];
}

export interface ChatContext {
  state: { day: number; cash: number; mrr: number; nps: number; morale: number };
  recentDecisions: { day: number; title: string; choice: string }[];
  history: { question: string; answer: string }[];
}

/** PRD 7.5 复盘官的摘要：没有任何自由文本字段，立场原文和外部员工的回复放不进来。 */
export interface RoastSummary {
  ending: EndingCode;
  endingDay: number;
  days: { day: number; cash: number; mrr: number; nps: number; morale: number }[];
  decisions: { day: number; title: string; choice: string }[];
  team: { day: number; change: 'hired' | 'fired' | 'left'; staff: string }[];
}

/** PRD 6.8 离职信的原因素材：只有结构化字段，立场原文和外部员工的回复放不进来。 */
export interface ResignationReasons {
  mood: number;
  /** 盈利时为 null */
  runwayDays: number | null;
  /** 冲突对象：官方员工姓名或外部员工缩写地址 */
  conflictWith: string[];
  /** 连续被否决的次数 */
  rejectedInARow: number;
}

/** 各类请求的专有字段，条目里存这一份，重试时按当前语言原样重发。 */
export type RequestPayload =
  | { kind: 'interview'; agentId: string; question: string }
  | { kind: 'stance'; agentId: string; decision: DecisionBody; option: OptionId; against?: StanceRival[] }
  | { kind: 'asset'; agentId: string; assetType: AssetType; decision?: DecisionBody; choice?: OptionId; newUserPrice?: number }
  | ({ kind: 'chat'; agentId: string; question: string } & ChatContext)
  | { kind: 'roast'; agentId: 'roast'; summary: RoastSummary }
  | { kind: 'resignation'; agentId: string; state: ChatContext['state']; reasons: ResignationReasons }
  | { kind: 'offline_retry'; agentId: string };

/** v6：同一张决策卡上另一位倡议者主张的选项，与工位标签「Against Y」同源。`name` 的写法同 `TeamMember`。 */
export interface StanceRival {
  option: OptionId;
  name: string;
}

/** v4：发请求那一刻的在职员工。官方员工写姓名，外部员工写缩写地址（作者填的名字不进官方 uAgent 的提示词）。 */
export interface TeamMember {
  name: string;
  role: RoleId;
}

/** `team` 是可选字段：不带时编排服务按「名单未知、不提任何同事」处理（v3 网页）。 */
export type OutgoingRequest = RequestPayload & { lang: Lang; idea: Idea; team?: TeamMember[] };
export type RequestBody = OutgoingRequest & { sessionId: string; token: string };

export interface SessionResponse {
  sessionId: string;
  seed: number;
  token: string;
  expiresAt: string;
  limits: { requestsPerSession: number; ipRequestsPerHour: number; ipSessionsPerHour: number };
}

/** GET /api/market 的一条：先是 10 个官方 uAgent（复盘官不可雇佣），v2 起后面接已上架的外部 Agent。 */
export interface OfficialMarketAgent {
  id: string;
  address: string;
  official: true;
  hireable: boolean;
  /** 累计雇佣次数（PRD 14.2）：作为在职员工在多少个对局会话里成功回复过；明星 Agent 雇佣榜按它排序 */
  hireCount: number;
}
/** 外部 Agent：id 就是地址；作者填的文字一律按纯文本显示，作者链接只显示域名（PRD 11.1）。 */
export interface ExternalMarketAgent {
  id: string;
  address: string;
  official: false;
  hireable: boolean;
  /** available 可雇佣、offline 离线、unknown 在线状态未知（不发回执的 Agent） */
  status: 'available' | 'offline' | 'unknown';
  lastReplyAt: string | null;
  name: string;
  role: RoleId;
  persona: string;
  author: string | null;
  authorLink: string | null;
  verifiedAt: string;
  ackCapable: boolean;
  hireCount: number;
}
export type MarketAgent = OfficialMarketAgent | ExternalMarketAgent;
export interface MarketResponse {
  agents: MarketAgent[];
}

/** PRD 17.1 的 Agentverse 资料页链接格式。 */
export function profileUrl(address: string): string {
  return `https://agentverse.ai/agents/details/${encodeURIComponent(address)}/profile`;
}

/** ASI:One 上认领的 handle：去掉首尾空白和 1 个前导 `@`，只认 2~64 个英文字母、数字、`_`、`.`、`-`；为空或不合法时为 null。 */
export function parseAsi1Handle(raw?: string | null): string | null {
  const handle = raw?.trim().replace(/^@/, '') ?? '';
  return /^[A-Za-z0-9_.-]{2,64}$/.test(handle) ? handle : null;
}

/** 去 ASI:One 直接和这名 Agent 聊天的链接；handle 不合法时为 null，界面不显示入口。 */
export function asi1ProfileUrl(handle?: string | null): string | null {
  const parsed = parseAsi1Handle(handle);
  return parsed === null ? null : `https://asi1.ai/ai/${parsed}`;
}

/** HTTP 错误码到状态键（R18：核心层只给状态键，文案在 content.status 下）。 */
export const ERROR_STATUS = {
  bad_request: 'error.badRequest',
  unknown_agent: 'error.unknownAgent',
  session_token: 'error.sessionInvalid',
  session_expired: 'error.sessionExpired',
  ip_session_rate: 'error.tooManyGames',
  session_quota: 'error.sessionQuota',
  ip_request_rate: 'error.tooManyRequests',
  ip_listing_rate: 'error.tooManyListings',
  listing_not_found: 'error.listingNotFound',
} as const;
export type ErrorCode = keyof typeof ERROR_STATUS;
export interface ErrorResponse {
  error: ErrorCode;
}

/** `content.status.<键>` 都有 4 语种文案。 */
export type StatusKey =
  | (typeof ERROR_STATUS)[ErrorCode]
  | 'agent.undelivered'
  | 'agent.quotaExhausted'
  | 'agent.interrupted'
  | 'agent.unresponsive'
  | 'service.unavailable';

export interface AgentText {
  requestId: string;
  kind: string;
  agentId: string;
  text: string;
  meta: AiMeta;
  asset: Asset | null;
  structureIncomplete: boolean;
  /** v2：外部开发者的 Agent 写的，已截断到 1,200 字符 */
  external?: boolean;
}

/** 事件流里的事件；`system.status` 不带 id。 */
export type ServerEvent =
  | { event: 'system.status'; id: number | null; data: { status: 'ok' | 'degraded'; officialAgents: 'on' | 'off' } }
  | { event: 'request.accepted'; id: number | null; data: { requestId: string; kind: string; agentId: string; requestedAt: string } }
  | { event: 'request.acked'; id: number | null; data: { requestId: string; ackAt: string } }
  | { event: 'agent.text'; id: number | null; data: AgentText }
  | { event: 'request.failed'; id: number | null; data: { requestId: string; reason: string; statusKey: string } }
  | { event: 'agent.recovered'; id: number | null; data: { requestId: string; agentId: string; recoveredAt: string } };
export type EventName = ServerEvent['event'];

/** 挂牌表单（PRD 11.1）。 */
export interface ListingForm {
  address: string;
  name: string;
  role: RoleId;
  persona: string;
  author?: string | null;
  authorLink?: string | null;
}
export type HandshakeReason = 'format' | 'duplicate' | 'unresolvable_or_unsafe' | 'timeout' | 'empty_reply' | 'protocol_incompatible';
/** 前端数据契约 4。 */
export interface HandshakeStep {
  step: 1 | 2 | 3 | 4 | 5;
  startedAt: string;
  finishedAt: string | null;
  timeLimitMs: number | null;
  result: 'running' | 'pass' | 'fail';
  reason: HandshakeReason | null;
  ackReceived: boolean | null;
}
export interface HandshakeDone {
  listed: boolean;
  verifiedAt: string | null;
  ackCapable: boolean | null;
}
export type HandshakeEvent = { event: 'handshake.step'; id: number | null; data: HandshakeStep } | { event: 'handshake.done'; id: number | null; data: HandshakeDone };
export const HANDSHAKE_REASONS: readonly HandshakeReason[] = ['format', 'duplicate', 'unresolvable_or_unsafe', 'timeout', 'empty_reply', 'protocol_incompatible'];
export const ROLES: readonly RoleId[] = ['architect', 'designer', 'growth', 'success', 'legal', 'intern', 'sales', 'data', 'sre'];

type Check = (value: unknown) => boolean;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const str: Check = (value) => typeof value === 'string';
const num: Check = (value) => typeof value === 'number' && Number.isFinite(value);
const oneOf =
  (...values: readonly unknown[]): Check =>
  (value) =>
    values.includes(value);
const nullable =
  (check: Check): Check =>
  (value) =>
    value === null || check(value);
const optional =
  (check: Check): Check =>
  (value) =>
    value === undefined || check(value);
const list =
  (check: Check, max = Infinity): Check =>
  (value) =>
    Array.isArray(value) && value.length <= max && value.every(check);
/** `exact` 时不允许多余字段，对齐服务端 extra='forbid'。 */
const shape =
  (fields: Record<string, Check>, exact = false): Check =>
  (value) =>
    isRecord(value) && Object.entries(fields).every(([key, check]) => check(value[key])) && (!exact || Object.keys(value).every((key) => Object.hasOwn(fields, key)));

const optionId = oneOf('A', 'B', 'C');
const maxText =
  (max: number): Check =>
  (value) =>
    typeof value === 'string' && value.length <= max;
export const isIdea = shape({ name: str, oneLiner: str, targetUsers: str, siteBrief: optional(maxText(SITE_BRIEF_MAX)), siteUrl: optional(maxText(SITE_URL_MAX)) }) as (
  value: unknown,
) => value is Idea;
const isMeta = shape({ messageId: str, address: str, inferenceSource: str, latencyMs: num, ackAt: nullable(str), requestedAt: str, lang: oneOf(...LANGS) });
const isDecision = shape({ day: num, title: str, options: list(shape({ id: optionId, title: str }), 3) });
const common = {
  sessionId: str,
  token: str,
  agentId: str,
  lang: oneOf(...LANGS),
  idea: isIdea,
  // 在职名单最多 10 人，与编排服务一致
  team: optional(list(shape({ name: str, role: oneOf(...ROLES) }, true), 10)),
};

const REQUESTS: Record<RequestKind, Check> = {
  interview: shape({ ...common, kind: oneOf('interview'), question: str }, true),
  stance: shape({ ...common, kind: oneOf('stance'), decision: isDecision, option: optionId, against: optional(list(shape({ option: optionId, name: str }, true), 2)) }, true),
  asset: shape(
    { ...common, kind: oneOf('asset'), assetType: oneOf(...ASSET_TYPES), decision: optional(isDecision), choice: optional(optionId), newUserPrice: optional(num) },
    true,
  ),
  chat: shape(
    {
      ...common,
      kind: oneOf('chat'),
      question: str,
      state: shape({ day: num, cash: num, mrr: num, nps: num, morale: num }),
      recentDecisions: list(shape({ day: num, title: str, choice: str }), 3),
      history: list(shape({ question: str, answer: str }), 3),
    },
    true,
  ),
  roast: shape(
    {
      ...common,
      kind: oneOf('roast'),
      agentId: oneOf('roast'),
      summary: shape(
        {
          ending: oneOf('S', 'A', 'B', 'C', 'F1', 'F2', 'F3', 'survived'),
          endingDay: num,
          days: list(shape({ day: num, cash: num, mrr: num, nps: num, morale: num }, true), 30),
          decisions: list(shape({ day: num, title: str, choice: str }, true), 30),
          team: list(shape({ day: num, change: oneOf('hired', 'fired', 'left'), staff: str }, true), 60),
        },
        true,
      ),
    },
    true,
  ),
  resignation: shape(
    {
      ...common,
      kind: oneOf('resignation'),
      state: shape({ day: num, cash: num, mrr: num, nps: num, morale: num }, true),
      reasons: shape({ mood: num, runwayDays: nullable(num), conflictWith: list(str, 7), rejectedInARow: num }, true),
    },
    true,
  ),
  offline_retry: shape({ ...common, kind: oneOf('offline_retry') }, true),
};

const EVENTS: Record<EventName, Check> = {
  'system.status': shape({ status: oneOf('ok', 'degraded'), officialAgents: oneOf('on', 'off') }),
  'request.accepted': shape({ requestId: str, kind: str, agentId: str, requestedAt: str }),
  'request.acked': shape({ requestId: str, ackAt: str }),
  'agent.text': shape({ requestId: str, kind: str, agentId: str, text: str, meta: isMeta, asset: nullable(isRecord), structureIncomplete: oneOf(true, false) }),
  'request.failed': shape({ requestId: str, reason: str, statusKey: str }),
  'agent.recovered': shape({ requestId: str, agentId: str, recoveredAt: str }),
};
export const EVENT_NAMES = Object.keys(EVENTS) as EventName[];

const HANDSHAKE_EVENTS: Record<HandshakeEvent['event'], Check> = {
  'handshake.step': shape({
    step: oneOf(1, 2, 3, 4, 5),
    startedAt: str,
    finishedAt: nullable(str),
    timeLimitMs: nullable(num),
    result: oneOf('running', 'pass', 'fail'),
    reason: nullable(oneOf(...HANDSHAKE_REASONS)),
    ackReceived: nullable(oneOf(true, false)),
  }),
  'handshake.done': shape({ listed: oneOf(true, false), verifiedAt: nullable(str), ackCapable: nullable(oneOf(true, false)) }),
};
export const HANDSHAKE_EVENT_NAMES = Object.keys(HANDSHAKE_EVENTS) as HandshakeEvent['event'][];

export const isListingForm = shape(
  { address: str, name: str, role: oneOf(...ROLES), persona: str, author: optional(nullable(str)), authorLink: optional(nullable(str)) },
  true,
) as (value: unknown) => value is ListingForm;

export function parseHandshakeEvent(event: string, data: unknown, id: number | null): HandshakeEvent | null {
  if (!Object.hasOwn(HANDSHAKE_EVENTS, event) || !HANDSHAKE_EVENTS[event as HandshakeEvent['event']](data)) return null;
  return { event, id, data } as HandshakeEvent;
}

export function isRequestBody(value: unknown): value is RequestBody {
  if (!isRecord(value) || typeof value.kind !== 'string' || !Object.hasOwn(REQUESTS, value.kind)) return false;
  return REQUESTS[value.kind as RequestKind](value);
}

export const isSessionResponse = shape({
  sessionId: str,
  seed: num,
  token: str,
  expiresAt: str,
  limits: shape({ requestsPerSession: num, ipRequestsPerHour: num, ipSessionsPerHour: num }),
}) as (value: unknown) => value is SessionResponse;

const count: Check = (value) => Number.isInteger(value) && (value as number) >= 0;
const isOfficialMarketAgent = shape({ id: str, address: str, official: oneOf(true), hireable: oneOf(true, false), hireCount: count });
const isExternalMarketAgent = shape({
  id: str,
  address: str,
  official: oneOf(false),
  hireable: oneOf(true, false),
  status: oneOf('available', 'offline', 'unknown'),
  lastReplyAt: nullable(str),
  name: str,
  role: oneOf(...ROLES),
  persona: str,
  author: nullable(str),
  authorLink: nullable(str),
  verifiedAt: str,
  ackCapable: oneOf(true, false),
  hireCount: count,
});
export const isMarketResponse = shape({
  agents: list((agent) => isOfficialMarketAgent(agent) || isExternalMarketAgent(agent)),
}) as (value: unknown) => value is MarketResponse;

const strings = (max: number) => list(str, max);
export const isSiteInspectResult = shape({
  url: str,
  domain: str,
  statusCode: num,
  ttfbMs: num,
  title: str,
  h1: str,
  metaDescription: str,
  ctaTexts: strings(6),
  pricingHints: strings(5),
  hasOgImage: oneOf(true, false),
  suggestedName: str,
  suggestedOneLiner: str,
  suggestedTargetUsers: str,
  siteBrief: maxText(SITE_BRIEF_MAX),
  simulated: oneOf(true, false),
}) as (value: unknown) => value is SiteInspectResult;

export function isErrorResponse(value: unknown): value is ErrorResponse {
  return isRecord(value) && typeof value.error === 'string' && Object.hasOwn(ERROR_STATUS, value.error);
}

/** 事件名不认识或数据不合契约时返回 null，调用方丢弃这条事件。 */
export function parseServerEvent(event: string, data: unknown, id: number | null): ServerEvent | null {
  if (!Object.hasOwn(EVENTS, event) || !EVENTS[event as EventName](data)) return null;
  return { event, id, data } as ServerEvent;
}
