import assert from 'node:assert/strict';
import test from 'node:test';
import { dayX, toPath, valueY } from './path.ts';

test('toPath 把单位坐标翻转成屏幕坐标，第一个点用 M，其余用 L', () => {
  assert.equal(toPath([[0, 0], [0.5, 1], [1, 0.25]], 200, 100), 'M0 100L100 0L200 75');
  assert.equal(toPath([], 200, 100), '');
});

test('第 1 天在最左、第 30 天在最右；区间退化时放中线', () => {
  assert.equal(dayX(1), 0);
  assert.equal(dayX(30), 1);
  assert.equal(valueY(1500, [0, 3000]), 0.5);
  assert.equal(valueY(42, [42, 42]), 0.5);
});
