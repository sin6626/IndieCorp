/**
 * AI 文本的白名单 Markdown（PRD 8.7，R14）：只认粗体、列表、换行三种结构，其余字符原样作为纯文本节点。
 *
 * 链接、图片、HTML 标签、代码、标题一律不解析；`ui/RichText` 只渲染这里的节点，从不使用 dangerouslySetInnerHTML。
 */

export type InlineNode = { type: 'text'; text: string } | { type: 'bold'; text: string } | { type: 'break' };

export type BlockNode = { type: 'paragraph'; children: InlineNode[] } | { type: 'list'; ordered: boolean; items: InlineNode[][] };

const LIST_ITEM = /^\s*(?:([-*+])|\d+[.)])\s+(.*)$/;
const BOLD = /\*\*(.+?)\*\*/g;

export function parseRichText(text: string): BlockNode[] {
  const blocks: BlockNode[] = [];
  let paragraph: InlineNode[] | null = null;
  let list: Extract<BlockNode, { type: 'list' }> | null = null;

  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const item = LIST_ITEM.exec(line);
    if (item) {
      paragraph = null;
      const ordered = item[1] === undefined;
      if (!list || list.ordered !== ordered) {
        list = { type: 'list', ordered, items: [] };
        blocks.push(list);
      }
      list.items.push(inline(item[2] ?? ''));
    } else if (line.trim() === '') {
      paragraph = null;
      list = null;
    } else {
      list = null;
      if (paragraph) paragraph.push({ type: 'break' });
      else {
        paragraph = [];
        blocks.push({ type: 'paragraph', children: paragraph });
      }
      paragraph.push(...inline(line));
    }
  }
  return blocks;
}

function inline(line: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  let last = 0;
  for (const match of line.matchAll(BOLD)) {
    if (match.index > last) nodes.push({ type: 'text', text: line.slice(last, match.index) });
    nodes.push({ type: 'bold', text: match[1] ?? '' });
    last = match.index + match[0].length;
  }
  if (last < line.length) nodes.push({ type: 'text', text: line.slice(last) });
  return nodes;
}
