/**
 * 多语言运行时（PRD 13，TS 4）：零依赖、类型安全的字典。
 *
 * - `content`（游戏内容，Main 维护）和 `ui`（界面文案，UI 维护）两个命名空间，键写成 `content.staff.atlas.role` 这样的路径。
 * - `en` 是源；其余语言用 `satisfies` 对齐，少一个键编译失败。
 * - 首次按浏览器语言前缀选语言，其他回退 `en`；玩家手动选择存起来并优先；切换只改 `document.documentElement.lang`，不刷新页面。
 * - 浏览器能力（语言、存储、改 lang）由 `createI18n` 的参数注入，node --test 不依赖浏览器全局对象。
 */

import { en as contentEn } from './content/en.ts';
import { ja as contentJa } from './content/ja.ts';
import { ko as contentKo } from './content/ko.ts';
import { zh as contentZh } from './content/zh.ts';
import { en as uiEn } from './ui/en.ts';
import { ja as uiJa } from './ui/ja.ts';
import { ko as uiKo } from './ui/ko.ts';
import { zh as uiZh } from './ui/zh.ts';

export type Lang = 'zh' | 'en' | 'ja' | 'ko';
export const LANGS: readonly Lang[] = ['zh', 'en', 'ja', 'ko'];
export const LANG_STORAGE_KEY = 'indiecorp.lang';

/** 源字典的结构，叶子放宽成 string：其余语言 `satisfies Messages<typeof en>`。 */
export type Messages<T> = { readonly [K in keyof T]: T[K] extends string ? string : Messages<T[K]> };

type Leaves<T, Prefix extends string> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Leaves<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

const DICTIONARIES = {
  en: { content: contentEn, ui: uiEn },
  zh: { content: contentZh, ui: uiZh },
  ja: { content: contentJa, ui: uiJa },
  ko: { content: contentKo, ui: uiKo },
};

export type MessageKey = Leaves<(typeof DICTIONARIES)['en'], ''>;

function flatten(tree: object, prefix = '', into = new Map<string, string>()): Map<string, string> {
  for (const [key, value] of Object.entries(tree)) {
    if (typeof value === 'string') into.set(prefix + key, value);
    else flatten(value as object, `${prefix}${key}.`, into);
  }
  return into;
}

const FLAT = Object.fromEntries(LANGS.map((lang) => [lang, flatten(DICTIONARIES[lang])])) as Record<Lang, Map<string, string>>;

/** 浏览器语言标签按前缀匹配：zh-TW → zh，ja-JP → ja，fr → en。 */
export function matchLanguage(tag: string | null | undefined): Lang {
  const prefix = (tag ?? '').toLowerCase().split('-')[0];
  return LANGS.find((lang) => lang === prefix) ?? 'en';
}

/** 只做 `{name}` 插值；缺翻译时用 en 文案（编译期已保证不会缺）。 */
export function translate(lang: Lang, key: MessageKey, params: Record<string, string | number> = {}): string {
  const template = FLAT[lang].get(key) ?? FLAT.en.get(key) ?? key;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match));
}

const MONEY = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

/** 金额在 4 种语言里都显示成 $4,000（PRD 13）。 */
export function formatMoney(value: number): string {
  return MONEY.format(value);
}

export interface LanguageEnv {
  /** 例如 navigator.language。 */
  browserLanguage(): string | undefined;
  storage: { getItem(key: string): string | null; setItem(key: string, value: string): void };
  /** 例如设置 document.documentElement.lang。 */
  setDocumentLang(lang: Lang): void;
}

export class I18n {
  private current: Lang;
  private readonly env: LanguageEnv;
  private readonly listeners = new Set<() => void>();

  constructor(env: LanguageEnv) {
    this.env = env;
    const chosen = env.storage.getItem(LANG_STORAGE_KEY);
    this.current = LANGS.find((lang) => lang === chosen) ?? matchLanguage(env.browserLanguage());
    env.setDocumentLang(this.current);
  }

  /** 给 useSyncExternalStore 用的稳定函数。 */
  getLang = (): Lang => this.current;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  t = (key: MessageKey, params?: Record<string, string | number>): string => translate(this.current, key, params);

  /** 顶栏切换语言：记住手动选择，改 lang 属性，通知订阅者重渲染；不刷新页面，对局和事件流不受影响。 */
  setLang(lang: Lang): void {
    this.env.storage.setItem(LANG_STORAGE_KEY, lang);
    if (lang === this.current) return;
    this.current = lang;
    this.env.setDocumentLang(lang);
    for (const listener of this.listeners) listener();
  }
}
