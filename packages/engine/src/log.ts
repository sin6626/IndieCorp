import { createGame, step } from './game.ts';
import { EngineError } from './types.ts';
import type { GameState, LogEntry, Rules } from './types.ts';

/**
 * 用种子和操作日志重建对局。每条日志的序号和日期必须与重放进度一致；
 * 任何一条违反引擎规则（例如同一阶段第 4 条私聊已答复）时抛出 `EngineError`。
 */
export function replay(seed: number, log: readonly LogEntry[], rules: Rules): GameState {
  const game = createGame(seed, rules);
  log.forEach((entry, index) => {
    if (entry.seq !== index || entry.day !== game.day) {
      throw new EngineError('logOrder', `log[${index}] 的序号 ${entry.seq}、日期 D${entry.day} 与重放进度（序号 ${index}、D${game.day}）不符`);
    }
    try {
      step(game, entry);
    } catch (error) {
      if (error instanceof EngineError) throw new EngineError(error.code, `log[${index}]：${error.message}`);
      throw error;
    }
  });
  return game;
}
