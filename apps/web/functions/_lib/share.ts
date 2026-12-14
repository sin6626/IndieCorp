/**
 * 分享页 /r/:id 的社交卡片（PRD 14.3）：在 SPA 的 index.html 的 <head> 里注入本地化的 description、og:、twitter: 元信息，页面本身仍由前端渲染。
 * index.html 自带首页的同类标签，注入前先去掉，每个标签只出现 1 次。
 *
 * - 语言：`?lang=` 优先，其次 Accept-Language 的第一个语言标签，都不认识时用英文。
 * - og:image 指向 public/og/ 里对应结局的静态图（绝对地址），7 张图的文件名见 OG_IMAGES，N33 按这个命名提交。
 * - 写进 HTML 属性的文字一律转义 & < > " '，署名和产品名都是玩家填的。
 */

import { LANGS, formatMoney, matchLanguage, translate } from '../../src/i18n/runtime.ts';
import type { Lang, MessageKey } from '../../src/i18n/runtime.ts';
import type { LeaderboardEntry } from './store.ts';

/** 结局 → 静态分享图（apps/web/public/og/，1200×630 PNG） */
export const OG_IMAGES: Record<LeaderboardEntry['ending'], string> = {
  S: '/og/S.png',
  A: '/og/A.png',
  B: '/og/B.png',
  C: '/og/C.png',
  F1: '/og/F1.png',
  F2: '/og/F2.png',
  F3: '/og/F3.png',
};

export function shareLang(request: Request): Lang {
  const asked = new URL(request.url).searchParams.get('lang');
  if (asked && (LANGS as readonly string[]).includes(asked)) return asked as Lang;
  return matchLanguage(request.headers.get('accept-language')?.split(',')[0]?.split(';')[0]?.trim());
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeAttribute = (value: string): string => value.replace(/[&<>"']/g, (char) => ESCAPES[char]!);

export interface ShareCard {
  title: string;
  description: string;
  url: string;
  image: string;
}

export function shareCard(entry: LeaderboardEntry, lang: Lang, request: Request): ShareCard {
  const t = (key: string, params?: Record<string, string | number>) => translate(lang, key as MessageKey, params);
  const params = {
    product: entry.product,
    founder: entry.signature ?? t('content.leaderboard.anonymous'),
    grade: entry.ending,
    ending: t(`content.endings.${entry.ending}.name`),
    days: entry.survivedDays,
    mrr: formatMoney(entry.mrr),
    cash: formatMoney(entry.cash),
    rank: entry.rank,
  };
  return {
    title: t('content.share.title', params),
    description: t('content.share.description', params),
    url: new URL(`/r/${entry.id}`, request.url).toString(),
    image: new URL(OG_IMAGES[entry.ending], request.url).toString(),
  };
}

/** 社交卡片的 <meta> 标签，属性值都已转义。 */
export function metaTags(card: ShareCard): string {
  const tags: [string, string, string][] = [
    ['name', 'description', card.description],
    ['property', 'og:type', 'website'],
    ['property', 'og:url', card.url],
    ['property', 'og:title', card.title],
    ['property', 'og:description', card.description],
    ['property', 'og:image', card.image],
    ['property', 'og:image:width', '1200'],
    ['property', 'og:image:height', '630'],
    ['name', 'twitter:card', 'summary_large_image'],
    ['name', 'twitter:title', card.title],
    ['name', 'twitter:description', card.description],
    ['name', 'twitter:image', card.image],
  ];
  return tags.map(([attribute, name, content]) => `<meta ${attribute}="${name}" content="${escapeAttribute(content)}" />`).join('\n    ');
}

/** index.html 里首页的 description、og:*、twitter:* 标签（连同所在行的缩进和换行） */
const SOCIAL_META = /[ \t]*<meta\b[^>]*\b(?:name|property)=["'](?:description|og:[^"']*|twitter:[^"']*)["'][^>]*>\r?\n?/gi;

/** 去掉首页的社交标签，再把分享页的插在 </head> 前面；没有 </head> 的 HTML 原样返回。 */
export function injectHead(html: string, tags: string): string {
  const at = html.indexOf('</head>');
  if (at < 0) return html;
  const head = html.slice(0, at).replace(SOCIAL_META, '');
  return `${head}    ${tags}\n  ${html.slice(at)}`;
}
