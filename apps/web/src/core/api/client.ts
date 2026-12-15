/**
 * 编排服务的 HTTP 客户端：签发对局会话、提交 uAgent 请求、读人才市场、官网体检、拼事件流地址。
 *
 * 失败一律抛 `ApiError`，只带状态键（R18）。开发日志 `logCall` 只由 `bootstrap()` 在 `import.meta.env.DEV` 时挂上，
 * 生产构建里它没有引用，会被摇树删掉。
 */

import { ERROR_STATUS, SITE_INSPECT_ERRORS, SITE_INSPECT_STATUS, isErrorResponse, isMarketResponse, isRecord, isSessionResponse, isSiteInspectResult } from './types.ts';
import type { ListingForm, MarketResponse, RequestBody, SessionResponse, SiteInspectError, SiteInspectResult, SiteInspectStatusKey, StatusKey } from './types.ts';

/** 官网体检的等待上限：服务端抓取最多 5 秒，再留出网络往返。 */
export const INSPECT_TIMEOUT_MS = 9000;

export interface ApiCall {
  method: string;
  url: string;
  params: unknown;
  headers: Record<string, string>;
  status: number;
  response: unknown;
}

export interface ApiDeps {
  /** `VITE_API_BASE`：开发期为空，走 Vite 的 /api 代理。 */
  base: string;
  fetch: typeof fetch;
  log?: (call: ApiCall) => void;
}

export class ApiError extends Error {
  readonly statusKey: StatusKey;

  constructor(statusKey: StatusKey) {
    super(statusKey);
    this.statusKey = statusKey;
  }
}

/** 官网体检失败：只带原因码；界面文案取 `content.status.${statusKey}`。 */
export class SiteInspectFailure extends Error {
  readonly code: SiteInspectError;
  readonly statusKey: SiteInspectStatusKey;

  constructor(code: SiteInspectError) {
    super(code);
    this.code = code;
    this.statusKey = SITE_INSPECT_STATUS[code];
  }
}

export class Api {
  private readonly deps: ApiDeps;

  constructor(deps: ApiDeps) {
    this.deps = deps;
  }

  async issueSession(): Promise<SessionResponse> {
    const data = await this.call('POST', '/api/session');
    if (!isSessionResponse(data)) throw new ApiError('service.unavailable');
    return data;
  }

  /** 返回服务端的 requestId；结果经事件流推送。 */
  async submit(body: RequestBody): Promise<string> {
    const data = await this.call('POST', '/api/requests', body);
    if (!isRecord(data) || typeof data.requestId !== 'string') throw new ApiError('service.unavailable');
    return data.requestId;
  }

  /** 人才市场：官方 uAgent 的 id 与地址。 */
  async market(): Promise<MarketResponse> {
    const data = await this.call('GET', '/api/market');
    if (!isMarketResponse(data)) throw new ApiError('service.unavailable');
    return data;
  }

  /** 提交外部 Agent 挂牌（PRD 11.2），返回 listingId；握手经 `listingEventsUrl` 的事件流推送。 */
  async submitListing(form: ListingForm): Promise<string> {
    const data = await this.call('POST', '/api/listings', form);
    if (!isRecord(data) || typeof data.listingId !== 'string') throw new ApiError('service.unavailable');
    return data.listingId;
  }

  /**
   * 抓取玩家贴的官网首页（POST /api/inspect-url），返回首页表单的建议字段和 siteBrief。
   * 失败抛 `SiteInspectFailure`：编排服务的 4 种错误码原样给出，连不上、超时或服务端出错为 `offline`。
   */
  async inspectUrl(rawUrl: string, { timeoutMs = INSPECT_TIMEOUT_MS }: { timeoutMs?: number } = {}): Promise<SiteInspectResult> {
    const url = `${this.deps.base}/api/inspect-url`;
    const headers = { 'content-type': 'application/json' };
    const params = { url: rawUrl };
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeoutMs);
    let response: Response;
    let data: unknown;
    try {
      response = await this.deps.fetch(url, { method: 'POST', headers, body: JSON.stringify(params), signal: abort.signal });
      data = await response.json().catch(() => null);
    } catch {
      throw new SiteInspectFailure('offline');
    } finally {
      clearTimeout(timer);
    }
    this.deps.log?.({ method: 'POST', url, params, headers, status: response.status, response: data });
    if (response.ok) {
      if (!isSiteInspectResult(data)) throw new SiteInspectFailure('fetch_failed');
      return data;
    }
    const code = isRecord(data) ? data.error : null;
    if (code === 'bad_request') throw new SiteInspectFailure('invalid_url');
    throw new SiteInspectFailure(SITE_INSPECT_ERRORS.includes(code as SiteInspectError) ? (code as SiteInspectError) : 'offline');
  }

  /** listingId 本身就是读取凭据：编排服务的访问日志会把它抹掉。 */
  listingEventsUrl(listingId: string): string {
    return `${this.deps.base}/api/listings/${encodeURIComponent(listingId)}/events`;
  }

  /** 令牌只能放查询串（EventSource 不能带请求头），所以这个地址不进任何日志。 */
  eventsUrl(sessionId: string, token: string): string {
    return `${this.deps.base}/api/sessions/${encodeURIComponent(sessionId)}/events?token=${encodeURIComponent(token)}`;
  }

  private async call(method: 'GET' | 'POST', path: string, body?: RequestBody | ListingForm): Promise<unknown> {
    const url = this.deps.base + path;
    const headers: Record<string, string> = body ? { 'content-type': 'application/json' } : {};
    let response: Response;
    try {
      response = await this.deps.fetch(url, { method, headers, body: body && JSON.stringify(body) });
    } catch {
      throw new ApiError('service.unavailable');
    }
    const data: unknown = await response.json().catch(() => null);
    this.deps.log?.({ method, url, params: body ?? null, headers, status: response.status, response: data });
    if (response.ok) return data;
    throw new ApiError(isErrorResponse(data) ? ERROR_STATUS[data.error] : 'service.unavailable');
  }
}

const REDACTED = '[redacted]';
const SECRET_KEY = /token|authorization/i;

/** 开发日志（只在开发环境挂上）：打印前把 URL、参数、请求头和响应里的令牌全部抹掉。 */
export function logCall(call: ApiCall, print: (text: string) => void = console.log): void {
  const entry = {
    statusCode: call.status,
    method: call.method,
    url: call.url.replace(/([?&]token=)[^&#]*/gi, `$1${REDACTED}`),
    params: call.params,
    headers: call.headers,
    response: call.response,
  };
  print(JSON.stringify(redact(entry), null, 2));
}

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, SECRET_KEY.test(key) ? REDACTED : redact(item)]));
}
