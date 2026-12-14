/**
 * Pages Functions 用到的最小类型。不引 @cloudflare/workers-types：它会改写全局的 Request、Response，
 * 与网页 tsconfig 的 DOM 类型和 node --test 冲突。这里只声明实际用到的 D1 方法。
 */

export interface D1Result<T> {
  results: T[];
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<{ meta: { changes: number } }>;
}

export interface D1Database {
  prepare(sql: string): D1PreparedStatement;
}

export interface Env {
  DB?: D1Database;
  /** Pages 的静态资源：分享页从这里取 SPA 的 index.html */
  ASSETS?: { fetch(request: Request | URL | string): Promise<Response> };
  /** 与编排服务相同的会话密钥：验签会话令牌、给 IP 做带密钥哈希。不少于 32 个字符，没配时拒绝提交。 */
  INDICORP_SESSION_SECRET?: string;
}

export interface PagesContext {
  request: Request;
  env: Env;
  params: Record<string, string | string[]>;
}
