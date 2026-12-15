/** 只给 node --test 用的假时钟、假页面可见性和开局助手，应用代码不引用这个文件。 */

import { applyAction, createGame, derived } from '@indiecorp/engine';
import type { GameState, HireSpec, Rules, StaffId } from '@indiecorp/engine';
import { Api } from '../api/client.ts';
import type { EventSourceLike } from '../api/sse.ts';
import type { RequestBody } from '../api/types.ts';
import { GameController } from './controller.ts';
import type { ControllerDeps, Scheduler, VisibilitySource } from './controller.ts';
import { GameSession } from './session.ts';

/** 假时钟：手动推进时间，按顺序触发到期的定时器，并记录一共创建了几个定时器。 */
export class FakeScheduler implements Scheduler {
  time = 1_000_000;
  created = 0;
  private timers: { callback: () => void; ms: number; next: number }[] = [];

  now = (): number => this.time;

  setInterval = (callback: () => void, ms: number): unknown => {
    this.created += 1;
    const timer = { callback, ms, next: this.time + ms };
    this.timers.push(timer);
    return timer;
  };

  clearInterval = (handle: unknown): void => {
    this.timers = this.timers.filter((timer) => timer !== handle);
  };

  advance(ms: number): void {
    const end = this.time + ms;
    for (;;) {
      const timer = [...this.timers].sort((a, b) => a.next - b.next)[0];
      if (!timer || timer.next > end) break;
      this.time = timer.next;
      timer.next += timer.ms;
      timer.callback();
    }
    this.time = end;
  }
}

export class FakeVisibility implements VisibilitySource {
  private isHidden = false;
  private listeners = new Set<(hidden: boolean) => void>();
  hidden = (): boolean => this.isHidden;
  subscribe = (listener: (hidden: boolean) => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  set(hidden: boolean): void {
    this.isHidden = hidden;
    for (const listener of this.listeners) listener(hidden);
  }
}

export const IDEA = { name: 'RelayPost', oneLiner: 'Write one product update and post it everywhere.', targetUsers: 'indie developers' };

/** 外部员工测试用的合法 uAgent 地址（contracts/fixtures 里的外部 Agent）。 */
export const EXTERNAL = 'agent1qdl7rutl3dc62r55494qkp0353hxnx60fna30hs5qun0ah0ue8z9cwvtd7u';

export function newGame(extra: Partial<ControllerDeps> = {}, seed = 7, rules: Rules = 'v1', team: readonly (StaffId | HireSpec)[] = ['mira', 'blaze']) {
  const scheduler = new FakeScheduler();
  const visibility = new FakeVisibility();
  const controller = GameController.create({ seed, rules, sessionId: 'session-1', idea: IDEA, team }, { scheduler, visibility, ...extra });
  return { controller, scheduler, visibility };
}

/** 假 EventSource：测试直接推事件、断线。 */
export class FakeEventSource implements EventSourceLike {
  readyState = 1;
  closed = false;
  private readonly listeners = new Map<string, ((event: MessageEvent) => void)[]>();
  readonly url: string;

  constructor(url: string) {
    this.url = url;
  }

  addEventListener(type: string, listener: (event: MessageEvent) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close(): void {
    this.closed = true;
    this.readyState = 2;
  }

  emit(type: string, data: unknown = null, lastEventId = ''): void {
    for (const listener of this.listeners.get(type) ?? []) listener({ data: JSON.stringify(data), lastEventId } as MessageEvent);
  }
}

export const SESSION = {
  sessionId: 'session-1',
  seed: 3213665317,
  token: 'secret-token',
  expiresAt: '2026-12-14T16:00:00+00:00',
  limits: { requestsPerSession: 120, ipRequestsPerHour: 300, ipSessionsPerHour: 6 },
};

/** 假编排服务：签发会话、收请求（202 + 递增 requestId），用假 EventSource 推事件。 */
export class FakeServer {
  sessionCalls = 0;
  sessionDown = false;
  readonly requests: (RequestBody & { requestId: string })[] = [];
  readonly sources: FakeEventSource[] = [];

  fetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith('/api/session')) {
      this.sessionCalls += 1;
      if (this.sessionDown) throw new TypeError('fetch failed');
      return Response.json(SESSION);
    }
    const requestId = `req-${this.requests.length + 1}`;
    this.requests.push({ ...(JSON.parse(String(init?.body)) as RequestBody), requestId });
    return Response.json({ requestId }, { status: 202 });
  };

  openEvents = (url: string): FakeEventSource => {
    const source = new FakeEventSource(url);
    this.sources.push(source);
    return source;
  };

  session(): GameSession {
    return new GameSession({ api: new Api({ base: '', fetch: this.fetch }), openEvents: this.openEvents, randomSeed: () => 42 });
  }

  /** 按请求给出回复：文本到达或失败。 */
  reply(requestId: string, text = '回复', asset: unknown = null): void {
    this.text(requestId, text, asset, false);
  }

  /** 外部开发者的 Agent 回复：和编排服务一样标 `external: true`，推理来源记为 `external`。 */
  externalReply(requestId: string, text = '外部回复', asset: unknown = null): void {
    this.text(requestId, text, asset, true);
  }

  private text(requestId: string, text: string, asset: unknown, external: boolean): void {
    const request = this.requests.find((item) => item.requestId === requestId);
    const source = external ? { address: EXTERNAL, inferenceSource: 'external' } : { address: 'agent1qtest', inferenceSource: 'local-sim' };
    const meta = { messageId: 'm', ...source, latencyMs: 5, ackAt: null, requestedAt: '2026-12-14T13:00:00.000+00:00', lang: 'zh' };
    this.sources.at(-1)?.emit('agent.text', { requestId, kind: request?.kind, agentId: request?.agentId, text, meta, asset, structureIncomplete: false, ...(external ? { external } : {}) }, String(this.requests.length));
  }

  fail(requestId: string, statusKey = 'agent.undelivered'): void {
    this.sources.at(-1)?.emit('request.failed', { requestId, reason: statusKey === 'agent.unresponsive' ? 'timeout' : 'localSimFail', statusKey }, '9');
  }

  /** offline_retry 成功：外部员工又回应了。 */
  recover(requestId: string): void {
    const request = this.requests.find((item) => item.requestId === requestId);
    this.sources.at(-1)?.emit('agent.recovered', { requestId, agentId: request?.agentId, recoveredAt: '2026-12-14T13:00:00.000+00:00' }, String(this.requests.length));
  }
}

/** 等 fetch、Response.json 和随后的微任务都跑完。 */
export async function flush(): Promise<void> {
  for (let i = 0; i < 3; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

/** 按 v3 规则、种子 0 雇好团队，停在 D1 的决策卡上。 */
export function founded(team: readonly (string | { staffId: string; role: 'growth' })[]): GameState {
  let state = createGame(0, 'v3');
  for (const member of team) state = applyAction(state, { type: 'hire', ...(typeof member === 'string' ? { staffId: member } : member) });
  return state;
}

/**
 * 定价之前的现金告急：D1 反复解雇再雇外部员工，把现金花到跑道不超过 5 天，日终排定 D2 的现金告急。
 * 每次解雇心情最低的那个，留下的人心情不会被压到摊牌线。全部走引擎操作，日志合法，可以重放（决策卡、资产都要按日志重放）。
 */
export function earlyCrunch(): GameState {
  let state = applyAction(founded(['mira', 'blaze']), { type: 'decide', option: 'A' });
  for (let n = 0; derived(state).runwayDays! > 5; n++) {
    const victim = state.staff.reduce((low, employee) => (employee.mood < low.mood ? employee : low)).profile.id;
    state = applyAction(applyAction(state, { type: 'fire', staffId: victim }), { type: 'hire', staffId: `agent1qchurn${n}`, role: 'growth' });
  }
  return applyAction(state, { type: 'endDay' });
}
