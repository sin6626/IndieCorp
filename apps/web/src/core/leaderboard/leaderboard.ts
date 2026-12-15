/**
 * 全球盈利排行榜的客户端（PRD 14.1、14.4，contracts/README.md「全球盈利排行榜」）。
 *
 * 榜单在 Cloudflare Pages Functions 上，和网页同源，路径是相对的 `/api/leaderboard`，不走 `VITE_API_BASE`（那是编排服务）。
 * 开发期 Vite 把 `/api/leaderboard` 代理到 `wrangler pages dev`（8788）。失败一律抛 `LeaderboardError`，只带状态键。
 * 开发日志复用 `logCall`：会话令牌会被抹掉。
 */

import type { EndingCode, GameState, Rules } from '@indiecorp/engine';
import { translate } from '../../i18n/runtime.ts';
import type { Lang } from '../../i18n/runtime.ts';
import type { ApiCall } from '../api/client.ts';
import { isRecord } from '../api/types.ts';
import type { Idea } from '../api/types.ts';
import type { MarketListing } from '../game/market.ts';
import type { KeyValueStorage } from '../game/save.ts';
import type { GameSession } from '../game/session.ts';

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

/** 不可提交时 submitGame 抛出的状态键 */
const BLOCK_STATUS: Record<SubmitBlock, LeaderboardStatus> = {
  notOver: 'error.badRequest',
  oldRules: 'error.scoreMismatch',
  localSeed: 'error.sessionInvalid',
  sessionExpired: 'error.sessionExpired',
};

export class LeaderboardError extends Error {
  readonly statusKey: LeaderboardStatus;

  constructor(statusKey: LeaderboardStatus) {
    super(statusKey);
    this.statusKey = statusKey;
  }
}

/** 榜单收的规则：当前正式规则 v4（game/controller 的 CURRENT_RULES）和上线时的 v3（还没打完的 v3 存档）；v1、v2 不能上榜。 */
export const LEADERBOARD_RULES: readonly Rules[] = ['v3', 'v4'];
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
  if (!LEADERBOARD_RULES.includes(state.rules)) throw new Error(`${state.rules} 规则的对局不能提交榜单`);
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

/** 结局页「提交到排行榜」不可用的原因：`content.leaderboard.blocked.<原因>`。 */
export type SubmitBlock = 'notOver' | 'oldRules' | 'localSeed' | 'sessionExpired';

/** 控制器快照满足它。 */
export interface SubmitGame {
  state: GameState;
  idea: Idea;
  sessionId: string | null;
}

/** 提交框里预览的全部公开内容（PRD 14.1）；提交时间由服务端记。署名为 null 时显示 `content.leaderboard.anonymous`。 */
export interface LeaderboardPreview {
  product: string;
  signature: string | null;
  ending: EndingCode;
  survivedDays: number;
  mrr: number;
  cash: number;
}

export interface Submitted {
  id: string;
  /** 分享页的站内路径 /r/<id>，界面拼上 location.origin 就是分享链接 */
  url: string;
}

export interface Eligibility {
  submittable: boolean;
  reason: SubmitBlock | null;
  /** 本局已经提交过：直接显示分享链接 */
  submitted: Submitted | null;
}

export const SUBMITTED_KEY = 'indiecorp.leaderboard.submitted';
export const shareUrl = (id: string): string => `/r/${encodeURIComponent(id)}`;

/** 会话令牌是「过期时间戳.HMAC」（contracts/README.md）：过期了就不用再发请求。 */
const tokenExpired = (token: string, nowMs: number) => Number(token.split('.')[0]) * 1000 <= nowMs;

/** 明星 Agent 雇佣榜（PRD 14.2）：人才市场里官方和外部 uAgent 按累计雇佣次数从高到低；复盘官不可雇佣，不上榜。次数相同时保持市场顺序。 */
export function starAgents(agents: Readonly<Record<string, MarketListing>>): MarketListing[] {
  return Object.values(agents)
    .filter((agent) => !agent.official || agent.hireable)
    .sort((a, b) => b.hireCount - a.hireCount);
}

export interface LeaderboardDeps {
  /** 测试里给绝对地址；浏览器里为空，用同源相对路径 */
  base?: string;
  fetch: typeof fetch;
  log?: (call: ApiCall) => void;
  /** 记住本局已提交的记录（只留最近 1 局），刷新后结局页仍显示分享链接 */
  storage?: KeyValueStorage;
  now?: () => number;
}

export class Leaderboard {
  private readonly deps: LeaderboardDeps;

  constructor(deps: LeaderboardDeps) {
    this.deps = deps;
  }

  /** 结局页「提交到排行榜」能不能点。会话令牌只在核心层里用，界面不用碰。 */
  async eligibility(session: GameSession, game: SubmitGame): Promise<Eligibility> {
    const submitted = this.submitted(game.sessionId);
    if (submitted) return { submittable: false, reason: null, submitted };
    const blocked = (reason: SubmitBlock): Eligibility => ({ submittable: false, reason, submitted: null });
    if (!game.state.ending) return blocked('notOver');
    if (!LEADERBOARD_RULES.includes(game.state.rules)) return blocked('oldRules');
    const credentials = game.sessionId === null ? null : await session.ensure();
    if (!credentials || credentials.sessionId !== game.sessionId) return blocked('localSeed');
    if (tokenExpired(credentials.token, (this.deps.now ?? Date.now)())) return blocked('sessionExpired');
    return { submittable: true, reason: null, submitted: null };
  }

  /** 提交框的预览：和真正提交的公开内容一字不差。产品名为空时用当前语言的默认产品名。 */
  preview(game: SubmitGame, signature: string, lang: Lang): LeaderboardPreview {
    const ending = game.state.ending;
    if (!ending) throw new Error('对局还没结束，没有可预览的成绩');
    return {
      product: game.idea.name.trim() || translate(lang, 'content.defaults.productName'),
      signature: signature.trim() || null,
      ending: ending.code,
      survivedDays: ending.day,
      mrr: game.state.mrr,
      cash: game.state.cash,
    };
  }

  /** 提交本局：同一局再点返回原来那条；不可提交时抛 LeaderboardError。成功后记住，刷新也不会重复提交。 */
  async submitGame(session: GameSession, game: SubmitGame, signature: string, lang: Lang): Promise<Submitted & { rank: number | null }> {
    const { submittable, reason, submitted } = await this.eligibility(session, game);
    if (submitted) return { ...submitted, rank: null };
    if (!submittable) throw new LeaderboardError(BLOCK_STATUS[reason ?? 'notOver']);
    const credentials = (await session.ensure())!;
    const preview = this.preview(game, signature, lang);
    const result = await this.submit(leaderboardSubmission(game.state, credentials, preview.product, signature));
    this.deps.storage?.setItem(SUBMITTED_KEY, JSON.stringify({ sessionId: game.sessionId, id: result.id }));
    return { id: result.id, url: shareUrl(result.id), rank: result.rank };
  }

  private submitted(sessionId: string | null): Submitted | null {
    try {
      const saved: unknown = JSON.parse(this.deps.storage?.getItem(SUBMITTED_KEY) ?? 'null');
      return sessionId !== null && isRecord(saved) && saved.sessionId === sessionId && typeof saved.id === 'string' ? { id: saved.id, url: shareUrl(saved.id) } : null;
    } catch {
      return null;
    }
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
