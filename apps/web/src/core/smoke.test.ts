import assert from 'node:assert/strict';
import test from 'node:test';
import { ENGINE_VERSION } from '@indiecorp/engine';
import { bootstrap } from './index.ts';

test('工作区引擎包经符号链接以 .ts 源码导入', () => {
  assert.equal(typeof ENGINE_VERSION, 'string');
});

test('带 .ts 后缀的相对导入能在 Node 中加载', () => {
  assert.equal(typeof bootstrap, 'function');
});
