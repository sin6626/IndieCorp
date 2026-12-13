import { useSyncExternalStore } from 'react';
import type { GameController, GameSnapshot } from './controller.ts';

/** React 绑定：快照只在控制器状态变化时换引用。进度条另读 controller.clock.progress()。 */
export function useGame(controller: GameController): GameSnapshot {
  return useSyncExternalStore(controller.subscribe, controller.getSnapshot);
}
