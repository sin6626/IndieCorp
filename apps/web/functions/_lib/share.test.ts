import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { sharePage, submit } from './leaderboard.ts';
import { OG_IMAGES, escapeAttribute } from './share.ts';
import { Store } from './store.ts';
import { ENDING_NAMES, NOW, endingFixture, post, submissionFor, testEnv } from './testing.ts';

const SHELL = '<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <title>Indie Corp</title>\n  </head>\n  <body><div id="root"></div></body>\n</html>\n';
const CSP = "default-src 'self'; frame-ancestors 'none'";

/** 假的 Pages 静态资源：只认首页，带 _headers 里的安全头。 */
function withAssets(shell = SHELL) {
  const env = testEnv();
  const fetched: string[] = [];
  return {
    env: {
      ...env,
      ASSETS: {
        fetch: async (input: Request | URL | string) => {
          fetched.push(new URL(String(input instanceof Request ? input.url : input)).pathname);
          return new Response(shell, { headers: { 'content-type': 'text/html', 'content-security-policy': CSP, 'x-frame-options': 'DENY', 'content-length': String(shell.length) } });
        },
      },
    },
    fetched,
  };
}

const page = (env: Parameters<typeof sharePage>[1], id: string, headers: Record<string, string> = {}, query = '') => sharePage(new Request(`https://indiecorp.example/r/${id}${query}`, { headers }), env, id);
const meta = (html: string, name: string) => html.match(new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)" />`))?.[1];

async function submitted(env: ReturnType<typeof withAssets>['env'], name: (typeof ENDING_NAMES)[number], index = 0) {
  const response = await submit(post(await submissionFor(endingFixture(name)), `198.51.100.${index}`), env, NOW + index);
  return ((await response.json()) as { id: string }).id;
}

test('分享页：按 ?lang= 或 Accept-Language 给 4 种语言的社交卡片，页面本身仍是 SPA，静态资源的安全头原样保留', async () => {
  const { env, fetched } = withAssets();
  const id = await submitted(env, 'A');
  const expectations = {
    zh: ['RelayPost 拿下 A 结局：冲破 $10K MRR 的独立标杆 · Indie Corp', 'Sin的 30 天 AI 创业：存活 30 天'],
    en: ['RelayPost scored A: ', "Sin's 30-day AI startup run: survived 30 days"],
    ja: ['RelayPost は A エンド：', 'Sin の 30 日間 AI 起業：30 日存続'],
    ko: ['RelayPost, A 엔딩: ', 'Sin의 30일 AI 창업: 30일 생존'],
  } as const;
  for (const [lang, [title, description]] of Object.entries(expectations)) {
    const requests: { query: string; headers: Record<string, string> }[] = [
      { query: `?lang=${lang}`, headers: {} },
      { query: '', headers: { 'accept-language': `${lang}-XX,en;q=0.5` } },
    ];
    for (const request of requests) {
      const response = await page(env, id, request.headers, request.query);
      const html = await response.text();
      assert.equal(response.status, 200);
      assert.ok(meta(html, 'og:title')?.startsWith(escapeAttribute(title)), `${lang} ${meta(html, 'og:title')}`);
      assert.ok(meta(html, 'og:description')?.startsWith(escapeAttribute(description)), `${lang} ${meta(html, 'og:description')}`);
      assert.ok(html.includes('<div id="root"></div>'), '页面仍由前端渲染');
    }
  }
  const response = await page(env, id);
  const html = await response.text();
  assert.equal(meta(html, 'og:image'), 'https://indiecorp.example/og/A.png');
  assert.equal(meta(html, 'og:url'), `https://indiecorp.example/r/${id}`);
  assert.equal(meta(html, 'twitter:card'), 'summary_large_image');
  assert.equal(meta(html, 'twitter:image'), meta(html, 'og:image'));
  assert.equal(meta(html, 'og:type'), 'website');
  assert.match(meta(html, 'og:description')!, /\$\d{1,3}(,\d{3})*/, '金额按 $1,234 格式');
  assert.ok(html.indexOf('og:title') < html.indexOf('</head>'), '注入在 <head> 里');
  assert.deepEqual(
    [response.headers.get('content-security-policy'), response.headers.get('x-frame-options'), response.headers.get('content-type'), response.headers.get('content-length')],
    [CSP, 'DENY', 'text/html; charset=utf-8', null],
  );
  assert.ok(fetched.every((path) => path === '/'));
});

