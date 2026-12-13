import assert from 'node:assert/strict';
import test from 'node:test';
import { parseRichText } from './markdown.ts';

test('HTML、链接和图片原样作为纯文本节点', () => {
  assert.deepEqual(parseRichText('<script>alert(1)</script>'), [{ type: 'paragraph', children: [{ type: 'text', text: '<script>alert(1)</script>' }] }]);
  assert.deepEqual(parseRichText('看 [链接](x) 和 ![图](x)'), [{ type: 'paragraph', children: [{ type: 'text', text: '看 [链接](x) 和 ![图](x)' }] }]);
  assert.deepEqual(parseRichText('<img src=x onerror=alert(1)>**粗**'), [
    { type: 'paragraph', children: [{ type: 'text', text: '<img src=x onerror=alert(1)>' }, { type: 'bold', text: '粗' }] },
  ]);
});

test('粗体、列表和换行正确解析', () => {
  const text = '我支持 **死磕细分人群**，反对广撒网。\n第二行\n\n- 先访谈 10 个用户\n- **周五**前上线\n1. 第一步\n2) 第二步\n\n收尾';
  assert.deepEqual(parseRichText(text), [
    {
      type: 'paragraph',
      children: [{ type: 'text', text: '我支持 ' }, { type: 'bold', text: '死磕细分人群' }, { type: 'text', text: '，反对广撒网。' }, { type: 'break' }, { type: 'text', text: '第二行' }],
    },
    { type: 'list', ordered: false, items: [[{ type: 'text', text: '先访谈 10 个用户' }], [{ type: 'bold', text: '周五' }, { type: 'text', text: '前上线' }]] },
    { type: 'list', ordered: true, items: [[{ type: 'text', text: '第一步' }], [{ type: 'text', text: '第二步' }]] },
    { type: 'paragraph', children: [{ type: 'text', text: '收尾' }] },
  ]);
  assert.deepEqual(parseRichText('**没闭合的粗体'), [{ type: 'paragraph', children: [{ type: 'text', text: '**没闭合的粗体' }] }]);
});
