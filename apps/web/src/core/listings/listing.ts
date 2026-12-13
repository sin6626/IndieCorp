/**
 * 挂牌页（PRD 11.1、11.2，前端数据契约 4）：提交表单，读握手事件流，5 步依次更新，收到 handshake.done 就关掉事件流。
 *
 * 失败后改表单再提交会拿到新的 listingId，从头再走 5 步。上架成功后刷新人才市场，新 Agent 不用刷新页面就能雇。
 * 只读 core 的注入对象，不碰浏览器全局：页面里直接 `new ListingFlow(runtime)`。
 */

import { ApiError } from '../api/client.ts';
import type { Api } from '../api/client.ts';
import type { Market } from '../game/market.ts';
import { HANDSHAKE_EVENTS, openEventStream } from '../api/sse.ts';
import type { OpenEventSource } from '../api/sse.ts';
import type { HandshakeDone, HandshakeEvent, HandshakeReason, HandshakeStep, ListingForm, StatusKey } from '../api/types.ts';
import { ROLES } from '../api/types.ts';

export interface ListingDeps {
  api: Api;
  openEvents: OpenEventSource;
  market: Pick<Market, 'refresh'>;
}

/** 5 步的文案键：`content.listing.steps.<key>`。 */
export const STEP_KEYS = ['format', 'duplicate', 'resolve', 'ping', 'trial'] as const;

export interface ListingSnapshot {
  /** idle 未提交；submitting 提交中；verifying 握手中；listed 已上架；failed 某一步失败；rejected 提交被拒（限流、请求不合法、服务不可用） */
  phase: 'idle' | 'submitting' | 'verifying' | 'listed' | 'failed' | 'rejected';
  listingId: string | null;
  /** 第 1~5 步各自最新的事件（下标 0~4），还没开始的为 null */
  steps: readonly (HandshakeStep | null)[];
  done: HandshakeDone | null;
  failure: { step: HandshakeStep['step']; reason: HandshakeReason } | null;
  /** rejected 时的原因，或握手中事件流断开时的「AI 服务暂时不可用」 */
  statusKey: StatusKey | null;
}

const IDLE: ListingSnapshot = { phase: 'idle', listingId: null, steps: [null, null, null, null, null], done: null, failure: null, statusKey: null };

export class ListingFlow {
  private readonly deps: ListingDeps;
  private snapshot: ListingSnapshot = IDLE;
  private closeStream: (() => void) | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(deps: ListingDeps) {
    this.deps = deps;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): ListingSnapshot => this.snapshot;

  /** 提交或重试：清掉上一次的结果，拿新的 listingId 从第 1 步开始。 */
  async submit(form: ListingForm): Promise<void> {
    this.stop();
    this.set({ ...IDLE, phase: 'submitting' });
    let listingId: string;
    try {
      listingId = await this.deps.api.submitListing(form);
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      return this.set({ ...IDLE, phase: 'rejected', statusKey: error.statusKey });
    }
    this.set({ ...IDLE, phase: 'verifying', listingId });
    this.closeStream = openEventStream(this.deps.api.listingEventsUrl(listingId), this.deps.openEvents, HANDSHAKE_EVENTS, {
      onEvent: (event) => this.apply(event),
      onDown: () => this.snapshot.phase === 'verifying' && this.set({ ...this.snapshot, statusKey: 'service.unavailable' }),
      onUp: () => this.snapshot.statusKey && this.set({ ...this.snapshot, statusKey: null }),
    });
  }

  dispose(): void {
    this.stop();
    this.listeners.clear();
  }

  private apply(event: HandshakeEvent): void {
    if (event.event === 'handshake.step') {
      const step = event.data;
      const steps = this.snapshot.steps.map((item, index) => (index === step.step - 1 ? step : item));
      const failure = step.result === 'fail' && step.reason ? { step: step.step, reason: step.reason } : this.snapshot.failure;
      return this.set({ ...this.snapshot, steps, failure });
    }
    this.stop();
    this.set({ ...this.snapshot, phase: event.data.listed ? 'listed' : 'failed', done: event.data, statusKey: null });
    if (event.data.listed) void this.deps.market.refresh();
  }

  private stop(): void {
    this.closeStream?.();
    this.closeStream = null;
  }

  private set(snapshot: ListingSnapshot): void {
    this.snapshot = snapshot;
    for (const listener of this.listeners) listener();
  }
}

export type ListingField = keyof ListingForm;

/**
 * 表单的即时提示（PRD 11.2 第 1 步「失败时即时提示，不发起网络请求」）：长度、岗位、https 链接、agent1q 前缀和长度。
 * bech32 校验和以服务端第 1 步为准。
 */
export function listingFieldErrors(form: ListingForm): ListingField[] {
  const errors: ListingField[] = [];
  const name = form.name.trim();
  const persona = form.persona.trim();
  const address = form.address.trim();
  if (!address.startsWith('agent1q') || address.length !== 65) errors.push('address');
  if (name.length < 1 || name.length > 24) errors.push('name');
  if (!ROLES.includes(form.role)) errors.push('role');
  if (persona.length < 10 || persona.length > 120) errors.push('persona');
  if ((form.author ?? '').trim().length > 32) errors.push('author');
  const link = (form.authorLink ?? '').trim();
  if (link && !/^https:\/\/[^\s/]+/.test(link)) errors.push('authorLink');
  return errors;
}
