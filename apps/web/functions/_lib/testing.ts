/** 只给 node --test 用：用 Node 自带的 node:sqlite 跑真实迁移 SQL，模拟 D1 的 prepare/bind/first/all/run。路由文件不引用它。 */

import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { SQLInputValue } from 'node:sqlite';
import type { LogEntry, Rules } from '@indiecorp/engine';
import { hmacHex } from './token.ts';
import type { D1Database, D1PreparedStatement, Env } from './types.ts';

const MIGRATION = new URL('../../migrations/0001_leaderboard.sql', import.meta.url);
export const SECRET = 'indiecorp-test-only-secret-0123456789abcdef';
/** 2026-12-14T00:00:00Z */
export const NOW = 1797206400000;

export function memoryD1(): D1Database & { sqlite: DatabaseSync } {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(MIGRATION, 'utf8'));
  const statement = (sql: string, values: unknown[]): D1PreparedStatement => {
    const prepared = sqlite.prepare(sql);
    const args = values as SQLInputValue[];
    return {
      bind: (...next) => statement(sql, next),
      first: async <T>() => (prepared.get(...args) ?? null) as T | null,
      all: async <T>() => ({ results: prepared.all(...args) as T[] }),
      run: async () => ({ meta: { changes: Number(prepared.run(...args).changes) } }),
    };
  };
  return { sqlite, prepare: (sql) => statement(sql, []) };
}

export function testEnv(): Env & { DB: ReturnType<typeof memoryD1> } {
  return { DB: memoryD1(), INDICORP_SESSION_SECRET: SECRET };
}

export interface EndingFixture {
  ending: string;
  endingDay: number;
  rules: Rules;
  seed: number;
  final: { cash: number; mrr: number };
  log: LogEntry[];
}

export const ENDING_NAMES = ['S', 'A', 'B', 'C', 'F1', 'F2', 'F3'] as const;

/**
 * 7 种结局各一局 v3 真实对局（引擎的 packages/engine/test/fixtures/endings 里只有 F2 是 v3，其余是 v2，榜单不收）。
 * 由引擎自带的机器人策略打出，来源写在每条的 source 里；单测会按种子和日志重放核对结局与终局指标。
 */
const V3_ENDINGS = JSON.parse(readFileSync(new URL('./fixtures.v3-endings.json', import.meta.url), 'utf8')) as Record<(typeof ENDING_NAMES)[number], EndingFixture>;

export function endingFixture(name: (typeof ENDING_NAMES)[number]): EndingFixture {
  return V3_ENDINGS[name];
}

/** 编排服务签发的令牌（与 api_session.sign_token 同一算法）：默认 3 小时后过期。 */
export async function tokenFor(sessionId: string, seed: number, expiresAt = Math.floor(NOW / 1000) + 3 * 3600): Promise<string> {
  return `${expiresAt}.${await hmacHex(SECRET, `${sessionId}.${seed}.${expiresAt}`)}`;
}

/** 按结局夹具组一份合法的提交体。 */
export async function submissionFor(fixture: EndingFixture, sessionId = `session-${fixture.ending}-${fixture.seed}`) {
  return {
    sessionId,
    token: await tokenFor(sessionId, fixture.seed),
    seed: fixture.seed,
    rules: fixture.rules,
    log: fixture.log,
    result: { ending: fixture.ending, survivedDays: fixture.endingDay, mrr: fixture.final.mrr, cash: fixture.final.cash },
    product: 'RelayPost',
    signature: 'Sin',
  };
}

export function post(body: unknown, ip = '203.0.113.5'): Request {
  return new Request('http://127.0.0.1:8788/api/leaderboard', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}
