import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { en } from './content/en.ts';
import { ja } from './content/ja.ts';
import { ko } from './content/ko.ts';
import { zh } from './content/zh.ts';
import { I18n, LANG_STORAGE_KEY, formatMoney, matchLanguage, translate } from './runtime.ts';
import type { Lang, LanguageEnv } from './runtime.ts';

function fakeEnv(browser: string | undefined, stored: string | null = null) {
  const items = new Map<string, string>(stored ? [[LANG_STORAGE_KEY, stored]] : []);
  const documentLang: Lang[] = [];
  const env: LanguageEnv = {
    browserLanguage: () => browser,
    storage: { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => void items.set(key, value) },
    setDocumentLang: (lang) => void documentLang.push(lang),
  };
  return { env, items, documentLang };
}

test('浏览器语言按前缀匹配，其他回退 en', () => {
  assert.equal(matchLanguage('zh-TW'), 'zh');
  assert.equal(matchLanguage('zh-CN'), 'zh');
  assert.equal(matchLanguage('ZH-hk'), 'zh');
  assert.equal(matchLanguage('ja-JP'), 'ja');
  assert.equal(matchLanguage('ko-KR'), 'ko');
  assert.equal(matchLanguage('en-GB'), 'en');
  assert.equal(matchLanguage('fr'), 'en');
  assert.equal(matchLanguage('pt-BR'), 'en');
  assert.equal(matchLanguage(undefined), 'en');
});

test('首次按浏览器语言选择并写入 document lang；手动选择优先于自动匹配', () => {
  const first = fakeEnv('zh-TW');
  assert.equal(new I18n(first.env).getLang(), 'zh');
  assert.deepEqual(first.documentLang, ['zh']);

  const manual = fakeEnv('ko-KR', 'ja');
  assert.equal(new I18n(manual.env).getLang(), 'ja', '存过的手动选择压过浏览器语言');
  assert.equal(new I18n(fakeEnv('ko-KR', 'fr').env).getLang(), 'ko', '存储里不是支持的语言时按浏览器语言');
});

test('切换语言只改 lang 属性并通知订阅者，不刷新页面', () => {
  const { env, items, documentLang } = fakeEnv('fr');
  const i18n = new I18n(env);
  let renders = 0;
  i18n.subscribe(() => (renders += 1));
  assert.equal(i18n.t('content.status.agent.undelivered'), 'Message not delivered');

  i18n.setLang('ko');
  assert.equal(i18n.getLang(), 'ko');
  assert.equal(items.get(LANG_STORAGE_KEY), 'ko');
  assert.deepEqual(documentLang, ['en', 'ko']);
  assert.equal(renders, 1);
  assert.equal(i18n.t('content.ledger.profitable'), '흑자');
  i18n.setLang('ko');
  assert.equal(renders, 1, '选同一种语言不重渲染');
  assert.equal(new I18n(env).getLang(), 'ko', '刷新后仍用手动选择');
});

test('t 只做 {name} 插值', () => {
  assert.equal(translate('zh', 'content.interview.firstWeek', { product: 'RelayPost' }), '如果你加入，第一周你会为 RelayPost 做什么？');
  assert.equal(translate('en', 'content.hints.advocate', { name: 'Mira', scale: 1.29 }), 'Mira is strong here, gain ×1.29');
  assert.equal(translate('ja', 'content.hints.chatsLeft'), 'このステージ残り {left}/3', '缺参数时保留占位');
});

test('金额在 4 种语言里都是 en-US 美元整数格式', () => {
  assert.equal(formatMoney(4000), '$4,000');
  assert.equal(formatMoney(10257.6), '$10,258');
  assert.equal(formatMoney(-1234), '-$1,234');
});

test('日文、韩文的盈利标记沿用「黑字账本」隐喻', () => {
  assert.deepEqual([ja.ledger.profitable, ja.ledger.notProfitable], ['黒字', '赤字']);
  assert.deepEqual([ko.ledger.profitable, ko.ledger.notProfitable], ['흑자', '적자']);
  assert.deepEqual([zh.ledger.profitable, zh.ledger.notProfitable], ['盈利', '未盈利']);
  assert.deepEqual([en.ledger.profitable, en.ledger.notProfitable], ['Profitable', 'Not yet']);
});

function flatten(tree: object, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    if (typeof value === 'string') out.set(prefix + key, value);
    else for (const [k, v] of flatten(value as object, `${prefix}${key}.`)) out.set(k, v);
  }
  return out;
}

test('四语内容字典键完全一致、没有空串，插值占位与英文一致', () => {
  const source = flatten(en);
  assert.ok(source.size > 180);
  for (const [lang, dict] of Object.entries({ zh, ja, ko })) {
    const flat = flatten(dict);
    assert.deepEqual([...flat.keys()].sort(), [...source.keys()].sort(), lang);
    for (const [key, text] of flat) {
      assert.ok(text.trim(), `${lang} ${key} 为空`);
      const params = (value: string) => [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
      assert.deepEqual(params(text), params(source.get(key)!), `${lang} ${key} 的插值占位`);
    }
  }
});

test('四语内容不出现内部规则版本号 v1~v5（Sweep BUG-05）', () => {
  for (const [lang, dict] of Object.entries({ zh, en, ja, ko })) {
    for (const [key, text] of flatten(dict)) assert.doesNotMatch(text, /\bv[1-5]/i, `${lang} ${key}`);
  }
});

test('4 个预设的中英文与 PRD 4.2 表格逐字一致', () => {
  const prd = readFileSync(new URL('../../../../PRD.md', import.meta.url), 'utf8');
  const section = prd.slice(prd.indexOf('### 4.2 一键试玩预设'), prd.indexOf('### 4.3'));
  const rows = section
    .split('\n')
    .filter((line) => line.startsWith('| ') && !line.startsWith('| 产品名称') && !line.startsWith('| ---'))
    .map((line) => line.slice(2, -2).split(' | '));
  assert.equal(rows.length, 4);
  const presets = [en.presets.relayPost, en.presets.vetBuddy, en.presets.beanPass, en.presets.locaQuest];
  const zhPresets = [zh.presets.relayPost, zh.presets.vetBuddy, zh.presets.beanPass, zh.presets.locaQuest];
  rows.forEach(([name, zhOneLiner, zhTarget, enOneLiner, enTarget], index) => {
    assert.deepEqual(zhPresets[index], { name, oneLiner: zhOneLiner, targetUsers: zhTarget });
    assert.deepEqual(presets[index], { name, oneLiner: enOneLiner, targetUsers: enTarget });
  });
  for (const dict of [ja, ko]) {
    assert.deepEqual(
      Object.values(dict.presets).map((preset) => preset.name),
      rows.map(([name]) => name),
      '产品名称在 4 种语言中保持英文原名',
    );
  }
});
