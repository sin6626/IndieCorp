/**
 * 对局会话（PRD 8.2，R7，R8）。
 *
 * - 「首次面试」或「点击开局」两者较早的那一刻签发一次，之后整局复用：`ensure()` 记住第一次签发的结果。
 * - 签发失败时这局用本地种子开局、`sessionId` 为 null（不可上榜），之后每个 AI 请求都直接失败为「发言未送达」。
 * - 签发成功后打开事件流，把 202 响应和事件翻译成 AI 位置的补丁，按 requestId 送回发请求的人。
 */

import { ApiError } from '../api/client.ts';
import type { Api } from '../api/client.ts';
import { SESSION_EVENTS, openEventStream } from '../api/sse.ts';
import type { OpenEventSource } from '../api/sse.ts';
import { isRecord } from '../api/types.ts';
import type { OutgoingRequest, ServerEvent, StatusKey } from '../api/types.ts';
import type { AiEntry, KeyValueStorage } from './save.ts';

export interface Credentials {
  sessionId: string;
  token: string;
  seed: number;
}

/** 请求进展到哪一步：服务端 requestId、送出时间、回执、到达的文本或失败原因。 */
export type EntryPatch = Partial<Pick<AiEntry, 'status' | 'requestId' | 'requestedAt' | 'ackAt' | 'text' | 'meta' | 'asset' | 'structureIncomplete' | 'statusKey' | 'external'>>;

export interface SessionDeps {
  api: Api;
  openEvents: OpenEventSource;
  /** 记住凭据：刷新页面继续上局时，同一会话还能接着发请求。 */
  storage?: KeyValueStorage;
  /** 签发失败时的本地种子，32 位无符号整数。 */
  randomSeed?: () => number;
}

export interface SessionSnapshot {
  /** 顶栏的系统状态：签发被拒的原因，或事件流断开时的「AI 服务暂时不可用」。 */
  statusKey: StatusKey | null;
}

export const SESSION_KEY = 'indiecorp.session';
/** 编排服务对官方 uAgent 最多等 2 次 20 秒；超过这个时间还没结果，按未送达处理，界面给出重试。 */
export const REQUEST_TIMEOUT_MS = 60_000;
const EARLY_LIMIT = 200;

export class GameSession {
  private readonly deps: SessionDeps;
  private issued: Promise<Credentials | null> | null = null;
  private closeStream: (() => void) | null = null;
  private readonly routes = new Map<string, (patch: EntryPatch) => void>();
  /** 事件可能先于 202 响应到达，先存着，登记 requestId 时补上。 */
  private readonly early = new Map<string, EntryPatch[]>();
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private readonly listeners = new Set<() => void>();
  private snapshot: SessionSnapshot = { statusKey: null };

  /** 继续上局：取回同一会话的凭据；取不到时这局的 AI 请求都按未送达处理。 */
  static resume(deps: SessionDeps, sessionId: string | null): GameSession {
    const session = new GameSession(deps);
    const stored = sessionId === null ? null : readCredentials(deps.storage);
    session.issued = Promise.resolve(stored?.sessionId === sessionId ? session.connect(stored) : null);
    return session;
  }

  constructor(deps: SessionDeps) {
    this.deps = deps;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): SessionSnapshot => this.snapshot;

  /** 首次面试或点击开局时调用都行：只签发一次。签发失败返回 null。 */
  ensure(): Promise<Credentials | null> {
    this.issued ??= this.issue();
    return this.issued;
  }

  /** 点击开局：复用已签发的会话；签发失败时给本地种子，sessionId 为 null 表示不可上榜。 */
  async start(): Promise<{ seed: number; sessionId: string | null }> {
    const credentials = await this.ensure();
    if (credentials) return { seed: credentials.seed, sessionId: credentials.sessionId };
    return { seed: (this.deps.randomSeed ?? cryptoSeed)(), sessionId: null };
  }

  /** 发出一个 uAgent 请求，进展经 onPatch 回报，最后一次补丁的 status 是 arrived 或 failed。 */
  send(request: OutgoingRequest, onPatch: (patch: EntryPatch) => void): void {
    void this.dispatch(request, onPatch);
  }

  dispose(): void {
    this.closeStream?.();
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.routes.clear();
    this.listeners.clear();
  }

