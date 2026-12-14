import assert from 'node:assert/strict';
import test from 'node:test';
import { ellipsize, fitSize, wrapText } from './text.ts';

// 假字体：中日韩一个字 20，其余一个字符 10。
const measure = (text: string) => Array.from(text).reduce((sum, ch) => sum + (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}、。]/u.test(ch) ? 20 : 10), 0);

test('拉丁文按词折行，超出行数时最后一行加省略号', () => {
  assert.deepEqual(wrapText('An unusually long product name', 130, measure, 3), ['An unusually', 'long product', 'name']);
  assert.deepEqual(wrapText('An unusually long product name', 130, measure, 2), ['An unusually', 'long product…']);
});

test('中日文按字折行，句读不出现在行首', () => {
  assert.deepEqual(wrapText('一二三四五六七八', 60, measure, 3), ['一二三', '四五六', '七八']);
  assert.deepEqual(wrapText('一二三四五六七八', 60, measure, 2), ['一二三', '四五…']);
  assert.deepEqual(wrapText('你好。世界', 40, measure, 3), ['你', '好。', '世界']);
});

test('韩文按空格断词；没有空格的长词按字拆开', () => {
  assert.deepEqual(wrapText('인디 개발자를 위한', 140, measure, 3), ['인디 개발자를', '위한']);
  assert.deepEqual(wrapText('abcdefghij', 50, measure, 3), ['abcde', 'fghij']);
});

test('ellipsize 放得下原样返回，放不下截断加省略号；fitSize 取第一个放得下的字号', () => {
  assert.equal(ellipsize('RelayPost', 90, measure), 'RelayPost');
  assert.equal(ellipsize('RelayPost', 60, measure), 'Relay…');
  const at = (size: number) => (text: string) => (measure(text) * size) / 10;
  assert.equal(fitSize('RelayPost', 400, at, [48, 40, 32]), 40);
  assert.equal(fitSize('RelayPost', 100, at, [48, 40, 32]), 32);
});
