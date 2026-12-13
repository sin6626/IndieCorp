/**
 * 网页与编排服务之间的接口类型（contracts/README.md）和对应的类型守卫。
 *
 * 守卫只检查键和类型；长度等业务规则由服务端校验。`contracts/fixtures/*.json` 的全部样例都必须通过这里的守卫。
 */

import type { OptionId } from '@indiecorp/engine';
import { LANGS } from '../../i18n/runtime.ts';
import type { Lang } from '../../i18n/runtime.ts';

export type RequestKind = 'interview' | 'stance' | 'asset' | 'chat';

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
}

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

/** 各类请求的专有字段，条目里存这一份，重试时按当前语言原样重发。 */
export type RequestPayload =
  | { kind: 'interview'; agentId: string; question: string }
  | { kind: 'stance'; agentId: string; decision: DecisionBody; option: OptionId }
  | { kind: 'asset'; agentId: string; assetType: AssetType; decision?: DecisionBody; choice?: OptionId; newUserPrice?: number }
  | ({ kind: 'chat'; agentId: string; question: string } & ChatContext);

export type OutgoingRequest = RequestPayload & { lang: Lang; idea: Idea };
export type RequestBody = OutgoingRequest & { sessionId: string; token: string };

export interface SessionResponse {
  sessionId: string;
  seed: number;
  token: string;
  expiresAt: string;
  limits: { requestsPerSession: number; ipRequestsPerHour: number; ipSessionsPerHour: number };
}

/** GET /api/market 的一条：v1 只有 10 个官方 uAgent，复盘官不可雇佣。 */
export interface MarketAgent {
  id: string;
  address: string;
  official: boolean;
  hireable: boolean;
}
export interface MarketResponse {
  agents: MarketAgent[];
}

/** PRD 17.1 的 Agentverse 资料页链接格式。 */
export function profileUrl(address: string): string {
  return `https://agentverse.ai/agents/details/${encodeURIComponent(address)}/profile`;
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
} as const;
export type ErrorCode = keyof typeof ERROR_STATUS;
export interface ErrorResponse {
  error: ErrorCode;
}

/** `content.status.<键>` 都有 4 语种文案。 */
export type StatusKey = (typeof ERROR_STATUS)[ErrorCode] | 'agent.undelivered' | 'agent.quotaExhausted' | 'agent.interrupted' | 'service.unavailable';

export interface AgentText {
  requestId: string;
  kind: string;
  agentId: string;
  text: string;
  meta: AiMeta;
  asset: Asset | null;
  structureIncomplete: boolean;
}

/** 事件流里的事件；`system.status` 不带 id。 */
export type ServerEvent =
  | { event: 'system.status'; id: number | null; data: { status: 'ok' | 'degraded'; officialAgents: 'on' | 'off' } }
  | { event: 'request.accepted'; id: number | null; data: { requestId: string; kind: string; agentId: string; requestedAt: string } }
  | { event: 'request.acked'; id: number | null; data: { requestId: string; ackAt: string } }
  | { event: 'agent.text'; id: number | null; data: AgentText }
  | { event: 'request.failed'; id: number | null; data: { requestId: string; reason: string; statusKey: string } };
export type EventName = ServerEvent['event'];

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
export const isIdea = shape({ name: str, oneLiner: str, targetUsers: str }) as (value: unknown) => value is Idea;
const isMeta = shape({ messageId: str, address: str, inferenceSource: str, latencyMs: num, ackAt: nullable(str), requestedAt: str, lang: oneOf(...LANGS) });
const isDecision = shape({ day: num, title: str, options: list(shape({ id: optionId, title: str }), 3) });
const common = { sessionId: str, token: str, agentId: str, lang: oneOf(...LANGS), idea: isIdea };

const REQUESTS: Record<RequestKind, Check> = {
  interview: shape({ ...common, kind: oneOf('interview'), question: str }, true),
  stance: shape({ ...common, kind: oneOf('stance'), decision: isDecision, option: optionId }, true),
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
};

const EVENTS: Record<EventName, Check> = {
  'system.status': shape({ status: oneOf('ok', 'degraded'), officialAgents: oneOf('on', 'off') }),
  'request.accepted': shape({ requestId: str, kind: str, agentId: str, requestedAt: str }),
  'request.acked': shape({ requestId: str, ackAt: str }),
  'agent.text': shape({ requestId: str, kind: str, agentId: str, text: str, meta: isMeta, asset: nullable(isRecord), structureIncomplete: oneOf(true, false) }),
  'request.failed': shape({ requestId: str, reason: str, statusKey: str }),
};
export const EVENT_NAMES = Object.keys(EVENTS) as EventName[];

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

export const isMarketResponse = shape({
  agents: list(shape({ id: str, address: str, official: oneOf(true, false), hireable: oneOf(true, false) })),
}) as (value: unknown) => value is MarketResponse;

export function isErrorResponse(value: unknown): value is ErrorResponse {
  return isRecord(value) && typeof value.error === 'string' && Object.hasOwn(ERROR_STATUS, value.error);
}

/** 事件名不认识或数据不合契约时返回 null，调用方丢弃这条事件。 */
export function parseServerEvent(event: string, data: unknown, id: number | null): ServerEvent | null {
  if (!Object.hasOwn(EVENTS, event) || !EVENTS[event as EventName](data)) return null;
  return { event, id, data } as ServerEvent;
}
