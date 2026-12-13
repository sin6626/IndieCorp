/**
 * 人才市场地址表（PRD 7.1，TS 3.6）：拉一次 `GET /api/market` 并缓存，给人才卡、员工详情和导出「团队变动」用。
 *
 * 编排服务不可达时状态为 unavailable、地址表为空：不影响本地开局，地址位置显示「—」；再调 `load()` 会重试。
 */

import { ApiError } from '../api/client.ts';
import type { Api } from '../api/client.ts';
import { profileUrl } from '../api/types.ts';
import type { MarketAgent } from '../api/types.ts';

export interface MarketListing extends MarketAgent {
  /** Agentverse 资料页。 */
  profileUrl: string;
}

export interface MarketSnapshot {
  status: 'idle' | 'loading' | 'ready' | 'unavailable';
  /** agentId → 地址与资料页，按服务端顺序。 */
  agents: Readonly<Record<string, MarketListing>>;
}

export class Market {
  private readonly api: Api;
  private loading: Promise<MarketSnapshot> | null = null;
  private snapshot: MarketSnapshot = { status: 'idle', agents: {} };
  private readonly listeners = new Set<() => void>();

  constructor(api: Api) {
    this.api = api;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): MarketSnapshot => this.snapshot;

  /** 成功后不再请求；正在加载时复用同一次请求；失败后再调用会重试。 */
  load(): Promise<MarketSnapshot> {
    if (this.snapshot.status === 'ready') return Promise.resolve(this.snapshot);
    this.loading ??= this.fetch().finally(() => {
      this.loading = null;
    });
    return this.loading;
  }

  private async fetch(): Promise<MarketSnapshot> {
    this.set({ status: 'loading', agents: {} });
    try {
      const { agents } = await this.api.market();
      this.set({ status: 'ready', agents: Object.fromEntries(agents.map((agent) => [agent.id, { ...agent, profileUrl: profileUrl(agent.address) }])) });
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      this.set({ status: 'unavailable', agents: {} });
    }
    return this.snapshot;
  }

  private set(snapshot: MarketSnapshot): void {
    this.snapshot = snapshot;
    for (const listener of this.listeners) listener();
  }
}
