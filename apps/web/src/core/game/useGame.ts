import { useSyncExternalStore } from 'react';
import type { GameController, GameSnapshot } from './controller.ts';

/** React 绑定：快照只在控制器状态变化时换引用。进度条另读 controller.clock.progress()。 */
export function useGame(controller: GameController): GameSnapshot {
  return useSyncExternalStore(controller.subscribe, controller.getSnapshot);
}

/** 会话（系统状态）和面试流程同样是 subscribe + getSnapshot 的仓库，用这个接进 React。 */
export function useStore<T>(store: { subscribe(listener: () => void): () => void; getSnapshot(): T }): T {
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}
