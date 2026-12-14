/**
 * 战报卡与 7 张结局分享图的原生 Canvas 2D 绘制（UI 1.10、3.10、3.11）。两者共用同一套纸面、印章、发丝线和文字排版。
 *
 * 颜色和字体栈一律从根元素的 CSS 变量读（`@theme static` 的「黑字账本」Token 与 `:lang()` 字体栈），源码里不写色值。
 * 画布固定 1200×630，不乘设备像素比，导出的文件就是 1200×630。
 * 分享图在开发期生成后提交进 `public/og/`：在 Vite 页面里 `import('/src/screens/ending/card/render.ts')`，
 * 对 7 种结局各调一次 `renderOg(code)`，把 `toDataURL('image/png')` 存成 `public/og/<code>.png`。
 */

import type { EndingCode } from '@indiecorp/engine';
import { translate } from '../../../core/index.ts';
import { toPath } from '../../../ui/chart/path.ts';
import type { Point } from '../../../ui/chart/path.ts';
import { GRADE_TONE } from '../../leaderboard/parts.tsx';
import { ellipsize, fitSize, wrapText } from './text.ts';
import type { Measure } from './text.ts';

export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;
const M = 48;

const COLORS = ['paper-0', 'paper-1', 'paper-2', 'paper-3', 'ink-1', 'ink-2', 'ink-3', 'rule', 'rule-strong', 'accent', 'profit', 'loss', 'verified', 'verified-soft'] as const;
type Color = (typeof COLORS)[number];
export type Palette = Record<Color, string> & { sans: string; mono: string };

/** 读当前页面的 Token。字体栈跟着 `<html lang>` 走，所以中日韩用各自的系统字体。 */
export function readPalette(root: HTMLElement = document.documentElement): Palette {
  const style = getComputedStyle(root);
  const read = (name: string) => style.getPropertyValue(name).trim();
  const colors = Object.fromEntries(COLORS.map((name) => [name, read(`--color-${name}`)])) as Record<Color, string>;
  return { ...colors, sans: read('--font-sans'), mono: read('--font-mono') };
}

/** 画之前等 IBM Plex Sans / Mono 就绪；中日韩走系统字体，不用等。 */
export async function loadFonts(p: Palette): Promise<void> {
  await Promise.all([document.fonts.load(`600 48px ${p.sans}`), document.fonts.load(`400 22px ${p.sans}`), document.fonts.load(`500 32px ${p.mono}`), document.fonts.load(`400 16px ${p.mono}`)]);
  await document.fonts.ready;
}

export interface CardMetric {
  label: string;
  value: string;
  loss: boolean;
  /** MRR 下面的「盈利 ▲ / 未盈利」 */
  note?: { text: string; profit: boolean };
}

/** 一块曲线面板。点与页面 LineChart 是同一组单位坐标（`dayX` / `valueY`，同一纵轴范围），所以形状与页面折线一致。 */
export interface CardSeries {
  label: string;
  points: Point[];
  /** 盈亏线（MRR）：位置与图例文字 */
  guide: { at: number; label: string } | null;
  /** 纵轴跨过 0 时零线的位置（现金） */
  zero: number | null;
  /** MRR 越过盈亏线那一天 */
  mark: Point | null;
}

export interface CardModel {
  lang: string;
  product: string;
  oneLiner: string;
  grade: EndingCode;
  gradeLabel: string;
  ending: string;
  endedOn: string;
  metrics: readonly CardMetric[];
  mrr: CardSeries;
  cash: CardSeries;
  team: readonly { name: string; external: boolean }[];
  credit: string;
}

type Ctx = CanvasRenderingContext2D;
type Weight = 400 | 500 | 600;
const font = (family: string, weight: Weight, size: number) => `${weight} ${size}px ${family}`;

function measurer(ctx: Ctx, spec: string): Measure {
  return (text) => {
    ctx.font = spec;
    return ctx.measureText(text).width;
  };
}

