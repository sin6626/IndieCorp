/**
 * 人才市场地址表（PRD 7.1，TS 3.6）：拉一次 `GET /api/market` 并缓存，给人才卡、员工详情和导出「团队变动」用。
 *
 * 编排服务不可达时状态为 unavailable、地址表为空：不影响本地开局，地址位置显示「—」；再调 `load()` 会重试。
 * 外部 Agent 会上架、下架、改在线状态（PRD 11.3）：打开人才市场时调 `refresh()` 重拉；挂牌上架后 ListingFlow 会自动调。
 */

import { ApiError } from '../api/client.ts';
import type { Api } from '../api/client.ts';
import { profileUrl } from '../api/types.ts';
import type { MarketAgent } from '../api/types.ts';

/** 人才市场的一条，加上 Agentverse 资料页；外部 Agent 另有作者链接的域名（PRD 11.1：只显示域名）。 */
export type MarketListing = MarketAgent & {
  profileUrl: string;
  authorDomain: string | null;
};

/** 作者链接只显示域名；不是 https 链接或解析不了时为 null。 */
export function authorDomain(link: string | null): string | null {
  if (!link) return null;
  try {
    const url = new URL(link);
    return url.protocol === 'https:' ? url.hostname : null;
  } catch {
    return null;
  }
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
    return this.snapshot.status === 'ready' ? Promise.resolve(this.snapshot) : this.refresh();
  }

  /** 不管是否已加载都重拉一次，正在请求时复用同一次请求。已有列表时，刷新期间和刷新失败都保留旧列表，界面不闪空。 */
  refresh(): Promise<MarketSnapshot> {
    this.loading ??= this.fetch().finally(() => {
      this.loading = null;
    });
    return this.loading;
  }

  private async fetch(): Promise<MarketSnapshot> {
    const ready = this.snapshot.status === 'ready';
    if (!ready) this.set({ status: 'loading', agents: {} });
    try {
      const { agents } = await this.api.market();
      this.set({ status: 'ready', agents: Object.fromEntries(agents.map((agent) => [agent.id, { ...agent, profileUrl: profileUrl(agent.address), authorDomain: agent.official ? null : authorDomain(agent.authorLink) }])) });
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (!ready) this.set({ status: 'unavailable', agents: {} });
    }
    return this.snapshot;
  }

  private set(snapshot: MarketSnapshot): void {
    this.snapshot = snapshot;
    for (const listener of this.listeners) listener();
  }
}
