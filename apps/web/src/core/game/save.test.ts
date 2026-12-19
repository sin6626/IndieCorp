import assert from 'node:assert/strict';
import test from 'node:test';
import { ENGINE_VERSION, replay } from '@indiecorp/engine';
import { GameController } from './controller.ts';
import { I18n, LANG_STORAGE_KEY } from '../../i18n/runtime.ts';
import { INTERRUPTED_KEY, SAVE_KEY, clearSave, loadFromLog, memoryStorage, readSave, safeStorage, writeSave } from './save.ts';
import type { KeyValueStorage } from './save.ts';
import { FakeScheduler, IDEA, newGame } from './testing.ts';

function playDays(controller: GameController, scheduler: FakeScheduler, days: number): void {
  while (controller.getSnapshot().state.history.length < days) {
    const { decision } = controller.getSnapshot();
    if (decision) controller.act({ type: decision.source.kind === 'fixed' ? 'decide' : 'decideCrisis', option: 'B' });
    scheduler.advance(100);
  }
}

test('每天日终存档；恢复后引擎状态逐字段相等，生成中条目改为生成失败', () => {
  const storage = memoryStorage();
  const { controller, scheduler } = newGame({ storage });
  controller.upsertText({ id: 'stance:1:A', kind: 'stance', agentId: 'mira', day: 1, status: 'pending' });
  controller.upsertText({ id: 'stance:1:A', kind: 'stance', agentId: 'mira', day: 1, status: 'arrived', text: '立场' });
  controller.upsertText({ id: 'asset:1', kind: 'asset', agentId: 'blaze', day: 1, status: 'pending' });
  playDays(controller, scheduler, 5);
  const live = controller.getSnapshot();

  const restored = readSave(storage);
  assert.ok(restored?.ok);
  assert.deepEqual(restored.game.state, live.state);
  assert.deepEqual(restored.game.state, replay(live.state.seed, live.state.log, live.state.rules));
  assert.deepEqual(restored.game.idea, IDEA);
  assert.equal(restored.game.sessionId, 'session-1');
  assert.deepEqual(
    restored.game.texts.map((entry) => [entry.id, entry.status, entry.statusKey]),
    [
      ['stance:1:A', 'arrived', undefined],
      ['asset:1', 'failed', INTERRUPTED_KEY],
    ],
  );
  assert.equal(restored.game.startedAt, live.startedAt);

  const stored = JSON.parse(storage.items.get(SAVE_KEY)!);
  assert.deepEqual(Object.keys(stored).sort(), ['engineVersion', 'idea', 'log', 'rules', 'seed', 'sessionId', 'startedAt', 'state', 'texts']);
  assert.equal(stored.engineVersion, ENGINE_VERSION);
});

test('恢复出的控制器能接着打，存档只留最近一次日终', () => {
  const storage = memoryStorage();
  const first = newGame({ storage });
  playDays(first.controller, first.scheduler, 3);
  first.controller.dispose();

  const saved = readSave(storage);
  assert.ok(saved?.ok);
  const scheduler = new FakeScheduler();
  const resumed = new GameController(saved.game, { scheduler, storage });
  assert.deepEqual(resumed.getSnapshot().state, saved.game.state);
  playDays(resumed, scheduler, 6);
  const again = readSave(storage);
  assert.ok(again?.ok && again.game.state.history.length === 6);
  assert.equal(storage.items.size, 1);
});

test('引擎版本不一致时拒绝恢复；存档被改动或损坏时也拒绝', () => {
  const storage = memoryStorage();
  const { controller, scheduler } = newGame({ storage });
  playDays(controller, scheduler, 2);
  const original = storage.items.get(SAVE_KEY)!;
  const rewrite = (change: (file: { engineVersion: string; state: { cash: number }; log: unknown[]; texts: unknown; idea: unknown }) => void) => {
    const file = JSON.parse(original);
    change(file);
    storage.setItem(SAVE_KEY, JSON.stringify(file));
    return readSave(storage);
  };

  assert.deepEqual(rewrite((file) => (file.engineVersion = '0.0.1')), { ok: false, statusKey: 'save.versionMismatch' });
  assert.deepEqual(rewrite((file) => (file.state.cash += 1)), { ok: false, statusKey: 'save.corrupt' });
  assert.deepEqual(rewrite((file) => file.log.pop()), { ok: false, statusKey: 'save.corrupt' });
  assert.deepEqual(rewrite((file) => (file.texts = 'oops')), { ok: false, statusKey: 'save.corrupt' });
  assert.deepEqual(rewrite((file) => (file.texts = [{ id: 'asset:1' }])), { ok: false, statusKey: 'save.corrupt' });
  assert.deepEqual(rewrite((file) => (file.idea = { name: 'X' })), { ok: false, statusKey: 'save.corrupt' });
  assert.deepEqual(rewrite((file) => (file.idea = null)), { ok: false, statusKey: 'save.corrupt' });
  storage.setItem(SAVE_KEY, '{not json');
  assert.deepEqual(readSave(storage), { ok: false, statusKey: 'save.corrupt' });
  clearSave(storage);
  assert.equal(readSave(storage), null);
});

