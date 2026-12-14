/**
 * 验签编排服务签发的会话令牌（services/agents/indiecorp/api_session.py 的 sign_token）。
 *
 * 令牌是「过期时间戳.HMAC」，HMAC-SHA256 的内容是「会话 ID.种子.过期时间戳」，十六进制小写。种子签在令牌里，
 * 所以不用读编排服务的数据库就能确认提交的种子是这个会话签发的。两边共用 contracts/fixtures/leaderboard/token.vector.json。
 */

const encoder = new TextEncoder();

export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
  return Array.from(mac, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** 常量时间比较：长度相同时逐字符异或，不因第一个不同的字符提前返回。 */
function equalInConstantTime(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index++) diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return diff === 0;
}

export type TokenCheck = 'ok' | 'session_token' | 'session_expired';

/** 与 api_session.verify_session 同样的顺序：先验签名，再看是否过期。 */
export async function verifySessionToken(secret: string, sessionId: string, seed: number, token: string, nowSeconds: number): Promise<TokenCheck> {
  const [expires, mac, extra] = token.split('.');
  if (extra !== undefined || expires === undefined || mac === undefined || !/^\d{1,12}$/.test(expires)) return 'session_token';
  const expected = await hmacHex(secret, `${sessionId}.${seed}.${expires}`);
  if (!equalInConstantTime(expected, mac)) return 'session_token';
  return Number(expires) <= nowSeconds ? 'session_expired' : 'ok';
}