  private async issue(): Promise<Credentials | null> {
    try {
      const { sessionId, token, seed } = await this.deps.api.issueSession();
      const credentials = { sessionId, token, seed };
      this.deps.storage?.setItem(SESSION_KEY, JSON.stringify(credentials));
      return this.connect(credentials);
    } catch (error) {
      this.setStatus(error instanceof ApiError ? error.statusKey : 'service.unavailable');
      return null;
    }
  }

  private connect(credentials: Credentials): Credentials {
    this.closeStream = openEventStream(this.deps.api.eventsUrl(credentials.sessionId, credentials.token), this.deps.openEvents, SESSION_EVENTS, {
      onEvent: (event) => this.route(event),
      onDown: () => this.setStatus('service.unavailable'),
      onUp: () => this.setStatus(null),
    });
    return credentials;
  }

  private async dispatch(request: OutgoingRequest, onPatch: (patch: EntryPatch) => void): Promise<void> {
    const credentials = await this.ensure();
    if (!credentials) return onPatch({ status: 'failed', statusKey: 'agent.undelivered' });
    let requestId: string;
    try {
      requestId = await this.deps.api.submit({ ...request, sessionId: credentials.sessionId, token: credentials.token });
    } catch (error) {
      // 单局上限、限流等被拒的原因原样显示；网络不通按「发言未送达」。
      const statusKey = error instanceof ApiError && error.statusKey !== 'service.unavailable' ? error.statusKey : 'agent.undelivered';
      return onPatch({ status: 'failed', statusKey });
    }
    const deliver = (patch: EntryPatch) => {
      if (!this.routes.has(requestId)) return;
      onPatch(patch);
      if (patch.status) {
        this.routes.delete(requestId);
        clearTimeout(timer);
        this.timers.delete(timer);
      }
    };
    const timer = setTimeout(() => deliver({ status: 'failed', statusKey: 'agent.undelivered' }), REQUEST_TIMEOUT_MS);
    this.timers.add(timer);
    this.routes.set(requestId, deliver);
    onPatch({ requestId });
    for (const patch of this.early.get(requestId) ?? []) deliver(patch);
    this.early.delete(requestId);
  }

  private route(event: ServerEvent): void {
    if (event.event === 'system.status') return;
    const patch = toPatch(event);
    const deliver = this.routes.get(event.data.requestId);
    if (deliver) return deliver(patch);
    // 也可能是重连后补发的、早已了结的请求：只留最近一批，登记不到的自然被挤掉。
    const queued = this.early.get(event.data.requestId) ?? [];
    this.early.delete(event.data.requestId);
    this.early.set(event.data.requestId, [...queued, patch]);
    if (this.early.size > EARLY_LIMIT) this.early.delete(this.early.keys().next().value as string);
  }

  private setStatus(statusKey: StatusKey | null): void {
    if (this.snapshot.statusKey === statusKey) return;
    this.snapshot = { statusKey };
    for (const listener of this.listeners) listener();
  }
}

/** request.failed 里原样采用的状态键；其余都显示「发言未送达」。外部员工失联是 agent.unresponsive（PRD 11.4）。 */
const FAILURE_KEYS: readonly StatusKey[] = ['agent.quotaExhausted', 'agent.unresponsive'];

function toPatch(event: Exclude<ServerEvent, { event: 'system.status' }>): EntryPatch {
  switch (event.event) {
    case 'request.accepted':
      return { requestedAt: event.data.requestedAt };
    case 'request.acked':
      return { ackAt: event.data.ackAt };
    case 'agent.text': {
      const { text, meta, asset, structureIncomplete, external } = event.data;
      return { status: 'arrived', text, meta, asset, structureIncomplete, ...(external ? { external } : {}), ...(meta.ackAt ? { ackAt: meta.ackAt } : {}) };
    }
    case 'agent.recovered':
      return { status: 'arrived' };
    case 'request.failed':
      return { status: 'failed', statusKey: FAILURE_KEYS.find((key) => key === event.data.statusKey) ?? 'agent.undelivered' };
  }
}

function readCredentials(storage: KeyValueStorage | undefined): Credentials | null {
  try {
    const value: unknown = JSON.parse(storage?.getItem(SESSION_KEY) ?? 'null');
    return isRecord(value) && typeof value.sessionId === 'string' && typeof value.token === 'string' && typeof value.seed === 'number' ? (value as unknown as Credentials) : null;
  } catch {
    return null;
  }
}

function cryptoSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
}
