/**
 * 榜单提交的校验与服务端重放（PRD 14.1、14.4）。
 *
 * - 结构：字段齐全、类型正确、不允许多余字段；操作日志每条只能有该类操作的字段。
 * - 公开内容：署名 1~24 个字符（可空）、产品名称 1~40 个字符，去掉首尾空白、合并连续空白，拒收控制字符和尖括号。
 * - 规则：榜单收当前正式规则 v4（与网页 core 的 CURRENT_RULES 一致，动态事件）和上线时的 v3（两者经济规则相同，只是事件抽法不同）。
 *   v1、v2 关掉了危机、化学反应和人事摊牌，而且 v1 会结出没有分享图的「存活未达标」，混进同一张榜不公平，按成绩校验失败拒收。
 *   结局只收 PRD 14.3 的 7 种。
 * - 重放：按种子、规则和操作日志跑 `@indiecorp/engine` 的 `replay()`。引擎拒绝的日志（含两条不变量：私聊每阶段不超过 3 次、
 *   失联只出现在外部员工身上）、没打完的对局、与提交的终局指标不一致，都是「成绩校验失败」。
 *
 * 已知限制（TASKS N30）：重放只能验证数值自洽，验证不了「私聊已答复」「外部员工失联」是否真实发生。
 */

import { replay } from '@indiecorp/engine';
import type { EndingCode, LogEntry, Rules } from '@indiecorp/engine';

/** 榜单的 7 种结局（PRD 14.3，每种 1 张分享图）；v3 规则下不会出现「存活未达标」 */
export type LeaderboardEnding = Exclude<EndingCode, 'survived'>;

export interface GameResult {
  ending: LeaderboardEnding;
  /** 结局那天，D30 定级为 30 */
  survivedDays: number;
  mrr: number;
  cash: number;
}

export interface Submission {
  sessionId: string;
  token: string;
  seed: number;
  rules: Rules;
  log: LogEntry[];
  result: GameResult;
  product: string;
  signature: string | null;
}

export const MAX_BODY_BYTES = 64 * 1024;
const MAX_LOG_ENTRIES = 2000;
/** 榜单收的规则版本 */
export const LEADERBOARD_RULES: readonly Rules[] = ['v3', 'v4'];
const RULES: readonly unknown[] = ['v1', 'v2', 'v3', 'v4'];
const ENDINGS: readonly unknown[] = ['S', 'A', 'B', 'C', 'F1', 'F2', 'F3'];
const ROLES: readonly unknown[] = ['architect', 'designer', 'growth', 'success', 'legal', 'intern', 'sales', 'data', 'sre'];

type Check = (value: unknown) => boolean;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (max: number): Check => (value) => typeof value === 'string' && value.length >= 1 && value.length <= max;
const int = (min: number, max: number): Check => (value) => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
const oneOf = (values: readonly unknown[]): Check => (value) => values.includes(value);
const optional = (check: Check): Check => (value) => value === undefined || check(value);
/** 字段都要合格，且不允许多余字段。 */
const exact = (fields: Record<string, Check>): Check => (value) =>
  isRecord(value) && Object.keys(value).every((key) => Object.hasOwn(fields, key)) && Object.entries(fields).every(([key, check]) => check(value[key]));

const staffId = text(80);
const hire = { staffId, role: optional(oneOf(ROLES)) };
const staffOnly = { staffId };
const ACTIONS: Record<LogEntry['type'], Record<string, Check>> = {
  hire,
  fire: { staffId, replacement: optional(exact(hire)) },
  decide: { option: oneOf(['A', 'B', 'C']) },
  decideCrisis: { option: oneOf(['A', 'B', 'C']) },
  layoff: staffOnly,
  chatAnswered: staffOnly,
  agentOffline: staffOnly,
  agentOnline: staffOnly,
  ultimatum: { staffId, choice: oneOf(['raise', 'mediate', 'release']) },
  endDay: {},
};
const isLogEntry: Check = (value) => {
  if (!isRecord(value) || typeof value.type !== 'string' || !Object.hasOwn(ACTIONS, value.type)) return false;
  return exact({ ...ACTIONS[value.type as LogEntry['type']], type: oneOf([value.type]), seq: int(0, MAX_LOG_ENTRIES), day: int(1, 30) })(value);
};
const finite: Check = (value) => typeof value === 'number' && Number.isFinite(value);

const isBody = exact({
  sessionId: text(64),
  token: text(200),
  seed: int(0, 2 ** 32 - 1),
  rules: oneOf(RULES),
  log: (value) => Array.isArray(value) && value.length <= MAX_LOG_ENTRIES && value.every(isLogEntry),
  result: exact({ ending: oneOf(ENDINGS), survivedDays: int(1, 30), mrr: finite, cash: finite }),
  product: (value) => typeof value === 'string',
  signature: optional((value) => value === null || typeof value === 'string'),
});

/**
 * 公开展示的文字：合并空白、去掉首尾空白，按字符（码点）数限长。拒收尖括号、控制字符和格式字符（零宽、双向覆盖等），
 * 零宽连接符除外（组合 emoji 要用）。
 */
function publicText(value: string, max: number): string | null {
  if (/[<>]|(?![\t\n\r])\p{Cc}|(?!\u200d)\p{Cf}/u.test(value)) return null;
  const cleaned = value.replace(/\s+/g, ' ').trim();
  const length = Array.from(cleaned).length;
  return length >= 1 && length <= max ? cleaned : null;
}

/** 结构不合格返回 null（400 bad_request）。 */
export function parseSubmission(raw: unknown): Submission | null {
  if (!isBody(raw)) return null;
  const body = raw as Omit<Submission, 'signature'> & { signature?: string | null };
  const product = publicText(body.product, 40);
  // 署名留空（缺省、null 或全是空白）存为 null；写了就要合格。
  const anonymous = typeof body.signature !== 'string' || body.signature.trim() === '';
  const signature = anonymous ? null : publicText(body.signature as string, 24);
  if (product === null || (!anonymous && signature === null)) return null;
  return { sessionId: body.sessionId, token: body.token, seed: body.seed, rules: body.rules, log: body.log, result: body.result, product, signature };
}

/** 按种子和操作日志重放，得到权威的终局指标；日志不合法、对局没打完、与提交不一致时返回 null（422 score_mismatch）。 */
export function verifyGame(submission: Submission): GameResult | null {
  if (!LEADERBOARD_RULES.includes(submission.rules)) return null;
  let state;
  try {
    state = replay(submission.seed, submission.log, submission.rules);
  } catch {
    return null;
  }
  if (state.phase !== 'over' || !state.ending || state.ending.code === 'survived') return null;
  const result: GameResult = { ending: state.ending.code, survivedDays: state.ending.day, mrr: state.mrr, cash: state.cash };
  const claimed = submission.result;
  const same = result.ending === claimed.ending && result.survivedDays === claimed.survivedDays && result.mrr === claimed.mrr && result.cash === claimed.cash;
  return same ? result : null;
}

/** 键按字母排序的 JSON：同一份日志不管字段顺序如何，序列化结果都一样。 */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (isRecord(value)) return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}

/** 去重键：SHA-256(种子 + 规则 + 规范化操作日志)，十六进制。 */
export async function gameHash(seed: number, rules: Rules, log: readonly LogEntry[]): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${seed}\n${rules}\n${canonical(log)}`)));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
