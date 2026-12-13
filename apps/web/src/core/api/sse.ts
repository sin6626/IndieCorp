/**
 * 对局事件流（TS 3.6）。
 *
 * 断线时原生 EventSource 按 WHATWG 规范自动重连并带上 `Last-Event-ID` 请求头，服务端只补发之后的事件。
 * 只有连接被判定为彻底关闭（例如部署切换时代理返回非 200）时，这里隔几秒新建一条连接；新连接没有
 * `Last-Event-ID`，服务端会补发整个缓存，重复的事件由会话层按请求是否已了结丢弃。
 */

import { EVENT_NAMES, HANDSHAKE_EVENT_NAMES, parseHandshakeEvent, parseServerEvent } from './types.ts';
import type { HandshakeEvent, ServerEvent } from './types.ts';

/** 浏览器的 EventSource 和 Node 24 `--experimental-eventsource` 的全局 EventSource 都满足它。 */
export interface EventSourceLike {
  readonly readyState: number;
  addEventListener(type: string, listener: (event: MessageEvent) => void): void;
  close(): void;
}
export type OpenEventSource = (url: string) => EventSourceLike;

/** 页面生命周期：`pagehide` 时回调 false，从往返缓存（bfcache）恢复的 `pageshow` 时回调 true。 */
export interface PageLifecycle {
  subscribe(listener: (shown: boolean) => void): () => void;
}

/** 一条事件流认哪些事件名、怎么解析：对局事件流和挂牌握手事件流各一个。 */
export interface StreamProtocol<T> {
  names: readonly string[];
  parse(name: string, data: unknown, id: number | null): T | null;
}
export const SESSION_EVENTS: StreamProtocol<ServerEvent> = { names: EVENT_NAMES, parse: parseServerEvent };
export const HANDSHAKE_EVENTS: StreamProtocol<HandshakeEvent> = { names: HANDSHAKE_EVENT_NAMES, parse: parseHandshakeEvent };

export interface StreamHandlers<T = ServerEvent> {
  onEvent(event: T): void;
  /** 连接断开（重连中或已关闭）。 */
  onDown(): void;
  onUp(): void;
}

const CLOSED = 2;
export const REOPEN_DELAY_MS = 5000;

/** 返回关闭函数。 */
export function openEventStream<T>(url: string, open: OpenEventSource, protocol: StreamProtocol<T>, handlers: StreamHandlers<T>): () => void {
  let source: EventSourceLike;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  const connect = () => {
    source = open(url);
    source.addEventListener('open', () => handlers.onUp());
    source.addEventListener('error', () => {
      handlers.onDown();
      if (source.readyState !== CLOSED || stopped) return;
      source.close();
      timer = setTimeout(connect, REOPEN_DELAY_MS);
    });
    for (const name of protocol.names) {
      source.addEventListener(name, (message) => {
        let data: unknown;
        try {
          data = JSON.parse(message.data);
        } catch {
          return;
        }
        // lastEventId 是连接级的缓冲区，不带 id 的 system.status 会沿用上一条的 id，所以这里不读它。
        const event = protocol.parse(name, data, name === 'system.status' ? null : Number(message.lastEventId));
        if (event) handlers.onEvent(event);
      });
    }
  };

  connect();
  return () => {
    stopped = true;
    clearTimeout(timer);
    source.close();
  };
}

/**
 * 离开页面（`pagehide`）时关掉底层连接：进了往返缓存的页面不再占着 Chrome 同源 6 条连接的名额。
 * 从往返缓存恢复时用同一组监听器重新连上；新连接没有 Last-Event-ID，服务端补发缓存，会话层丢弃已了结的请求。
 */
export function closeOnPageHide(open: OpenEventSource, page: PageLifecycle): OpenEventSource {
  return (url) => {
    const listeners: [string, (event: MessageEvent) => void][] = [];
    let source = open(url);
    const stop = page.subscribe((shown) => {
      if (!shown) source.close();
      else if (source.readyState === CLOSED) {
        source = open(url);
        for (const [type, listener] of listeners) source.addEventListener(type, listener);
      }
    });
    return {
      get readyState() {
        return source.readyState;
      },
      addEventListener(type, listener) {
        listeners.push([type, listener]);
        source.addEventListener(type, listener);
      },
      close() {
        stop();
        source.close();
      },
    };
  };
}
