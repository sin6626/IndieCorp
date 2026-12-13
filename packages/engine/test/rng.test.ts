import assert from 'node:assert/strict';
import test from 'node:test';
import { mulberry32 } from '../src/rng.ts';

/** N05 的 Python mulberry32 必须逐位得到同样的值。 */
const EXPECTED: Record<number, number[]> = {
  0: [0.26642920868471265, 0.0003297457005828619, 0.2232720274478197, 0.1462021479383111, 0.46732782293111086],
  1: [0.6270739405881613, 0.002735721180215478, 0.5274470399599522, 0.9810509674716741, 0.9683778982143849],
  2918374: [0.494576996890828, 0.814041861332953, 0.962026723427698, 0.7480195306707174, 0.598232583142817],
};

test('mulberry32 对种子 0、1、2918374 的前 5 个输出', () => {
  for (const [seed, expected] of Object.entries(EXPECTED)) {
    let state = Number(seed);
    const values = expected.map(() => {
      const { value, next } = mulberry32(state);
      state = next;
      return value;
    });
    assert.deepEqual(values, expected, `种子 ${seed}`);
  }
});

test('mulberry32 状态保持为 uint32，便于 JSON 存档', () => {
  let state = 0xffffffff;
  for (let i = 0; i < 1000; i++) {
    const { value, next } = mulberry32(state);
    assert.ok(value >= 0 && value < 1);
    assert.ok(Number.isInteger(next) && next >= 0 && next <= 0xffffffff);
    state = next;
  }
});