/** 以 `y` 为行的竖直中线写一行字。 */
function line(ctx: Ctx, text: string, x: number, y: number, spec: string, color: string, align: CanvasTextAlign = 'left'): void {
  ctx.font = spec;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}

function hairline(ctx: Ctx, x1: number, y1: number, x2: number, y2: number, color: string): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  ctx.beginPath();
  // 1px 线落在像素中线上才不发虚。
  ctx.moveTo(x1 === x2 ? x1 + 0.5 : x1, y1 === y2 ? y1 + 0.5 : y1);
  ctx.lineTo(x2 === x1 ? x2 + 0.5 : x2, y2 === y1 ? y2 + 0.5 : y2);
  ctx.stroke();
}

function paper(ctx: Ctx, p: Palette): void {
  ctx.fillStyle = p['paper-1'];
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
}

const TONE_COLOR = { accent: 'accent', profit: 'profit', ink: 'ink-1', muted: 'ink-3', loss: 'loss', verified: 'verified' } as const satisfies Record<string, Color>;

/** 等级章：与结局页大章同色，描边方框转 −6°（UI 3.7 stamp 的终态）。字母按方框宽度缩字号，F1/F2/F3 也放得下。 */
function stamp(ctx: Ctx, label: string, grade: EndingCode, cx: number, cy: number, size: number, p: Palette): void {
  const color = p[TONE_COLOR[GRADE_TONE[grade]]];
  const stroke = Math.round(size / 54);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((-6 * Math.PI) / 180);
  ctx.strokeStyle = color;
  ctx.lineWidth = stroke;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.roundRect(-size / 2, -size / 2, size, size, size >= 240 ? 16 : 12);
  ctx.stroke();
  const inner = size - size / 5;
  const letter = fitSize(label, inner, (s) => measurer(ctx, font(p.sans, 600, s)), [0.72, 0.64, 0.56, 0.48].map((k) => Math.round(size * k)));
  ctx.font = font(p.sans, 600, letter);
  // 先定基线再量：上下沿是相对基线量的，沿用 `line()` 留下的 middle 会把字母整体抬到框顶。
  ctx.textBaseline = 'alphabetic';
  const box = ctx.measureText(label);
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  // 按字形实际上下沿居中，大写字母不会偏上。
  ctx.fillText(label, 0, (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2);
  ctx.restore();
}

/** 一块 30 天曲线：零线、盈亏虚线、折线、高亮点，与页面 LineChart 的画法一一对应。 */
function chart(ctx: Ctx, series: CardSeries, color: string, width: number, x: number, y: number, w: number, h: number, p: Palette): void {
  ctx.save();
  ctx.translate(x, y);
  const at = (unit: number) => Math.round((1 - unit) * h);
  if (series.zero !== null) hairline(ctx, 0, at(series.zero), w, at(series.zero), p['rule-strong']);
  if (series.guide) {
    ctx.strokeStyle = p['ink-3'];
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(0, at(series.guide.at) + 0.5);
    ctx.lineTo(w, at(series.guide.at) + 0.5);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (series.points.length > 1) {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke(new Path2D(toPath(series.points, w, h)));
  }
  if (series.mark) {
    ctx.beginPath();
    ctx.arc(series.mark[0] * w, (1 - series.mark[1]) * h, 6, 0, Math.PI * 2);
    ctx.fillStyle = p.accent;
    ctx.fill();
    ctx.strokeStyle = p['paper-1'];
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  ctx.restore();
}

function legendSwatch(ctx: Ctx, x: number, y: number, color: string, width: number, dashed: boolean): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dashed ? [4, 4] : []);
  ctx.beginPath();
  ctx.moveTo(x, y + 0.5);
  ctx.lineTo(x + 24, y + 0.5);
  ctx.stroke();
  ctx.setLineDash([]);
}

/** 团队令牌：40px 姓名首字母（与工作室令牌同色），放不下的写「+N」。 */
function team(ctx: Ctx, members: CardModel['team'], x: number, cy: number, maxWidth: number, p: Palette): void {
  const name = font(p.sans, 500, 18);
  const width = measurer(ctx, name);
  const more = (n: number) => `+${n}`;
  let left = x;
  for (const [index, member] of members.entries()) {
    const item = 40 + 8 + width(member.name);
    const rest = members.length - index - 1;
    if (left + item + (rest > 0 ? 24 + width(more(rest)) : 0) > x + maxWidth) {
      line(ctx, more(members.length - index), left, cy, name, p['ink-2']);
      return;
    }
    ctx.beginPath();
    ctx.arc(left + 20, cy, 20, 0, Math.PI * 2);
    ctx.fillStyle = member.external ? p['verified-soft'] : p['paper-0'];
    ctx.fill();
    if (!member.external) {
      ctx.strokeStyle = p['rule-strong'];
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    line(ctx, [...member.name.trim()][0]?.toUpperCase() ?? '?', left + 20, cy, font(p.sans, 600, 18), member.external ? p.verified : p['ink-1'], 'center');
    line(ctx, member.name, left + 48, cy, name, p['ink-1']);
    left += item + 24;
  }
  if (members.length === 0) line(ctx, '—', x, cy, name, p['ink-3']);
}

/**
 * 战报卡（UI 3.10）：左上产品名与一句话描述，右上等级章；中间左侧 30 天 MRR（accent 3px，带盈亏线）与现金（ink-2 2px）两块曲线，
 * 右侧结局名与 4 项终局指标；底部团队令牌和落款。文字都用结算时的界面语言，放不下就缩字号或折行加省略号。
 */
export function drawCard(ctx: Ctx, m: CardModel, p: Palette): void {
  paper(ctx, p);
  const headerWidth = 896;
  // 产品名：48 → 32px 一行，仍放不下就截断（40 个中日韩字符也不撞章）。
  const titleSize = fitSize(m.product, headerWidth, (s) => measurer(ctx, font(p.sans, 600, s)), [48, 44, 40, 36, 32]);
  const title = font(p.sans, 600, titleSize);
  line(ctx, ellipsize(m.product, headerWidth, measurer(ctx, title)), M, 76, title, p['ink-1']);
  const pitch = font(p.sans, 400, 22);
  wrapText(m.oneLiner, headerWidth, measurer(ctx, pitch), 2).forEach((text, i) => line(ctx, text, M, 128 + i * 32, pitch, p['ink-2']));
  stamp(ctx, m.gradeLabel, m.grade, 1072, 128, 160, p);
  hairline(ctx, M, 228, CARD_WIDTH - M, 228, p.rule);

  // 中间左侧：MRR 与现金两块曲线并排（各用页面上的纵轴范围，不叠在一起，免得两条线的交点被误读），下面标 D1 / D30。
  const legend = font(p.sans, 400, 16);
  const axis = font(p.mono, 400, 14);
  const panel = (680 - 24) / 2;
  for (const [i, series, color, width] of [
    [0, m.mrr, p.accent, 3],
    [1, m.cash, p['ink-2'], 2],
  ] as const) {
    const x = M + i * (panel + 24);
    legendSwatch(ctx, x, 256, color, width, false);
    line(ctx, series.label, x + 32, 256, legend, p['ink-2']);
    if (series.guide) {
      const gx = x + 32 + measurer(ctx, legend)(series.label) + 24;
      legendSwatch(ctx, gx, 256, p['ink-3'], 1, true);
      line(ctx, ellipsize(series.guide.label, x + panel - gx - 32, measurer(ctx, legend)), gx + 32, 256, legend, p['ink-2']);
    }
    chart(ctx, series, color, width, x, 280, panel, 188, p);
    line(ctx, 'D1', x, 488, axis, p['ink-3']);
    line(ctx, 'D30', x + panel, 488, axis, p['ink-3'], 'right');
  }
  hairline(ctx, 752, 244, 752, 500, p.rule);

  // 中间右侧：结局名（最多 2 行）、结束日、4 项终局指标。
  const right = 776;
  const columnWidth = CARD_WIDTH - M - right;
  const endingFont = font(p.sans, 600, 24);
  const endingLines = wrapText(m.ending, columnWidth, measurer(ctx, endingFont), 2);
  endingLines.forEach((text, i) => line(ctx, text, right, 259 + i * 30, endingFont, p['ink-1']));
  line(ctx, m.endedOn, right, 259 + endingLines.length * 30 + 4, font(p.sans, 400, 16), p['ink-2']);
  const cell = (columnWidth - 16) / 2;
  m.metrics.forEach((metric, i) => {
    const x = right + (i % 2) * (cell + 16);
    const y = 356 + Math.floor(i / 2) * 80;
    line(ctx, metric.label, x, y + 8, font(p.sans, 400, 16), p['ink-3']);
    const size = fitSize(metric.value, cell, (s) => measurer(ctx, font(p.mono, 500, s)), [32, 28, 24]);
    line(ctx, metric.value, x, y + 36, font(p.mono, 500, size), metric.loss ? p.loss : p['ink-1']);
    if (metric.note) line(ctx, metric.note.text, x, y + 64, font(p.sans, 500, 16), metric.note.profit ? p.profit : p['ink-2']);
  });

  // 底部：团队令牌在左，落款在右。
  hairline(ctx, M, 516, CARD_WIDTH - M, 516, p.rule);
  const credit = font(p.mono, 400, 16);
  const creditWidth = measurer(ctx, credit)(m.credit);
  line(ctx, m.credit, CARD_WIDTH - M, 556, credit, p['ink-3'], 'right');
  team(ctx, m.team, M, 556, CARD_WIDTH - 2 * M - creditWidth - 32, p);
}

/**
 * 结局分享图（PRD 14.3、UI 3.11 兜底）：纯排版，只画等级章、英文结局名、品牌和一条 30 格账本条装饰，不放本地化长文案。
 */
export function drawOg(ctx: Ctx, grade: EndingCode, ending: string, brand: string, builtWith: string, p: Palette): void {
  paper(ctx, p);
  const cy = 280;
  stamp(ctx, grade, grade, 300, cy, 300, p);
  const x = 560;
  const width = CARD_WIDTH - M - x;
  const name = font(p.sans, 600, 56);
  const lines = wrapText(ending, width, measurer(ctx, name), 3);
  // 品牌 + 发丝线 + 结局名整块与等级章竖直居中。
  const top = cy - (40 + 24 + lines.length * 68) / 2;
  line(ctx, brand, x, top + 20, font(p.sans, 600, 36), p['ink-1']);
  hairline(ctx, x, top + 52, CARD_WIDTH - M, top + 52, p['rule-strong']);
  lines.forEach((text, i) => line(ctx, text, x, top + 64 + 34 + i * 68, name, p['ink-1']));
  // 30 格账本条：5 个阶段每 6 格一组，组间缝 16，格间缝 4（顶栏签名细节的放大版）。
  const cellWidth = (CARD_WIDTH - 2 * M - 4 * 16 - 25 * 4) / 30;
  for (let day = 0; day < 30; day++) {
    const cx = M + day * (cellWidth + 4) + Math.floor(day / 6) * 16;
    ctx.fillStyle = p['paper-2'];
    ctx.fillRect(cx, 500, cellWidth, 20);
    ctx.fillStyle = p['rule-strong'];
    ctx.fillRect(cx, 518, cellWidth, 2);
  }
  line(ctx, builtWith, M, 566, font(p.mono, 400, 20), p['ink-3']);
}

/** 开发期生成 `public/og/<code>.png` 用：英文结局名与品牌，和战报卡落款同一套文案。 */
export async function renderOg(grade: EndingCode): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  canvas.lang = 'en';
  const p = readPalette();
  await loadFonts(p);
  drawOg(canvas.getContext('2d')!, grade, translate('en', `content.endings.${grade}.name`), translate('en', 'ui.brand'), translate('en', 'ui.card.builtWith'), p);
  return canvas;
}
