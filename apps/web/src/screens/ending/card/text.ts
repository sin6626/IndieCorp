/**
 * 战报卡的文字排版（纯函数，不碰 Canvas）：传入当前字体下的 `measure`，按宽度折行、缩字号、加省略号（UI 1.10）。
 * 拉丁文和韩文按空格断词，中文、日文按字断；句读跟在前一个字后面，不出现在行首。
 */

export type Measure = (text: string) => number;

const ELLIPSIS = '…';
// 一个汉字或假名（连同紧跟的句读、闭括号）、一段不含空格的其他文字、一段空白。
const TOKENS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー][、。，．・！？：；」』）》〉…ー]*|[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+|\s+/gu;

/** 放不下时截到放得下为止，末尾加省略号；`force` 时不管放不放得下都加（被截掉的是后面的行）。 */
export function ellipsize(text: string, maxWidth: number, measure: Measure, force = false): string {
  if (!force && measure(text) <= maxWidth) return text;
  const chars = Array.from(text);
  while (chars.length > 0 && measure(chars.join('').trimEnd() + ELLIPSIS) > maxWidth) chars.pop();
  return chars.join('').trimEnd() + ELLIPSIS;
}

/** 折成最多 `maxLines` 行；放不下时最后一行截断加省略号。单个词比一行还宽时按字拆开。 */
export function wrapText(text: string, maxWidth: number, measure: Measure, maxLines: number): string[] {
  const lines: string[] = [];
  let line = '';
  const push = () => {
    if (line.trim()) lines.push(line.trimEnd());
    line = '';
  };
  for (const token of text.trim().match(TOKENS) ?? []) {
    if (!line && /^\s+$/.test(token)) continue;
    if (measure((line + token).trimEnd()) <= maxWidth) {
      line += token;
      continue;
    }
    push();
    line = token.trimStart();
    // 一个词本身就比一行宽（长 URL、没有空格的长英文）：逐字拆到下一行。
    while (measure(line) > maxWidth) {
      const chars = Array.from(line);
      let cut = chars.length - 1;
      while (cut > 1 && measure(chars.slice(0, cut).join('')) > maxWidth) cut--;
      lines.push(chars.slice(0, cut).join(''));
      line = chars.slice(cut).join('');
    }
  }
  push();
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = ellipsize(kept[maxLines - 1]!, maxWidth, measure, true);
  return kept;
}

/** 从大到小试字号，返回第一个能一行放下的；都放不下时返回最小的（调用方再截断）。 */
export function fitSize(text: string, maxWidth: number, measureAt: (size: number) => Measure, sizes: readonly number[]): number {
  return sizes.find((size) => measureAt(size)(text) <= maxWidth) ?? sizes[sizes.length - 1]!;
}
