/**
 * 全球盈利排行榜的客户端（PRD 14.1、14.4，contracts/README.md「全球盈利排行榜」）。
 *
 * 榜单在 Cloudflare Pages Functions 上，和网页同源，路径是相对的 `/api/leaderboard`，不走 `VITE_API_BASE`（那是编排服务）。
 * 开发期 Vite 把 `/api/leaderboard` 代理到 `wrangler pages dev`（8788）。失败一律抛 `LeaderboardError`，只带状态键。
 * 开发日志复用 `logCall`：会话令牌会被抹掉。
 */

import type { EndingCode, GameState, Rules } from '@indiecorp/engine';
import type { ApiCall } from '../api/client.ts';
import { isRecord } from '../api/types.ts';

/** 榜单上的一条：只有公开内容。署名为 null 时界面显示 `content.leaderboard.anonymous`。 */
export interface LeaderboardEntry {
  id: string;
  rank: number;
  signature: string | null;
  product: string;
  ending: EndingCode;
  survivedDays: number;
  mrr: number;
  cash: number;
  submittedAt: string;
}

export interface LeaderboardSubmission {
  sessionId: string;
  token: string;
  seed: number;
  rules: Rules;
  log: GameState['log'];
  result: { ending: EndingCode; survivedDays: number; mrr: number; cash: number };
  product: string;
  signature: string | null;
}

export interface SubmitResult {
  id: string;
  rank: number | null;
  /** 同一局已经提交过：返回的是原来那条 */
  duplicate: boolean;
}

/** 榜单错误码到 `content.status.*` 的状态键。 */
export const LEADERBOARD_STATUS = {
  bad_request: 'error.badRequest',
  payload_too_large: 'error.badRequest',
  session_token: 'error.sessionInvalid',
  session_expired: 'error.sessionExpired',
  score_mismatch: 'error.scoreMismatch',
  session_submitted: 'error.alreadySubmitted',
  ip_submit_rate: 'error.tooManySubmissions',
  not_found: 'error.entryNotFound',
  leaderboard_unconfigured: 'service.unavailable',
} as const;
export type LeaderboardStatus = (typeof LEADERBOARD_STATUS)[keyof typeof LEADERBOARD_STATUS] | 'service.unavailable';

export class LeaderboardError extends Error {
  readonly statusKey: LeaderboardStatus;

  constructor(statusKey: LeaderboardStatus) {
    super(statusKey);
    this.statusKey = statusKey;
  }
}

/** 榜单只收当前正式规则（与 game/controller 的 CURRENT_RULES 相同）；旧规则的存档打完也不能上榜。 */
export const LEADERBOARD_RULES: Rules = 'v3';
/** PRD 14.3 的 7 种结局，每种有 1 张分享图 */
const ENDINGS: readonly unknown[] = ['S', 'A', 'B', 'C', 'F1', 'F2', 'F3'];
const num = (value: unknown) => typeof value === 'number' && Number.isFinite(value);

export function isLeaderboardEntry(value: unknown): value is LeaderboardEntry {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    num(value.rank) &&
    (value.signature === null || typeof value.signature === 'string') &&
    typeof value.product === 'string' &&
    ENDINGS.includes(value.ending) &&
    num(value.survivedDays) &&
    num(value.mrr) &&
    num(value.cash) &&
    typeof value.submittedAt === 'string'
  );
}

/**
 * 结局页的提交体：终局指标直接取引擎状态，服务端按种子和操作日志重放后逐项比对。
 * `credentials` 是本局会话的 id 和令牌；`product` 为空时由调用方传当前语言的默认产品名。
 */
export function leaderboardSubmission(state: GameState, credentials: { sessionId: string; token: string }, product: string, signature: string): LeaderboardSubmission {
  if (!state.ending) throw new Error('对局还没结束，不能提交榜单');
  if (state.rules !== LEADERBOARD_RULES) throw new Error(`${state.rules} 规则的对局不能提交榜单`);
  return {
    sessionId: credentials.sessionId,
    token: credentials.token,
    seed: state.seed,
    rules: state.rules,
    log: state.log,
    result: { ending: state.ending.code, survivedDays: state.ending.day, mrr: state.mrr, cash: state.cash },
    product: product.trim(),
    signature: signature.trim() || null,
  };
}

export interface LeaderboardDeps {
  /** 测试里给绝对地址；浏览器里为空，用同源相对路径 */
  base?: string;
  fetch: typeof fetch;
  log?: (call: ApiCall) => void;
}

export class Leaderboard {
  private readonly deps: LeaderboardDeps;

  constructor(deps: LeaderboardDeps) {
    this.deps = deps;
  }

  async submit(body: LeaderboardSubmission): Promise<SubmitResult> {
    const data = await this.call('POST', '/api/leaderboard', body);
    if (!isRecord(data) || typeof data.id !== 'string' || typeof data.duplicate !== 'boolean') throw new LeaderboardError('service.unavailable');
    return { id: data.id, rank: num(data.rank) ? (data.rank as number) : null, duplicate: data.duplicate };
  }

  /** 前 100 名，已按 PRD 14.1 排好序。 */
  async top(): Promise<LeaderboardEntry[]> {
    const data = await this.call('GET', '/api/leaderboard');
    if (!isRecord(data) || !Array.isArray(data.entries) || !data.entries.every(isLeaderboardEntry)) throw new LeaderboardError('service.unavailable');
    return data.entries;
  }

  /** 分享页 /r/:id 的那一条。 */
  async entry(id: string): Promise<LeaderboardEntry> {
    const data = await this.call('GET', `/api/leaderboard/${encodeURIComponent(id)}`);
    if (!isRecord(data) || !isLeaderboardEntry(data.entry)) throw new LeaderboardError('service.unavailable');
    return data.entry;
  }

  private async call(method: 'GET' | 'POST', path: string, body?: LeaderboardSubmission): Promise<unknown> {
    const url = (this.deps.base ?? '') + path;
    const headers: Record<string, string> = body ? { 'content-type': 'application/json' } : {};
    let response: Response;
    try {
      response = await this.deps.fetch(url, { method, headers, body: body && JSON.stringify(body) });
    } catch {
      throw new LeaderboardError('service.unavailable');
    }
    const data: unknown = await response.json().catch(() => null);
    this.deps.log?.({ method, url, params: body ?? null, headers, status: response.status, response: data });
    if (response.ok) return data;
    const code = isRecord(data) && typeof data.error === 'string' && Object.hasOwn(LEADERBOARD_STATUS, data.error) ? (data.error as keyof typeof LEADERBOARD_STATUS) : null;
    throw new LeaderboardError(code ? LEADERBOARD_STATUS[code] : 'service.unavailable');
  }
}
