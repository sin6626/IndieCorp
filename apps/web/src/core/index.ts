import { I18n } from '../i18n/runtime.ts';
import type { Scheduler, VisibilitySource } from './game/controller.ts';
import type { KeyValueStorage } from './game/save.ts';

declare global {
  interface ImportMetaEnv {
    readonly VITE_API_BASE?: string;
  }
}

export interface CoreRuntime {
  apiBase: string;
  debug: boolean;
  /** 控制器唯一的定时器和时间来源。 */
  scheduler: Scheduler;
  /** 页面隐藏按面板暂停处理，回到前台自动恢复。 */
  visibility: VisibilitySource;
  /** 存档只留 1 局。 */
  storage: KeyValueStorage;
  /** 多语言：按浏览器语言自动选择，手动选择优先，切换时改 html lang 不刷新页面。 */
  i18n: I18n;
}

/** 唯一读取浏览器全局对象的地方：core 的其余模块只通过这里注入的对象访问它们。 */
export function bootstrap(): CoreRuntime {
  return {
    apiBase: import.meta.env.VITE_API_BASE ?? '',
    debug: import.meta.env.DEV,
    scheduler: {
      now: () => Date.now(),
      setInterval: (callback, ms) => window.setInterval(callback, ms),
      clearInterval: (handle) => window.clearInterval(handle as number),
    },
    visibility: {
      hidden: () => document.hidden,
      subscribe(listener) {
        const onChange = () => listener(document.hidden);
        document.addEventListener('visibilitychange', onChange);
        return () => document.removeEventListener('visibilitychange', onChange);
      },
    },
    storage: window.localStorage,
    i18n: new I18n({
      browserLanguage: () => navigator.language,
      storage: window.localStorage,
      setDocumentLang: (lang) => {
        document.documentElement.lang = lang;
      },
    }),
  };
}

export { DECISION_RESUME_DELAY_MS, GameController } from './game/controller.ts';
export type { ControllerDeps, GameSetup, GameSnapshot, Scheduler, VisibilitySource } from './game/controller.ts';
export type { ClockSnapshot, Speed } from './game/clock.ts';
export { INTERRUPTED_KEY, clearSave, loadFromLog, readSave } from './game/save.ts';
export type { AiEntry, AiMeta, Idea, KeyValueStorage, RestoreFailure, RestoreResult } from './game/save.ts';
export { useGame } from './game/useGame.ts';
export { I18n, LANGS, formatMoney, matchLanguage, translate } from '../i18n/runtime.ts';
export type { Lang, MessageKey } from '../i18n/runtime.ts';