test('loadFromLog 按种子和操作日志复现对局', () => {
  const { controller, scheduler } = newGame();
  playDays(controller, scheduler, 30);
  const { state } = controller.getSnapshot();
  const rebuilt = loadFromLog(state.seed, state.log, state.rules);
  assert.deepEqual(rebuilt, state);
  assert.ok(rebuilt.ending);
  writeSave(memoryStorage(), { state: rebuilt, idea: IDEA, startedAt: '2026-12-14T13:00:00.000Z', sessionId: null, texts: [] });
});

test('对局结束后到达的资产就地补写存档', () => {
  const storage = memoryStorage();
  const { controller, scheduler } = newGame({ storage });
  playDays(controller, scheduler, 30);
  assert.equal(controller.getSnapshot().state.phase, 'over');
  controller.upsertText({ id: 'asset:28', kind: 'asset', agentId: 'blaze', day: 28, status: 'arrived', text: '终局公告' });
  const saved = readSave(storage);
  assert.ok(saved?.ok);
  assert.deepEqual(saved.game.texts.at(-1), { id: 'asset:28', kind: 'asset', agentId: 'blaze', day: 28, status: 'arrived', text: '终局公告' });
});

const denied = new DOMException("Failed to read the 'localStorage' property from 'Window': Access is denied for this document.", 'SecurityError');

/** 拒绝写入的 localStorage；`readable` 时原来存着的值照常读得出（写满），否则读也拒绝（被拦截）。 */
function refusing(error: DOMException, readable: boolean) {
  const kept = memoryStorage();
  const fail = (): never => {
    throw error;
  };
  return { kept, getItem: (key: string) => (readable ? kept.getItem(key) : fail()), setItem: fail, removeItem: fail };
}

const i18n = (storage: KeyValueStorage) => new I18n({ browserLanguage: () => 'en-US', storage, setDocumentLang: () => {} });

test('嵌在跨站框里读不到 localStorage（取值器抛 SecurityError、方法抛错或拿到 null）：存档、读档、清档和语言偏好都改用内存，不抛错', () => {
  const cases = [
    safeStorage(() => {
      throw denied;
    }),
    safeStorage(() => refusing(denied, false)),
    safeStorage(() => null as unknown as Storage),
  ];
  for (const storage of cases) {
    const { controller, scheduler } = newGame({ storage });
    playDays(controller, scheduler, 2);
    const saved = readSave(storage);
    assert.ok(saved?.ok, '这一页里能读回刚存的档');
    assert.deepEqual(saved.game.state, controller.getSnapshot().state);
    clearSave(storage);
    assert.equal(readSave(storage), null);
    controller.dispose();

    i18n(storage).setLang('ja');
    assert.equal(i18n(storage).getLang(), 'ja', '手动选的语言在这一页里记得住');
  }
});

test('localStorage 写满（setItem 抛 QuotaExceededError）：没写进去的值留在内存里、读到最新的，原来存着的照常读', () => {
  const browser = refusing(new DOMException('The quota has been exceeded.', 'QuotaExceededError'), true);
  browser.kept.setItem(LANG_STORAGE_KEY, 'ko');
  const storage = safeStorage(() => browser);
  assert.equal(i18n(storage).getLang(), 'ko');

  const { controller, scheduler } = newGame({ storage });
  playDays(controller, scheduler, 2);
  const saved = readSave(storage);
  assert.ok(saved?.ok);
  assert.deepEqual(saved.game.state, controller.getSnapshot().state);
  controller.dispose();
});
