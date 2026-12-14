/**
 * 榜单接口（contracts/README.md「全球盈利排行榜」）。路由文件只把请求转给这里，单测直接调用。
 *
 * POST 的顺序：密钥与数据库 → 请求体大小（边读边数）→ 每 IP 每小时 10 次 → 结构 → 会话令牌（含种子）→ 服务端重放（只收 v3）
 * → 去重 → 每会话 1 次 → 写入。
 * 日志里不写令牌、IP 和请求体。
 */

import { Store } from './store.ts';
import type { LeaderboardEntry } from './store.ts';
import { MAX_BODY_BYTES, gameHash, parseSubmission, verifyGame } from './submission.ts';
import { injectHead, metaTags, shareCard, shareLang } from './share.ts';
import { hmacHex, verifySessionToken } from './token.ts';
import type { Env } from './types.ts';

export const SUBMITS_PER_HOUR = 10;
const MIN_SECRET_LENGTH = 32;
const ENTRY_ID = /^[A-Za-z0-9_-]{22}$/;

export type LeaderboardError =
  | 'bad_request'
  | 'payload_too_large'
  | 'session_token'
  | 'session_expired'
  | 'score_mismatch'
  | 'session_submitted'
  | 'ip_submit_rate'
  | 'not_found'
  | 'leaderboard_unconfigured';

const STATUS: Record<LeaderboardError, number> = {
  bad_request: 400,
  payload_too_large: 413,
  session_token: 401,
  session_expired: 401,
  score_mismatch: 422,
  session_submitted: 409,
  ip_submit_rate: 429,
  not_found: 404,
  leaderboard_unconfigured: 503,
};

const HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
};

export const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: HEADERS });
const fail = (error: LeaderboardError): Response => json({ error }, STATUS[error]);

/** 平台给的真实 IP（Cloudflare 的 CF-Connecting-IP）；本地没有这个头时按同一个来源计。不信任 X-Forwarded-For。 */
function clientIp(request: Request): string {
  return request.headers.get('cf-connecting-ip') ?? 'local';
}

/** 已有记录：同一局重复提交时原样返回它的 id 和当前名次。 */
async function known(store: Store, id: string): Promise<Response> {
  return json({ id, rank: (await store.entry(id))?.rank ?? null, duplicate: true });
}

function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

interface Ready {
  store: Store;
  secret: string;
}

function ready(env: Env): Ready | null {
  const secret = env.INDICORP_SESSION_SECRET ?? '';
  return env.DB && secret.length >= MIN_SECRET_LENGTH ? { store: new Store(env.DB), secret } : null;
}

/**
 * 按块读请求体：累计超过 64 KB 立刻取消读取，返回 'too_large'，不把剩下的分块读进内存。
 * 带了 Content-Length 就先看它（必须是不超过上限的十进制整数）；分块传输或 HTTP/2 流没有这个头，只能边读边数。
 * 不是合法 UTF-8 时返回 null。
 */
async function readBody(request: Request): Promise<string | null | 'too_large'> {
  const declared = request.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > MAX_BODY_BYTES)) return 'too_large';
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      return 'too_large';
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

export async function submit(request: Request, env: Env, nowMs = Date.now()): Promise<Response> {
  const setup = ready(env);
  if (!setup) return fail('leaderboard_unconfigured');
  const { store, secret } = setup;

  const text = await readBody(request);
  if (text === 'too_large') return fail('payload_too_large');
  const ipHash = await hmacHex(secret, `ip:${clientIp(request)}`);
  if (!(await store.takeAttempt(ipHash, nowMs, SUBMITS_PER_HOUR))) return fail('ip_submit_rate');

  let raw: unknown;
  try {
    raw = JSON.parse(text ?? '');
  } catch {
    return fail('bad_request');
  }
  const submission = parseSubmission(raw);
  if (!submission) return fail('bad_request');

  const token = await verifySessionToken(secret, submission.sessionId, submission.seed, submission.token, Math.floor(nowMs / 1000));
  if (token !== 'ok') return fail(token);
  const result = verifyGame(submission);
  if (!result) return fail('score_mismatch');

  const hash = await gameHash(submission.seed, submission.rules, submission.log);
  const existing = await store.idByHash(hash);
  if (existing) return known(store, existing);
  if (await store.sessionUsed(submission.sessionId)) return fail('session_submitted');

  const id = newId();
  const row = { id, sessionId: submission.sessionId, gameHash: hash, ipHash, signature: submission.signature, product: submission.product, rules: submission.rules, submittedMs: nowMs, ...result };
  if (!(await store.insert(row))) {
    // 并发提交撞上唯一约束：同一局就返回已有记录，同一会话的另一局按已提交处理。
    const raced = await store.idByHash(hash);
    return raced ? known(store, raced) : fail('session_submitted');
  }
  return json({ id, rank: (await store.entry(id))?.rank ?? null, duplicate: false }, 201);
}

export async function top(env: Env): Promise<Response> {
  if (!env.DB) return fail('leaderboard_unconfigured');
  const entries: LeaderboardEntry[] = await new Store(env.DB).top();
  return json({ entries });
}

/** 按 id 查一条；id 格式不对或数据库没配置时为 null。 */
export async function findEntry(env: Env, id: string): Promise<LeaderboardEntry | null> {
  return env.DB && ENTRY_ID.test(id) ? new Store(env.DB).entry(id) : null;
}

export async function entry(env: Env, id: string): Promise<Response> {
  if (!env.DB) return fail('leaderboard_unconfigured');
  const found = await findEntry(env, id);
  return found ? json({ entry: found }) : fail('not_found');
}

/**
 * 分享页 /r/:id：返回 SPA 的 index.html，找到记录时在 <head> 里注入本地化的社交卡片。找不到时返回 404 和原样的 SPA，
 * 由前端显示「记录不存在」。静态资源响应自带的头（含 _headers 里的 CSP）原样保留。
 */
export async function sharePage(request: Request, env: Env, id: string): Promise<Response> {
  if (!env.ASSETS) return fail('leaderboard_unconfigured');
  const shell = await env.ASSETS.fetch(new URL('/', request.url));
  const found = shell.ok ? await findEntry(env, id).catch(() => null) : null;
  const html = await shell.text();
  const headers = new Headers(shell.headers);
  headers.delete('content-length');
  headers.delete('etag');
  headers.set('content-type', 'text/html; charset=utf-8');
  headers.set('cache-control', 'no-store');
  headers.set('vary', 'Accept-Language');
  const body = found ? injectHead(html, metaTags(shareCard(found, shareLang(request), request))) : html;
  return new Response(body, { status: found ? 200 : 404, headers });
}
