/**
 * 榜单的 D1 读写（表结构见 apps/web/migrations/0001_leaderboard.sql）。
 *
 * 排序（PRD 14.1）只写在 SQL 里一处：存活天数从多到少 → 终局 MRR 从高到低 → 终局现金从高到低 → 提交时间从早到晚，id 兜底。
 */

import type { GameResult } from './submission.ts';
import type { D1Database } from './types.ts';

export const TOP_LIMIT = 100;

export interface NewSubmission extends GameResult {
  id: string;
  sessionId: string;
  gameHash: string;
  ipHash: string;
  signature: string | null;
  product: string;
  rules: string;
  submittedMs: number;
}

/** 接口返回的一条：只有公开内容（PRD 14.1）。 */
export interface LeaderboardEntry extends GameResult {
  id: string;
  rank: number;
  signature: string | null;
  product: string;
  submittedAt: string;
}

interface Row {
  id: string;
  signature: string | null;
  product: string;
  ending: GameResult['ending'];
  survived_days: number;
  mrr: number;
  cash: number;
  submitted_ms: number;
  rank: number;
}

const ORDER = 'survived_days DESC, mrr DESC, cash DESC, submitted_ms ASC, id ASC';
const COLUMNS = 'id, signature, product, ending, survived_days, mrr, cash, submitted_ms';
/** 排在 s 前面的记录数 + 1，与 ORDER 逐级对应。 */
const RANK = `(SELECT COUNT(*) FROM submissions o WHERE o.survived_days > s.survived_days
  OR (o.survived_days = s.survived_days AND (o.mrr > s.mrr
  OR (o.mrr = s.mrr AND (o.cash > s.cash
  OR (o.cash = s.cash AND (o.submitted_ms < s.submitted_ms
  OR (o.submitted_ms = s.submitted_ms AND o.id < s.id)))))))) + 1`;

const toEntry = (row: Row): LeaderboardEntry => ({
  id: row.id,
  rank: row.rank,
  signature: row.signature,
  product: row.product,
  ending: row.ending,
  survivedDays: row.survived_days,
  mrr: row.mrr,
  cash: row.cash,
  submittedAt: new Date(row.submitted_ms).toISOString(),
});

export class Store {
  private readonly db: D1Database;

  constructor(db: D1Database) {
    this.db = db;
  }

  /**
   * 每 IP 每小时的提交名额：最近一小时不到 `limit` 次才记 1 次并放行，返回 true。被拒的请求不记，
   * 限流期间反复重试也不会把窗口往后推。判断和写入是同一条 SQL，并发请求不会多放行。一小时前的记录顺手删掉。
   */
  async takeAttempt(ipHash: string, nowMs: number, limit: number): Promise<boolean> {
    const since = nowMs - 3600_000;
    await this.db.prepare('DELETE FROM submit_attempts WHERE at_ms <= ?').bind(since).run();
    const taken = await this.db
      .prepare('INSERT INTO submit_attempts (ip_hash, at_ms) SELECT ?1, ?2 WHERE (SELECT COUNT(*) FROM submit_attempts WHERE ip_hash = ?1 AND at_ms > ?3) < ?4')
      .bind(ipHash, nowMs, since, limit)
      .run();
    return taken.meta.changes > 0;
  }

  async idByHash(gameHash: string): Promise<string | null> {
    return (await this.db.prepare('SELECT id FROM submissions WHERE game_hash = ?').bind(gameHash).first<{ id: string }>())?.id ?? null;
  }

  async sessionUsed(sessionId: string): Promise<boolean> {
    return (await this.db.prepare('SELECT 1 AS used FROM submissions WHERE session_id = ?').bind(sessionId).first()) !== null;
  }

  /** 并发的同一局或同一会话撞上唯一约束时不插入，返回 false。 */
  async insert(row: NewSubmission): Promise<boolean> {
    const result = await this.db
      .prepare(
        `INSERT INTO submissions (id, session_id, game_hash, ip_hash, signature, product, rules, ending, survived_days, mrr, cash, submitted_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      )
      .bind(row.id, row.sessionId, row.gameHash, row.ipHash, row.signature, row.product, row.rules, row.ending, row.survivedDays, row.mrr, row.cash, row.submittedMs)
      .run();
    return result.meta.changes > 0;
  }

  async top(): Promise<LeaderboardEntry[]> {
    const { results } = await this.db.prepare(`SELECT ${COLUMNS} FROM submissions ORDER BY ${ORDER} LIMIT ?`).bind(TOP_LIMIT).all<Omit<Row, 'rank'>>();
    return results.map((row, index) => toEntry({ ...row, rank: index + 1 }));
  }

  async entry(id: string): Promise<LeaderboardEntry | null> {
    const row = await this.db.prepare(`SELECT ${COLUMNS}, ${RANK} AS rank FROM submissions s WHERE s.id = ?`).bind(id).first<Row>();
    return row ? toEntry(row) : null;
  }
}
