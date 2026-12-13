import { parseRichText } from '../core/index.ts';
import type { InlineNode } from '../core/index.ts';
import { cx } from './cx.ts';

// AI 文本只渲染白名单节点（粗体、列表、换行、纯文本）。其余字符都是 React 文本节点，`<b>` 之类原样显示，从不注入 HTML。
export function RichText({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cx('flex flex-col gap-2', className)}>
      {parseRichText(text).map((block, i) => {
        if (block.type === 'paragraph') return <p key={i}>{inline(block.children)}</p>;
        const List = block.ordered ? 'ol' : 'ul';
        return (
          <List key={i} className={cx('flex flex-col gap-1 pl-5', block.ordered ? 'list-decimal' : 'list-disc')}>
            {block.items.map((item, j) => (
              <li key={j}>{inline(item)}</li>
            ))}
          </List>
        );
      })}
    </div>
  );
}

function inline(nodes: InlineNode[]) {
  return nodes.map((node, i) => {
    if (node.type === 'break') return <br key={i} />;
    if (node.type === 'bold') return <strong key={i} className="font-semibold text-ink-1">{node.text}</strong>;
    return node.text;
  });
}
