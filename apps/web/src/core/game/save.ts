/**
 * 存档（PRD 15）：每天日终把状态、种子、会话 ID、引擎版本、操作日志和全部 AI 文本条目写入注入的存储，只留 1 局。
 *
 * 恢复时用种子和操作日志重放引擎，并与存档里的状态逐字段比对；对不上或重放失败按存档损坏处理。
 */

import { ENGINE_VERSION, replay } from '@indiecorp/engine';
import type { GameState, LogEntry, Rules } from '@indiecorp/engine';

/** localStorage 满足这个接口；测试用 memoryStorage()。 */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface Idea {
  name: string;
  oneLiner: string;
  targetUsers: string;
}

/** 前端数据契约 2：每条 uAgent 文本的元数据。 */
export interface AiMeta {
  messageId: string;
  address: string;
  inferenceSource: string;
  latencyMs: number;
  ackAt: string | null;
  requestedAt: string;
  lang: 'zh' | 'en' | 'ja' | 'ko';
}

/** 一条 AI 请求在界面上的状态：生成中、已到达或生成失败。 */
export interface AiEntry {
  requestId: string;
  kind: string;
  agentId: string;
  day: number;
  status: 'pending' | 'arrived' | 'failed';
  text?: string;
  meta?: AiMeta;
  /** 失败原因的状态键，例如 agent.undelivered。 */
  statusKey?: string;
}

export interface SavedGame {
  state: GameState;
  idea: Idea;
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
  texts: AiEntry[];
}

export const SAVE_KEY = 'indiecorp.save';
/** 恢复失败的状态键，文案在 content 命名空间。 */
export type RestoreFailure = 'save.versionMismatch' | 'save.corrupt';
export type RestoreResult = { ok: true; game: SavedGame } | { ok: false; statusKey: RestoreFailure } | null;

/** 存档中断时「生成中」的条目恢复后显示「生成失败」和重试。 */
export const INTERRUPTED_KEY = 'agent.interrupted';

export function writeSave(storage: KeyValueStorage, game: SavedGame): void {
  const { state } = game;
  const file: SaveFile = { engineVersion: ENGINE_VERSION, seed: state.seed, rules: state.rules, sessionId: game.sessionId, log: state.log, state, idea: game.idea, texts: game.texts };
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
  if (JSON.stringify(state) !== JSON.stringify(file.state)) return { ok: false, statusKey: 'save.corrupt' };
  const texts = file.texts.map((entry): AiEntry => (entry.status === 'pending' ? { ...entry, status: 'failed', statusKey: INTERRUPTED_KEY } : entry));
  return { ok: true, game: { state, idea: file.idea, sessionId: file.sessionId, texts } };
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