test('首页 index.html 自带的 description、og:*、twitter:* 在分享页里换成这条记录的，每个标签只出现 1 次', async () => {
  const template = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const social = (html: string) => [...html.matchAll(/<meta (?:name|property)="(description|og:[^"]+|twitter:[^"]+)"/g)].map((match) => match[1]!);
  assert.deepEqual(social(template), ['description', 'og:type', 'og:url', 'og:title', 'og:description', 'og:image', 'twitter:card', 'twitter:image'], '首页的静态社交卡片');

  const { env } = withAssets(template);
  const id = await submitted(env, 'A');
  const html = await (await page(env, id, {}, '?lang=en')).text();
  const tags = social(html);
  assert.deepEqual(
    [...tags].sort(),
    ['description', 'og:description', 'og:image', 'og:image:height', 'og:image:width', 'og:title', 'og:type', 'og:url', 'twitter:card', 'twitter:description', 'twitter:image', 'twitter:title'],
    '每个标签恰好 1 次',
  );
  assert.equal(meta(html, 'og:image'), 'https://indiecorp.example/og/A.png', '不是首页的 S.png');
  assert.equal(meta(html, 'description'), meta(html, 'og:description'));
  assert.ok(!html.includes('Grow one idea into a profitable company'), '首页的标题和描述都不在了');
  assert.ok(!html.includes('https://indiecorp.pages.dev/'), '首页的 og:url、og:image、twitter:image 都不在了');
  for (const kept of ['<meta charset="UTF-8" />', '<meta name="color-scheme" content="light" />', '<title>Indie Corp</title>', '<script async src="https://app.merryshipmas.com/u.js" data-project="indie-corp"></script>', '<div id="root"><div class="boot" role="status"><i></i>Indie Corp</div></div>']) assert.ok(html.includes(kept), kept);

  const missing = await page(env, 'AAAAAAAAAAAAAAAAAAAAAA');
  assert.equal(await missing.text(), template, '找不到记录时原样返回首页，社交卡片也是首页的');
});

test('分享图：7 种结局各对应 public/og/<结局>.png', async () => {
  const { env } = withAssets();
  assert.deepEqual(Object.values(OG_IMAGES), ['/og/S.png', '/og/A.png', '/og/B.png', '/og/C.png', '/og/F1.png', '/og/F2.png', '/og/F3.png']);
  for (const [index, name] of ENDING_NAMES.entries()) {
    const html = await (await page(env, await submitted(env, name, index))).text();
    assert.equal(meta(html, 'og:image'), `https://indiecorp.example/og/${name}.png`, name);
  }
});

test('转义：数据库里的产品名和署名带 <script>"\'& 时，属性值全部转义，不会闭合属性或插入标签', async () => {
  const { env } = withAssets();
  const nasty = `<script>alert("x")</script>' onload='&`;
  await new Store(env.DB).insert({ id: 'nasty_product_00000000', sessionId: 's', gameHash: 'h', ipHash: 'i', signature: `"><img src=x>`, product: nasty, rules: 'v3', ending: 'B', survivedDays: 30, mrr: 3000, cash: 10, submittedMs: NOW });
  const html = await (await page(env, 'nasty_product_00000000', {}, '?lang=en')).text();
  const head = html.slice(0, html.indexOf('</head>'));
  assert.ok(!head.includes('<script>') && !head.includes('<img') && !head.includes(`' onload='`), head);
  assert.ok(head.includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&#39; onload=&#39;&amp;'));
  assert.equal(escapeAttribute(`<>"'&`), '&lt;&gt;&quot;&#39;&amp;');
});

test('找不到记录或 id 不合法：404 加原样的 SPA，不注入社交卡片、不报 500', async () => {
  const { env } = withAssets();
  for (const id of ['AAAAAAAAAAAAAAAAAAAAAA', 'not-an-id', '../../etc/passwd', '']) {
    const response = await page(env, id);
    assert.equal(response.status, 404, id);
    assert.equal(await response.text(), SHELL);
    assert.equal(response.headers.get('content-security-policy'), CSP);
  }
  const noDb = await page({ ASSETS: withAssets().env.ASSETS }, 'AAAAAAAAAAAAAAAAAAAAAA');
  assert.deepEqual([noDb.status, await noDb.text()], [404, SHELL], '没配 D1 也只回落到 SPA');
});
