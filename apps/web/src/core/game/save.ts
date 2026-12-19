/**
 * 存档（PRD 15）：每天日终把状态、种子、会话 ID、引擎版本、操作日志和全部 AI 文本条目写入注入的存储，只留 1 局。
 *
 * 恢复时用种子和操作日志重放引擎，并与存档里的状态逐字段比对；对不上或重放失败按存档损坏处理。
 */

import { ENGINE_VERSION, replay } from '@indiecorp/engine';
import type { GameState, LogEntry, Rules } from '@indiecorp/engine';
import { isIdea, isRecord } from '../api/types.ts';
import type { AiMeta, Asset, Idea, RequestKind, RequestPayload, StatusKey } from '../api/types.ts';

export type { AiMeta, Idea } from '../api/types.ts';

/** localStorage 满足这个接口；浏览器里经 safeStorage() 包一层，测试用 memoryStorage()。 */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * 界面上的一个 AI 位置：生成中、已到达或生成失败。
 *
 * `id` 是位置本身（如 `stance:7:A`、`asset:7`、`chat:2`），重试沿用同一个 id、换新的 `requestId`。
 */
export interface AiEntry {
  id: string;
  kind: RequestKind | 'chat_note';
  agentId: string;
  day: number;
  status: 'pending' | 'arrived' | 'failed';
  /** 请求的专有字段，重试时原样重发；`chat_note` 没有。 */
  request?: RequestPayload;
  /** 服务端最近一次请求的 id。 */
  requestId?: string;
  /** 「思考中 · Ns」从这里算：先记本地发出时间，`request.accepted` 到达后换成服务端时间。 */
  requestedAt?: string;
  /** 收到 uAgent 回执，界面显示「已送达」。 */
  ackAt?: string;
  text?: string;
  meta?: AiMeta;
  asset?: Asset | null;
  structureIncomplete?: boolean;
  statusKey?: StatusKey;
  /** v2：外部开发者的 Agent 写的（界面标「内容由外部开发者的 Agent 生成」） */
  external?: boolean;
  /** v2 失联位（PRD 11.4）：已经「重试一次」过 */
  retried?: boolean;
  /** v2 失联位：CEO 选了「跳过」，该选项保留原倡议者和倡议系数 */
  skipped?: boolean;
}

export interface SavedGame {
  state: GameState;
  idea: Idea;
  /** 开局时间（ISO 8601），导出封面的「开局日期」。 */
  startedAt: string;
  sessionId: string | null;
  texts: AiEntry[];
}

interface SaveFile {
  engineVersion: string;
  seed: number;
  rules: Rules;
  sessionId: string | null;
  log: LogEntry[];
  state: GameState;
  idea: Idea;
  startedAt: string;
  texts: AiEntry[];
}

export const SAVE_KEY = 'indiecorp.save';
/** 恢复失败的状态键，文案在 content 命名空间。 */
export type RestoreFailure = 'save.versionMismatch' | 'save.corrupt';
export type RestoreResult = { ok: true; game: SavedGame } | { ok: false; statusKey: RestoreFailure } | null;

/** 存档中断时「生成中」的条目恢复后显示「生成失败」和重试。 */
export const INTERRUPTED_KEY: StatusKey = 'agent.interrupted';

export function writeSave(storage: KeyValueStorage, game: SavedGame): void {
  const { state } = game;
  const file: SaveFile = { engineVersion: ENGINE_VERSION, seed: state.seed, rules: state.rules, sessionId: game.sessionId, log: state.log, state, idea: game.idea, startedAt: game.startedAt, texts: game.texts };
  storage.setItem(SAVE_KEY, JSON.stringify(file));
}

/** 没有存档时返回 null。 */
export function readSave(storage: KeyValueStorage): RestoreResult {
  const raw = storage.getItem(SAVE_KEY);
  if (raw === null) return null;
  let file: SaveFile;
  let state: GameState;
  try {
    file = JSON.parse(raw) as SaveFile;
    if (file.engineVersion !== ENGINE_VERSION) return { ok: false, statusKey: 'save.versionMismatch' };
    state = replay(file.seed, file.log, file.rules);
  } catch {
    return { ok: false, statusKey: 'save.corrupt' };
  }
  if (JSON.stringify(state) !== JSON.stringify(file.state) || !isSaveExtras(file)) return { ok: false, statusKey: 'save.corrupt' };
  const texts = file.texts.map((entry): AiEntry => (entry.status === 'pending' ? { ...entry, status: 'failed', statusKey: INTERRUPTED_KEY } : entry));
  return { ok: true, game: { state, idea: file.idea, sessionId: file.sessionId, startedAt: file.startedAt, texts } };
}

const STATUSES: readonly unknown[] = ['pending', 'arrived', 'failed'];

/** 引擎状态之外的字段：手改或截断的存档在这里判为损坏，而不是恢复时才崩。 */
function isSaveExtras(file: SaveFile): boolean {
  const entryValid = (entry: unknown) =>
    isRecord(entry) && typeof entry.id === 'string' && typeof entry.kind === 'string' && typeof entry.agentId === 'string' && typeof entry.day === 'number' && STATUSES.includes(entry.status);
  return isIdea(file.idea) && typeof file.startedAt === 'string' && (file.sessionId === null || typeof file.sessionId === 'string') && Array.isArray(file.texts) && file.texts.every(entryValid);
}

export function clearSave(storage: KeyValueStorage): void {
  storage.removeItem(SAVE_KEY);
}

/** 只在开发环境使用：按种子和操作日志直接重建对局，给 UI 自查和 Sweep 复现指定结局。 */
export function loadFromLog(seed: number, log: readonly LogEntry[], rules: Rules): GameState {
  return replay(seed, log, rules);
}

export function memoryStorage(): KeyValueStorage & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

/**
 * 浏览器存储的安全包装，全应用共用一个。嵌在跨站框里、浏览器拦截第三方存储时，读 `window.localStorage` 就抛 SecurityError；
 * 写满时 setItem 抛 QuotaExceededError。拿不到存储或某次调用抛错时改用内存：这一页照常能玩，刷新后不保留。
 * 没写进浏览器的值留在内存里，读的时候优先，读到的总是最新的。
 */
export function safeStorage(open: () => KeyValueStorage): KeyValueStorage {
  const unsaved = memoryStorage();
  const browser = (() => {
    try {
      return open();
    } catch {
      return null;
    }
  })();
  const attempt = <T>(call: (storage: KeyValueStorage) => T): { ok: true; value: T } | { ok: false } => {
    if (!browser) return { ok: false };
    try {
      return { ok: true, value: call(browser) };
    } catch {
      return { ok: false };
    }
  };
  return {
    getItem(key) {
      if (unsaved.items.has(key)) return unsaved.getItem(key);
      const read = attempt((storage) => storage.getItem(key));
      return read.ok ? read.value : null;
    },
    setItem(key, value) {
      if (attempt((storage) => storage.setItem(key, value)).ok) unsaved.removeItem(key);
      else unsaved.setItem(key, value);
    },
    removeItem(key) {
      unsaved.removeItem(key);
      attempt((storage) => storage.removeItem(key));
    },
  };
}
