# Indie Corp 阶段 2 UI 调研与风格定案（UI Agent）

- 作者：UI Agent（Claude Opus 5.5），2026-12-13。
- 依据：`PRD.md` v1.0（已冻结）、`.workflow/config.md`、`sin-workflow/references/ui-rules.md`、`ryugi:interface-craft` 五维度方法。
- 范围：只做调研与提案。未写产品代码，未装依赖，未改 `PRD.md`、`TechStack.md`、`TASKS.md`。按 Sin 拍板，本轮不出 Ryugi 画板。
- 版本号全部于 2026-12-13 直接查询 npm registry 得到；参考站链接全部用 curl 验证返回 HTTP 200，并在 `ego-browser`（`Sin (Chrome)` / `Profile 6`）里截图目检，任务空间已关闭。

## 0. 结论速览

| 项 | 定案 |
| --- | --- |
| 风格方向 | **「黑字账本」**：公司账簿 + 人事座位表。浅色纸面，单一亮色主题，账本蓝做强调色。 |
| 签名细节 | 顶栏 30 格日历账本条：每天一格，过去的格子底部刻一道当日净现金流正负线，关键决策日带缺口。 |
| 框架与构建 | React 19.3.1 + Vite 8.4.2 + `@vitejs/plugin-react` 6.3.1 + React Router 8.5.4 |
| 样式 | Tailwind CSS 4.3.5（`@tailwindcss/vite` 4.3.5），`@theme { --*: initial }` 清空默认主题，只留本方案 Token |
| 无障碍底座 | Base UI 1.9.0（`@base-ui/react`），全站唯一 Primitives，不混用 Radix |
| 组件组合层 | 不引组件库。在 `apps/web/src/ui/` 自写约 12 个薄封装，shadcn 源码只作阅读参考 |
| 动效 | Motion，**锁定 `motion@14.14.0`**，从 `motion/react` 导入。浮层进出用 Base UI 原生 CSS 过渡 |
| 图标 | `lucide-react` 1.91.0，16px / 20px，`nonScalingStroke` 下实际线宽 1.5px |
| 多语言 | 零依赖自写类型安全字典（约 80 行），`en` 为源，其余 `satisfies`，缺键即编译错误 |
| 字体 | `IBM Plex Sans Variable`（数字默认等宽）+ `IBM Plex Mono`；中日韩一律走系统字体栈，按 `:lang()` 分栈 |
| v3 工作室 | DOM 座位表 + Motion，仅用 SVG 画争论连线，不引 Canvas/WebGL |
| v4 战报卡 | 原生 Canvas 2D 手绘 1200×630，不用 DOM 截图库 |
| 图表 | 不引图表库，30 个点手写 SVG 折线，与战报卡共用同一路径函数 |

本轮两个输入缺口，Sin 知悉即可：

1. `taste-vault` 依赖的 Notion MCP 在本会话没有挂载，「Sin 的审美参考库」本轮没读到。方向判断只基于 PRD、Sin 全局偏好和联网调研。
2. `Sin (Chrome)` 配置下打开的浅色网站（如 Plausible 的浅色版）被渲染成深色且配色反常，疑似装了 Dark Reader 类强制深色扩展。所以参考站截图只用来判断结构和布局，不用来判断颜色。**这也影响后续验收**：Sweep 和 UI 自查如果在这个配置里看 Indie Corp 的浅色主题，截图可能被扩展改色，需要对 `localhost` 和正式域名关闭该扩展，或换干净配置验收。

---

## 1. 视觉与交互技术栈选型

### 1.1 框架、构建与路由

| 候选 | 最新稳定版（发布日） | 结论 |
| --- | --- | --- |
| React | 19.3.1（2026-10-14） | **选用**。没有 React 20。 |
| Vite | 8.4.2（2026-12-08），默认打包器已换成 Rolldown | **选用**。要求 Node 20.19+ 或 22.12+，本机为 Node 24.21.0。 |
| `@vitejs/plugin-react` | 6.3.1（2026-12-02），peer 要求 `vite ^8` | **选用**。注意 6.x 不再内置 Babel。 |
| React Router | 8.5.4（2026-12-09） | **选用**，SPA 声明式用法即可。路由只有 6 条：`/`、`/play`、`/leaderboard`、`/list-agent`、`/r/:id`、404。 |
| TanStack Router | 1.171.0（2026-12-05） | 不选。类型安全的 search params 本项目用不上，多一套概念。 |
| TypeScript | 7.0.2（Go 原生版） | 由 Main 在 monorepo 统一锁定，前端跟随。 |

### 1.2 Primitives：Base UI vs Radix UI vs React Aria

| 维度 | Base UI 1.9.0（2026-10-09） | Radix UI（`radix-ui` 1.8.4，2026-12-07） | React Aria Components 1.23.0（2026-12-02） |
| --- | --- | --- | --- |
| 本项目要用的组件 | Dialog、AlertDialog、**Drawer**、Popover、Tooltip、**Toast**、Tabs、ToggleGroup、RadioGroup、**Meter**、Progress、Collapsible、Field/Form、Menu、Avatar、ScrollArea，1.9.0 的导出里全部都有 | 没有 Drawer，移动端底部抽屉要另装 Vaul（最后发布 1.1.2，2024-12-14，已停更） | 组件齐全，但 hooks + 组件两层 API，样式状态用 render props，上手成本最高 |
| 生态动向 | shadcn/ui 自 2026-07 起默认用 Base UI | 仍在维护，不再是 shadcn 默认 | Adobe 维护，国际化最强 |
| 组合方式 | `render` prop | `asChild` | render props |
| 动画对接 | 原生 `data-starting-style` / `data-ending-style`，官方文档给了 Motion 对接写法 | `data-state` + CSS keyframes | `isEntering` / `isExiting` |

**结论：Base UI 1.9.0 作为唯一 Primitives。** 决定性理由是 Drawer：390px 下私聊、知识库、人才市场都要做成底部抽屉，Base UI 自带拖拽关闭，Radix 要补一个已停更的库。全站只用一家，焦点管理和层叠规则一致。

### 1.3 组件组合层

| 候选 | 结论 |
| --- | --- |
| shadcn/ui（CLI 4.24.1，默认 Base UI 底座） | **不跑 `shadcn init`**。它会带进默认视觉风格（如 `base-nova`）、`class-variance-authority`、`tailwind-merge`、`tw-animate-css` 和一套所有 AI 项目都长一样的外观，过不了 Name-Swap Test。允许打开它的 Base UI 版源码，参考 ARIA 写法。 |
| Origin UI / Kibo UI 等 | 同上，视觉偏通用，不引。 |
| **自写薄封装** | **选用**。`apps/web/src/ui/` 下约 12 个文件：`Button`、`IconButton`、`Dialog`、`Drawer`、`Popover`、`Tooltip`、`Toast`、`SegmentedToggle`（1×/2×、知识库类型筛选）、`OptionRadio`（决策选项）、`MoodMeter`、`Field`、`Stamp`。每个 20 到 60 行，直接写本方案的 Token 类名。 |

### 1.4 场景化 UI SDK

| 候选 | 结论 |
| --- | --- |
| Vercel AI SDK UI（`ai` 7.1.5 / `@ai-sdk/react` 4.0.201）、AI Elements | **不选**。员工文本经编排服务 SSE 推送，带 uAgent 地址、推理来源、耗时、回执状态，不是 AI SDK 的流协议；私聊是一问一答，不流式。引入后要么套它的消息模型，要么拿到它的默认聊天外观，两样都不需要。 |

### 1.5 动效

| 候选 | 结论 |
| --- | --- |
| **Motion `motion@14.14.0`** | **选用，锁精确版本**。从 `motion/react` 导入。支持 `visualDuration` + `bounce` 的时长型弹簧、负 `bounce`（13.5.0 起，过阻尼不回弹）、`MotionConfig reducedMotion="user"`。 |
| Motion 15.0.2（npm 最新） | **暂不升**。15.0.0 在 npm 上 2026-12-04 才发布，到今天 9 天、2 个补丁。它改了三处正好撞上本项目的行为：SVG 的 `cx`、`r`、`strokeWidth` 等改为写 style 而不是属性；`opacity: 0` 挂载时渲染成 `0.001`；`layout` 与 `drag` 改为按需异步加载。v5 截稿前不升。 |
| GSAP 3.15.1 | 不选。Sin 统一用 Motion；本项目没有需要时间轴编排的长动画。 |
| NumberFlow（`@number-flow/react` 0.6.2） | 不选。数字滚动用 Motion 的 MotionValue + 格式化即可，不再引第二套动画系统。 |
| Vaul、Sonner | 不选。Base UI 的 Drawer、Toast 已覆盖。 |

**分工规则**：Motion 是唯一的 JS 动效库。Base UI 浮层（Dialog、Drawer、Popover、Tooltip、Toast）的进出，按 Base UI 官方建议用 `data-starting-style` / `data-ending-style` 的 CSS 过渡，因为 CSS 过渡可被中途打断并平滑回退，而且 Drawer 的拖拽关闭由 Base UI 内部驱动位移，外面再包 Motion 会出现两个位移源。Motion 负责画面内容里的时刻：数字、立场抵达、盖章、工位解锁、工作室状态、列表增删的 `layout` 动画。

### 1.6 图标

| 候选 | 最新版 | 结论 |
| --- | --- | --- |
| **Lucide**（`lucide-react`） | 1.91.0（2026-12-12） | **选用**。1.x 起图标默认 `aria-hidden="true"`，可用 `LucideProvider` 统一默认值。本项目要用的 33 个图标已逐一核对存在，包括 `stamp`、`siren`、`swords`、`package`、`badge-check`。 |
| Phosphor（`@phosphor-icons/react`） | 2.1.10（最后发布 2025-05-22） | 不选，一年半没有发版。 |
| Tabler（`@tabler/icons-react`） | 3.58.0 | 备选。图标多，但描边 2px 偏粗，与 Plex 的细笔画不搭。 |

用法：行内与列表 16px，工具栏 20px，`strokeWidth={1.5}` 加 `nonScalingStroke`（1.91.0 类型定义已核对，`absoluteStrokeWidth` 已标弃用），两种尺寸的实际线宽都是 1.5px，与 Plex 的细笔画一致。用 `LucideProvider` 统一这三个默认值。纯图标按钮必须在按钮上写 `aria-label`。

### 1.7 多语言（zh / en / ja / ko）

| 候选 | 版本 | 结论 |
| --- | --- | --- |
| Paraglide JS | 3.5.1 | **不选**。官方文档写明 `setLocale()` 默认整页跳转刷新；对局状态只在日终写入 `localStorage`，刷新会丢掉当天进度和 SSE 连接。关掉刷新（`reload: false`）后要自己管 React 更新，文档原话称其为「narrow browser-only escape hatch」。 |
| i18next + react-i18next | 27.2.12 + 18.0.3 | 不选。运行时偏重，类型安全要靠声明合并。 |
| Lingui | 6.13.0 | 不选。宏依赖 Babel 插件，`@vitejs/plugin-react` 6 不再内置 Babel，要另配 `@rolldown/plugin-babel`。 |
| use-intl | 4.16.2 | 备选。需要 ICU 复数和富文本时再换。 |
| typesafe-i18n | 5.27.1（2026-02 后无更新） | 不选，停更。 |
| **自写类型安全字典** | 零依赖 | **选用**。 |

自写方案的规则：

- `messages/en.ts` 是源，`as const` 导出；`zh.ts`、`ja.ts`、`ko.ts` 用 `satisfies Messages`。少一个键，`tsc` 直接报错，PRD 13 章「缺失翻译为 0」在编译期就能保证。
- `t(key, params)` 只做 `{name}` 插值；英文复数用 `Intl.PluralRules('en')`，中日韩无复数。
- 金额统一 `Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })`，四种语言都显示 `$4,000`（PRD 13）。
- 同一个 `t()` 在 React 外也能用，Markdown 导出和 Canvas 战报卡直接调用。
- 语言检测、`localStorage` 持久化、切换时改 `document.documentElement.lang`，三件事放在同一个文件。

### 1.8 字体：拉丁 + 中日韩回退 + 等宽数字

**拉丁：`IBM Plex Sans Variable` + `IBM Plex Mono`。**

| 字体 | 包与版本 | 拉丁子集体积（实测） | 数字 |
| --- | --- | --- | --- |
| IBM Plex Sans Variable（字重 100 到 700） | `@fontsource-variable/ibm-plex-sans` 5.3.1 | 45,712 字节 | 在浏览器实测：100px 下 `1111` 与 `0000` 宽度都是 240px，**默认就是等宽数字** |
| IBM Plex Mono（400、500） | `@fontsource/ibm-plex-mono` 5.3.2 | 500 字重 14,904 字节 | 等宽 |
| 对照：Inter Variable | `@fontsource-variable/inter` 5.3.2 | 48,368 字节 | 默认比例数字：`1111` 166px，`0000` 258px，漏写 `tabular-nums` 就会跳 |

选 Plex 的理由：气质是工程与账务，不是千篇一律的 Inter / Geist；数字默认等宽，就算哪里漏写 `tabular-nums`，指标也不会抖。全局仍然写 `font-variant-numeric: tabular-nums`。

**中日韩：系统字体优先，不下载任何 CJK 网络字体。** 理由：CJK 字体动辄数 MB，按需切片也会拖累 v5 的 LCP 2.5 秒指标；四大平台的系统 CJK 字体质量足够。

```css
:root { --font-sans: "IBM Plex Sans Variable", system-ui, sans-serif; }
:lang(zh) { --font-sans: "IBM Plex Sans Variable", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", "Noto Sans SC", sans-serif; }
:lang(ja) { --font-sans: "IBM Plex Sans Variable", "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic UI", "Meiryo", "Noto Sans CJK JP", "Noto Sans JP", sans-serif; }
:lang(ko) { --font-sans: "IBM Plex Sans Variable", "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans CJK KR", "Noto Sans KR", sans-serif; }
--font-mono: "IBM Plex Mono", ui-monospace, "SF Mono", Menlo, monospace;
```

排版细则：

- 切语言时必须同步改 `<html lang>`。不改的话，日文会被中文字体的字形渲染（汉字统一码同码异形），这是最常见的 CJK 事故。
- 韩文 `word-break: keep-all`；日文 `line-break: strict`；CJK 一律 `letter-spacing: 0`，负字距只允许用在 `:lang(en)` 的 32px 以上标题。
- uAgent 地址用 Mono，`overflow-wrap: anywhere`。地址是 bech32 编码，字符集里没有 `b`、`i`、`o`，`1` 只作分隔符，所以不存在 0 与 O 混淆，不需要开斜杠零。

### 1.9 v3 2D 工作室渲染载体

| 方案 | 优 | 险 | 结论 |
| --- | --- | --- | --- |
| **DOM 座位表 + Motion**，SVG 只画争论连线 | 最多 8 个工位、8 个角色，DOM 完全扛得住；每个工位就是可聚焦的按钮，点开员工详情、键盘可达、读屏可读；小于 640px 时用同一组组件改 CSS 收成头像行；复用 Motion 的 `layout` 与 `AnimatePresence`；零新依赖 | 没有逐帧角色动画 | **选用** |
| Canvas / WebGL（`pixi.js` 8.23.0 + `@pixi/react` 9.0.0） | 角色动画上限高 | 新增 WebGL 渲染器；点击、焦点、读屏要另做一层；四语文字在 Canvas 里要自己排；窄屏收起要写两套 | 不选 |
| CSS Sprite（`steps()` 帧动画） | 角色会动 | 需要 9 个角色 × 至少 5 种状态的逐帧美术，本项目没有画师；Sin 规定缺图找 Sin 要，不许拿 CSS/SVG 硬画 | 不选；若 Sin 能拿到角色立绘，只把立绘作为头像贴进 DOM 方案 |

座位表是信息图，不是插画：工位是带描边的格子，员工是头像令牌（默认姓名首字母，Sin 提供立绘后替换），状态用文字、图标、描边和 Motion 表达，见 3.9。

### 1.10 v4 战报卡 1200×630 导出

| 方案 | 结论 |
| --- | --- |
| **原生 Canvas 2D 手绘** | **选用**。输出尺寸与像素确定；不依赖 DOM 克隆；文字用 `measureText` 按语言逐级缩字号再加省略号；曲线与页面 SVG 图表共用同一个 `toPath(points, w, h)`。 |
| `modern-screenshot` 4.7.0 / `html-to-image` 1.11.13 / `html2canvas-pro` 2.6.6 | 不选。DOM 转图靠 SVG `foreignObject` 或重排克隆，Safari 下字体与图片首帧丢失是老问题，CJK 字体嵌入体积大。 |
| `satori` 0.65.0 | 不选。PRD 14.3 明确不做服务端渲染；浏览器端用它要带字体文件，等于又下 CJK 字体。 |

落地步骤：

1. 画之前 `await document.fonts.load('600 48px "IBM Plex Sans Variable"')` 和 Mono 各一次；CJK 走系统字体，Canvas 的 `ctx.font` 写同一条 `:lang` 字体栈。
2. `canvas.width = 1200; canvas.height = 630`，不乘设备像素比，保证文件就是 1200×630。
3. `canvas.toBlob(cb, 'image/png')`，桌面用 `<a download>`；iOS 先判断 `navigator.canShare?.({ files: [file] })`，可以就走 `navigator.share`，否则退回 `<a download>`。
4. 7 张结局分享静态图（PRD 14.3）用同一个渲染函数、只画等级字母与英文结局名，开发期在浏览器里跑一次导出 PNG，提交进 `apps/web/public/og/`，不进运行时。

### 1.11 必须避开的坑

| 库 | 坑 | 处理 |
| --- | --- | --- |
| Motion 15.x | 见 1.5：发布 9 天；SVG 属性改写 style；`opacity: 0` 变 `0.001`；`layout`/`drag` 异步加载 | 锁 `14.14.0`。以后升级时，Sweep 里凡是靠 `opacity: 0` 判断隐藏的选择器要复核，首个 `layout` 动画要在真实渲染里看有没有闪。 |
| Tailwind 4 | 按钮默认 `cursor: default` | 在 base 层给 `button:not(:disabled)`、`[role="button"]:not(:disabled)` 加回 `cursor: pointer`。 |
| Tailwind 4 | `hover:` 只在支持悬停的设备生效 | 「次要操作悬停才显示」只能写在 `@media (hover: hover)` 里；触屏上这些按钮必须常显，否则手机上找不到私聊按钮。 |
| Tailwind 4 | `border` 默认色变 `currentColor`，`ring` 变 1px | 每个 `border` 必须带本方案的 `border-rule` 等颜色类；聚焦环显式写 `ring-2 ring-accent`。 |
| Tailwind 4 | `space-x/y-*` 选择器改了 | 一律用 `flex`/`grid` + `gap`。 |
| Tailwind 4 | 最低 Safari 16.4、Chrome 111 | 与 PRD 16「最新版 Chrome 和 Safari」一致，无需处理。 |
| Base UI | 弹层需要独立层叠上下文 | 应用根节点加 `isolation: isolate`。 |
| Base UI | iOS 26+ Safari 的遮罩 | 全局 `body { position: relative; }`，遮罩用 `position: absolute`。 |
| Base UI | 组合用 `render` 不是 `asChild`；若某个浮层非用 Motion 不可，需受控 `open` + Portal `keepMounted` + `AnimatePresence`，且动画必须含 `opacity` 才会被 Base UI 识别 | 默认全部浮层走 CSS 过渡，避开这条路。 |
| React Router 8 | 删除了 `react-router-dom`，只装 `react-router`；纯 ESM；要求 React ≥ 19.2.7、Node ≥ 22.22.0、Vite ≥ 7 | 版本组合已满足；教程里的 `react-router-dom` 导入一律不用。 |
| `@vitejs/plugin-react` 6 | 不内置 Babel | 不引 Lingui 宏和 React Compiler。 |
| Vite 8 | `build.rollupOptions` 改名 `rolldownOptions`，旧名只报弃用警告 | 新项目直接写新名。 |
| Lucide 1.x | 品牌图标全部移除；`absoluteStrokeWidth` 弃用 | 外部作者链接按 PRD 11.1 只显示域名文字，不需要品牌图标；线宽用 `nonScalingStroke`。 |
| 移动端 | `100vh` 被 Safari 工具栏吃掉；底部固定条被 Home 条遮挡 | 用 `100dvh`；底部固定条加 `padding-bottom: env(safe-area-inset-bottom)`。 |
| 原生控件 | 系统深色模式下表单控件变深色 | 根上写 `color-scheme: light`。 |

### 1.12 可直接写进 `TechStack.md` 的前端段落

```md
## 前端（apps/web）

- 运行时：React 19.3.1、react-dom 19.3.1、react-router 8.5.4（SPA 声明式路由，只装 react-router）。
- 构建：Vite 8.4.2、@vitejs/plugin-react 6.3.1。不引 Babel 插件。
- 样式：tailwindcss 4.3.5 + @tailwindcss/vite 4.3.5。`@theme` 先写 `--*: initial;` 清空默认主题，只定义 UI 风格定案里的 Token。
- Primitives：@base-ui/react 1.9.0，全站唯一，不混用 Radix。根节点 `isolation: isolate`；`body { position: relative }`。
- 组件：apps/web/src/ui/ 下自写薄封装，不跑 shadcn init，不引 cva / tailwind-merge / tw-animate-css。
- 动效：motion 14.14.0（精确版本，从 motion/react 导入）。浮层进出用 Base UI 的 data-starting-style / data-ending-style CSS 过渡；内容时刻用 Motion 弹簧。`<MotionConfig reducedMotion="user">` 包住应用。
- 图标：lucide-react 1.91.0，16/20px，strokeWidth 1.5 + nonScalingStroke，用 LucideProvider 统一默认值。
- 多语言：零依赖自写字典，en 为源，zh/ja/ko `satisfies Messages`；金额统一 en-US 美元格式。
- 字体：@fontsource-variable/ibm-plex-sans 5.3.1、@fontsource/ibm-plex-mono 5.3.2（400、500）。CJK 只用系统字体，按 :lang() 分栈，切语言同步改 <html lang>。
- 图表：不引图表库，手写 SVG 折线；战报卡用原生 Canvas 2D，1200×630。
- 版本全部精确锁定（pnpm add -E）。

安装命令（v1 开工时由写手执行，阶段 2 不执行）：
pnpm --filter web add -E react@19.3.1 react-dom@19.3.1 react-router@8.5.4 @base-ui/react@1.9.0 motion@14.14.0 lucide-react@1.91.0 @fontsource-variable/ibm-plex-sans@5.3.1 @fontsource/ibm-plex-mono@5.3.2
pnpm --filter web add -E -D vite@8.4.2 @vitejs/plugin-react@6.3.1 tailwindcss@4.3.5 @tailwindcss/vite@4.3.5 @types/react@19.3.3 @types/react-dom@19.3.0
```

---

## 2. 标杆参考站（6 个）

截图颜色受上文提到的强制深色扩展影响，下列学习点只取结构、排版和交互规则。

### 2.1 [Linear for Agents](https://linear.app/agents)

AI Agent 作为同事出现在工作流里的产品页，首屏下方的演示窗口还原了 Agent 回复的界面。

- **回执行**：每条 Agent 回复的卡头写模型徽章（`Opus 5.5`），正文上方一行弱色小字「Worked for 8 sec」。Indie Corp 的每条员工发言照此做一行等宽回执：`agent1qx7…a3f2 · asi1-mini · 3.2s · 已送达`，12px、`ink-3`，放在发言正文下方。PRD 8.1 第 6 条要求的地址、推理来源和耗时，就用这一行承载，地址可点开 Agentverse。
- **上下文事件用一行弱色短句**：「Mobile Triage added to context」只占一行、图标加两段不同明度的文字，不弹任何提示框。用在「已送达」「Blaze 的 uAgent 未响应 12s」「资产已收入知识库」这类过程事件。

### 2.2 [TrustMRR](https://trustmrr.com/)

已验证收入的创业公司数据库与 MRR 排行榜，独立开发者圈的真实产品。

- **排行榜行结构**：序号 / 图标 + 名称 + 一行描述（截断）/ 创始人 / MRR 右对齐等宽 / 环比带箭头与正负色，前三名换成奖牌符号。全球盈利榜照此排：名次、产品名 + 一句话描述、署名、结局等级章、存活天数、终局 MRR、终局现金，所有数字列右对齐。
- **状态符号贴在数字旁**：部分 MRR 数字右侧直接挂一个小三角状态符号，状态信息贴着它修饰的数字，不另开一列。明星 Agent 雇佣榜里外部 Agent 的 `Verified Live uAgent` 徽章同样贴在名字旁边。反面教训：它两侧整排广告卡、通篇等宽字体，不学。

### 2.3 [Plausible Analytics 公开演示](https://plausible.io/plausible.io)

独立开发者做的隐私分析工具，整个看板公开可点。

- **指标条就是图表的切换标签**：顶部 6 个指标格，点哪个，下方大折线图就切到哪个，每格写「数值 + 箭头 + 百分比」。结局页照此做：现金、MRR、口碑、士气 4 格即 Tabs，下方一张 30 天曲线；游戏内右栏账本图同样用这 4 格切换。
- **列表行内嵌比例条**：来源列表的每行标签背后衬一条与数值成比例的浅色条，数字右对齐。用在知识库「按类型筛选」的计数行和明星 Agent 榜的雇佣次数列，不用另画柱状图。

### 2.4 [Universal Paperclips](https://www.decisionproblem.com/paperclips/index2.html)

纯网页的数值经营游戏，整局只有文字、数字和按钮。

- **按解锁逐步出现面板**：开局只有做回形针、调价、买原料几项操作，新的面板随进度逐个出现。D1 的界面只给决策卡、4 项指标和日历；人才市场在第一次有空工位时才在团队区亮出入口；未解锁的工位直接写「MRR ≥ $3,000 解锁」。降低评委第一分钟的阅读量。
- **顶部一行叙事流**：最新事件以一行文字出现在固定位置。Indie Corp 的「账本流水」每天一行（`D12  +$38  新付费 4  流失 1`），位置固定在右栏，新行在上。

### 2.5 [teenage engineering](https://teenage.engineering/)

硬件公司官网，2026 年 12 月首页是一张降临节日历。

- **编号格子日历**：25 个同尺寸格子，编号写在每格右上角，格子之间只用细缝分隔。30 格日历账本条照此：同尺寸、编号小字、按 5 个阶段每 6 格加一道较宽的缝，不用边框把每格包起来。
- **像设备面板一样的控件组**：小号小写标签配大符号，控件尺寸统一。暂停 / 1× / 2× 做成一组固定宽度的「物理键」，按下态用表面明度变化而不是换颜色。

### 2.6 [Emil Kowalski: You Don't Need Animations](https://emilkowal.ski/ui/you-dont-need-animations) + [Rauno Freiberg: Invisible Details of Interaction Design](https://rauno.me/craft/interaction-design)

两篇交互工艺文章，作为动效规范的判定依据。

- **按使用频率决定动不动**（Emil）：一天用上百次的操作不做动画；键盘触发的操作「never animate」；界面动画一般在 300ms 内；Tooltip 首次有延迟，相邻的直接无动画切换。落到本项目：暂停、倍速、语言切换、Tab 切换只做 120ms 的颜色变化；把动效留给一局只出现几次的时刻（拍板盖章、Verified 印章、工位解锁、结局等级）。
- **可打断与手势结束才执行破坏性操作**（Rauno）：动画要能被打断，不能让人等它播完；破坏性操作在手势结束时才生效。决策卡与抽屉的进出必须可打断；私聊抽屉可以下滑关闭，但解雇、放手这类操作只给按钮加确认框，永远不做滑动触发。

建议 Sin 挑选后写入 `.workflow/config.md` 的 Taste Anchors：2.1、2.2、2.3、2.5、2.6。

---

## 3. 风格设计方向

### 3.1 五维度（interface-craft）

- **Product**：评委与路人，多数只玩 1 局、5 到 8 分钟，可能在手机上。核心动作是读员工辩论、在 10 到 12 个决策日拍板、看现金和 MRR 动起来。
- **Character**：精算（每个数字都对得上账）；有输赢的紧张感（现金在烧，跑道在缩）；员工有脾气（他们会争、会走）。
- **World**：公司账簿、银行流水、墙上的日历、办公室座位表、盖章、Agentverse 上的 `agent1q…` 地址。
- **Moments**：关键决策日的「立场逐条抵达 + 拍板盖章」；日终入账的「账本条落一格 + 现金与 MRR 滚动」。次要时刻：外部 Agent 的 Verified 印章；结局等级章。
- **Signature**：30 格日历账本条（见 3.3）。

### 3.2 三个方向对比

| | A「黑字账本」 | B「作战终端」 | C「像素工作室」 |
| --- | --- | --- | --- |
| 隐喻 | 公司账簿 + 人事座位表 | 运维指挥台 + 消息日志 | 俯视角像素办公室 |
| 视觉 | 浅色暖纸面、墨色文字、账本蓝强调、数字右对齐成列、发丝线分区 | 深石墨底、通篇等宽字、日志行、状态灯 | 插画角色在工位上动、暖色、游戏感 |
| 优 | 与「30 天把公司做进黑字」的目标同构；中英日韩长文本可读性好；战报卡与分享图天然是浅色；不依赖美术 | 「真 uAgent」的可信感强，消息 ID 一目了然 | 游戏感最强，2D 工作室最直观 |
| 险 | 需要靠排版和数字节奏撑起游戏感 | 与市面 Agent 观测面板（深色 + 等宽 + 日志）高度同质；深色加大量 CJK 长文本连读 5 到 8 分钟容易疲劳；最容易滑向紫黑霓虹 | 需要 9 个角色 × 5 种状态的美术，没有画师；Sin 禁止用 CSS/SVG 硬画；6.9 天做不完；容易撞已有办公室经营游戏的观感 |
| Name-Swap Test | 通过：账本条、黑字/赤字标记、MRR 解锁工位、`agent1q` 回执行，换到任何别的产品都不成立 | 不通过：换成任一 Agent 监控产品名几乎无违和 | 部分通过：依赖美术，换皮成本低 |
| 工作量 | 低到中 | 低 | 高 |

**推荐 A。** 从 B 借来「每条发言一行等宽回执」的可信度做法，从 C 只借「座位表」的空间结构，不借插画。

### 3.3 定案：「黑字账本」

**核心隐喻**：玩家拿到的是一本 30 天的公司账簿。每天入一行账，赢的条件就是账面「进入黑字」，即每天的订阅收入不低于每天的支出。日文「黒字 / 赤字」、韩文「흑자 / 적자」本身就是盈亏的日常用词，盈利标记在这两种语言里直接用这两个词；中文用「盈利 / 未盈利」，英文用「Profitable / Not yet」。员工坐在一张座位表上，座位多少由 MRR 决定。

**签名细节：30 格日历账本条**

- 顶栏常驻，D1 到 D30 每天一格，按 5 个阶段每 6 格一组，组间缝 8px，格间缝 2px。
- 今天这格用 `accent` 从左到右线性填充，填充进度读取的就是触发日终的那一个时钟，不另开计时器；暂停即停住。
- 过去的格子底部刻 2px 横线：当日净现金流为正用 `profit`，为负用 `loss`。整条读下来就是 30 天的盈亏心电图。
- 关键决策日的格子顶部带一个 4px 缺口；突发危机日的缺口用 `warn-mark`。
- 格子左上角写日期数字，Mono 10px 只在桌面显示，移动端只保留条本身。

**主题策略：只做一套浅色主题，v1 到 v5 不做深色。**

1. 6.9 天里，每个界面已经要在 4 种语言 × 2 种宽度下各验一次；加深色主题就翻倍到 16 次。
2. 战报卡 PNG 与 7 张分享图都是浅色，游戏内外观一致。
3. 账本的世界本来就是纸面。
4. 所有颜色只通过语义 Token 引用，组件里不出现一个十六进制色值；赛后要加深色，只改变量。
5. 根上写 `color-scheme: light`，避免系统深色模式把原生表单控件变深。

### 3.4 色彩 Token

纸面与墨色都带极低饱和的暖调，单看任何一层都不像有颜色。对比度为 WCAG 2 计算值，`P0` 到 `P3` 指 `paper-0` 到 `paper-3`。

**表面阶梯**

| Token | 值 | 用途 |
| --- | --- | --- |
| `paper-0` | `#F4F2EC` | 页面底色 |
| `paper-1` | `#FBFAF6` | 面板：决策卡、抽屉、弹窗、工作室地板、人才卡 |
| `paper-2` | `#EAE7DF` | 悬停、按下、中性选中态、已占用工位底 |
| `paper-3` | `#DEDAD0` | 进度轨道、禁用填充、未解锁工位 |
| `rule` | `ink-1` 10%（`rgb(31 28 23 / 0.10)`） | 分区发丝线 |
| `rule-strong` | `ink-1` 18% | 表头下划线、工位描边、账本条组间分隔 |
| `control-edge` | `ink-1` 50%（约 `#8D8B86`） | 输入框、单选框外框；对 P1 3.26:1，满足 UI 边界 3:1 |
| `scrim` | `ink-1` 32% | 弹窗遮罩 |

**文字三层**

| Token | 值 | 对 P0 / P1 / P2 | 规则 |
| --- | --- | --- | --- |
| `ink-1` | `#1F1C17` | 15.17 / 16.26 / 13.74 | 主文字、数字、主按钮底色 |
| `ink-2` | `#59544B` | 6.71 / 7.20 / 6.08 | 次文字、事件背景、立场正文 |
| `ink-3` | `#6B655B` | 5.16 / 5.53 / 4.67 | 只用于标签、计数、回执行；禁止放在 P3 上（4.14） |
| `on-ink` | `#FBFAF6` | 对 `ink-1` 16.26 | 主按钮文字 |

**强调色与语义色**

| Token | 文字色 | 浅底 `*-soft` | 文字对 P0 / P1 | 文字对浅底 | 用途 |
| --- | --- | --- | --- | --- | --- |
| `accent` 账本蓝 | `#2B4CC4` | `#E4E8F7` | 6.39 / 6.85 | 5.86 | 今天的格子、选中的决策选项、聚焦环、链接、MRR 曲线、拍板章；白字在其上 7.16 |
| `profit` 盈利绿 | `#177348` | `#DFEEE5` | 5.24 / 5.61 | 4.88 | 正增量、盈利标记、A 级章、账本条正线 |
| `warn` 警戒琥珀 | `#8F5400` | `#F6EAD2` | 5.46 / 5.85 | 5.13 | 跑道 ≤ 7 天、心情 < 35、外部员工失联提示 |
| `warn-mark` | `#B87A0A` | | 对 P1 3.45 | | 只用于图标、刻线、描边等非文字图形 |
| `loss` 破产红 | `#B3312A` | `#F6E0DD` | 5.53 / 5.93 | 4.90 | 负现金、负增量、F 级章、冲突连线、生成失败 |
| `verified` 验证蓝绿 | `#0B6B70` | `#DAECEC` | 5.60 / 6.00 | 5.13 | `Verified Live uAgent` 徽章、握手通过 |

用色规则：

- 账本蓝的色相约 227°，属于钴蓝，不是紫蓝。全屏面积不超过几个百分点：今天的格子、选中项、聚焦环、一条曲线。
- 主按钮是墨色底 + 纸色字（「开局」「确认拍板」），像钢笔签字，不用账本蓝做大面积按钮。
- `profit` 与 `loss` 的相对亮度只差 0.119 对 0.129，红绿色弱用户分不出。所以任何盈亏都必须同时带符号或文字：`+$38` / `−$120`，`▲` / `▼`，「盈利 / 未盈利」。只靠颜色表达状态一律算缺陷。
- 中文和韩文的股市习惯是红涨，与本方案红为亏损相反。不按语言翻转颜色，因为红在本游戏里同时承担破产与危险的含义；靠上一条的符号冗余消除歧义。
- 禁止渐变、发光、彩色阴影、霓虹描边、半透明玻璃卡。

**图表配色**：MRR 线 `accent` 2px；现金线 `ink-2` 1.5px；盈亏线（当日支出 × 30）`ink-3` 1px 虚线 `4 4`，右端标注「盈亏线 $9,000」；零线 `rule-strong`。MRR 越过盈亏线那一天是图上唯一的高亮点。

**等级章配色**：S `accent`，A `profit`，B `ink-1`，C `ink-3`，F1 / F2 / F3 `loss`。

### 3.5 排版、间距、圆角、层级

**字号层级**（字重只用 400、500、600）

| Token | 字号 / 行高（拉丁） | CJK 行高 | 字重 | 用途 |
| --- | --- | --- | --- | --- |
| `meta` | 12 / 16 | 18 | 400 | 标签、计数、回执行、单元格日期；全站最小字号 |
| `small` | 13 / 20 | 20 | 400 | 次要说明、效果标签 |
| `body` | 14 / 22 | 24 | 400 | 正文、立场、私聊 |
| `emph` | 16 / 24 | 24 | 500 | 选项标题、员工姓名、移动端指标数值 |
| `title` | 20 / 28 | 30 | 600 | 区块标题、移动端事件标题 |
| `headline` | 24 / 32 | 34 | 600 | 桌面事件标题、页面标题 |
| `figure` | 32 / 36 | 36 | 500 | 桌面指标数值 |
| `display` | 56 / 60（移动 40 / 44） | 1.2 倍 | 500 | 首页主标题、结局名 |
| `stamp` | 112 / 1 | | 600 | 结局等级字母 |

- 标题用 `text-wrap: balance`，段落用 `text-wrap: pretty`。
- 不用全大写加宽字距的标签；`Verified Live uAgent` 是 PRD 规定的专名，按原样书写。
- 斜体不用于强调，用字重或颜色。

**间距（4px 网格）**：`4, 8, 12, 16, 20, 24, 32, 40, 48, 64`。Tailwind 写 `--spacing: 4px`，只用整数倍；`0.5`（2px）只允许出现在账本条格缝和小控件内部。

| 场景 | 值 |
| --- | --- |
| 控件内边距 | 8 到 12 |
| 同组行间距 | 8 |
| 组与组 | 16 到 24 |
| 区块之间 | 32 到 48 |
| 页面边距 | 桌面 24，移动 16 |
| 顶栏高度 | 桌面 56，移动 48 |
| 触控目标 | 移动端不小于 40×40 |
| 行高 | 紧凑 32，默认 36，触控 44 |

**圆角**：`4` 徽章、标签、键帽、账本条格子；`8` 按钮、输入框、列表行、工位；`12` 人才卡、选项组容器；`16` 决策卡、抽屉、弹窗、工作室地板；头像令牌与状态点用整圆；印章用 `8` 加 2px 描边。嵌套时内圆角 = 外圆角 − 内边距，最小 4。

**层级**：靠表面明度差和发丝线，不靠阴影。只有两档阴影：`pop` = `0 1px 2px rgb(31 28 23 / 0.06)`（按钮、令牌），`float` = `0 12px 32px rgb(31 28 23 / 0.12)`（弹窗、抽屉、Popover）。

**禁止盒子套盒子**：左右栏不加框，只用标题和留白分区；决策卡是唯一一层面板，里面的 3 个选项是用发丝线分隔的行，不是 3 张卡。

### 3.6 信息架构与页面骨架

**页面清单**

| 路由 | 页面 | 关键约束 |
| --- | --- | --- |
| `/` | 首页：点子输入 + 4 个预设 + 继续上局 | 390×844 首屏内看得到 4 个预设 |
| `/play` | 开局阵容 → 经营主界面 → 结局页（同一路由，按对局状态切换） | 阵容页的「开局」按钮固定在底部，不滚动就能点到，保证 2 次点击到 D1 |
| `/leaderboard` | 全球盈利榜 / 明星 Agent 雇佣榜（Tabs） | 数字列右对齐 |
| `/list-agent` | 挂牌表单 + 握手验证 | 失败原因写在出错的那一步 |
| `/r/:id` | 分享页 | OG 元信息由 Pages Functions 注入 |

**经营主界面，宽屏 1440**（内容最大宽 1440，边距 24）

```
┌─────────────────────────────────────────────────────────────────────────────────────────┐ 56
│ RelayPost · 阶段 2 首批付费破冰 │ D7/30 ▕▇▇▇▇▇▇┊▇░░░░░┊░░░░░░┊░░░░░░┊░░░░░░▏ │ ‖ │1×│2×│ │ 知识库 12 │ 文A ZH │ [状态位] │
├─────────────────────────────────────────────────────────────────────────────────────────┤ 88
│ 现金 $3,412   跑道 34 天 │ MRR $1,240   盈利 ▲ │ 口碑 58  +2 │ 士气 66  −1 │ 日收入 $41 · 日支出 $100 · 付费 43 · 私聊 2/3 │
├──────────────────┬──────────────────────────────────────────────┬──────────────────────┤
│ 团队  3/4 工位    │ [v3] 工作室座位表（高 280）                    │ 账本                  │
│ ○ Mira  设计  ▆▆▆ │                                              │ [现金|MRR|口碑|士气]  │
│ ○ Blaze 增长  ▆▆░ │ 今日：决策卡 / 今日概况                        │ 30 天曲线 + 盈亏线    │
│ ○ Juno  客户  ▆▆▆ │                                              │ 流水：D7 +$12 …       │
│ ◌ 空工位 · 招聘    │                                              │ 最新资产 3 条         │
│ [锁] MRR ≥ $3,000   │                                              │                      │
│ [人才市场]         │                                              │                      │
└──────────────────┴──────────────────────────────────────────────┴──────────────────────┘
       320                         自适应（约 664）                          360
```

断点：≥ 1280 三栏；1024 到 1279 两栏（团队 300 + 主舞台，账本移到舞台下方）；640 到 1023 单栏，团队区改为两列网格；< 640 移动单栏，工作室收成头像行。Tailwind 断点写 `--breakpoint-sm: 40rem; --breakpoint-md: 64rem; --breakpoint-lg: 80rem;`。

**决策卡（桌面，位于主舞台内，不做模态）**

```
┌ D7 · 定价拍板 ─────────────────────────────────────────────────────┐
│ RelayPost 的候补名单有 412 人，今天要定价……（事件背景，ink-2）       │
├────────────────────────────────────────────────────────────────────┤
│ ◉ A 低价走量 $9/月                                  现金  $0       │  ← 选项行，高度固定
│   获客 ▲  流失 ▲                     Blaze 擅长此方向 · 收益 ×1.29 │
│   「RelayPost 的用户是独立开发者，$9 才是冲动价……反对 C」（3 行截断）展开 │
│   agent1qx7…a3f2 · asi1-mini · 3.2s · 已送达                      │
├────────────────────────────────────────────────────────────────────┤
│ ○ B 标准订阅 $29/月  …  思考中 · 7s（同样高度的占位）               │
├────────────────────────────────────────────────────────────────────┤
│ ○ C 专业高价 $79/月  …  无人支持 · 收益 ×0.60                       │
├────────────────────────────────────────────────────────────────────┤
│ 已选 A 低价走量                                     [ 确认拍板 ⏎ ] │  ← 底栏 sticky，高 64
└────────────────────────────────────────────────────────────────────┘
```

- 立场直接放在对应选项行里，但每行从一开始就为立场预留 3 行正文 + 1 行回执的高度，立场到达只替换占位内容，不改变行高，下方选项不会被推走。
- 「展开」用 Popover 显示全文，不在原地撑开。
- 决策卡不做模态的理由：PRD 5.4 第 6 条要求决策期间可以查看知识库；在主舞台内渲染，桌面与移动是同一个组件。卡片出现时焦点移入第一个选项；雇佣、解雇按钮禁用并在 Tooltip 写原因。
- 键盘：方向键在选项间移动（RadioGroup），`Enter` 确认。

**经营主界面，窄屏 390×844**

```
┌──────────────────────────────────────┐ 48  sticky
│ D7/30  阶段2  │ ‖ │1×│2×│ [书]12 │ 文A │
├──────────────────────────────────────┤ 4   30 格账本条（细条形态）
├─────────┬─────────┬────────┬─────────┤ 64  sticky 指标条
│ 现金     │ MRR     │ 口碑    │ 士气     │
│ $3,412  │ $1,240  │ 58     │ 66      │
│ 跑道 34天│ 盈利 ▲  │ +2     │ −1      │
├─────────┴─────────┴────────┴─────────┤
│ [v3] 头像行：8 个 40px 令牌 + 状态角标   │ 64
│ 今日 / 决策卡（单栏全宽）               │
│ 团队（含人才市场入口、私聊按钮常显）     │
│ 账本（曲线 + 流水）                     │
├──────────────────────────────────────┤
│ 决策日：已选 A  ·  [ 确认拍板 ]          │ 56 + 安全区  sticky
└──────────────────────────────────────┘
```

- 顶部吸顶合计 116px，正文可视约 670px。
- 不做底部 Tab 栏，单栏按「今日 → 团队 → 账本」顺序排；知识库入口在顶栏。
- 指标条 4 格等宽（约 84px），数值 16px，最长的 `-$12,480` 约 70px，放得下。
- 抽屉（私聊、知识库、人才市场、员工详情）在移动端都从底部升起，最高 `85dvh`。

**固定锚定、不许被推动的控件清单**

| 控件 | 锚定做法 |
| --- | --- |
| 日期标签 `D7/30` | Mono，`width: 6ch`，按最长的 `D30/30` 预留 |
| 暂停 / 继续 | 同一个按钮只换图标和 `aria-label`，桌面 32×32，移动 40×40 |
| 1× / 2× | ToggleGroup，两段各固定 40px 宽 |
| 语言切换 | `languages` 图标 + 两字母代码 `ZH/EN/JA/KO`，Mono，固定 64px；菜单里写各语言自称 |
| 知识库按钮 | 计数 `min-width: 3ch`，等宽数字 |
| 系统状态位 | 顶栏右端常驻一个空位（桌面 200px 文字位，移动 24px 图标位 + Popover），承载「AI 服务暂时不可用」「AI 额度已用完」，出现时不推动任何东西 |
| 4 项指标 | CSS Grid 等分列，数值容器 `min-width: 9ch`，等宽数字；绝不用按内容伸缩的 flex 行 |
| 私聊剩余 `2/3` | `3ch` 固定 |
| 决策选项行 | 立场区按 3 行正文 + 回执行预留高度；「思考中 · 7s」计数 `4ch` 固定 |
| 确认拍板 | 卡片底栏右端固定，`min-width: 176px`；左侧「已选 …」和「选择后现金为负」警告在底栏内 2 行截断，底栏高度不变 |
| 开局阵容页「开局」 | 底部 sticky 条右端固定；「这支队伍没人负责增长」提示放在按钮上方预留的一行里 |
| 招聘 / 解雇 / 私聊按钮 | 位于行尾固定列；状态文字变长只截断，不推按钮 |
| 结局页按钮组 | 「导出 Markdown」旁的「2 份生成中」计数 `min-width: 6ch` |
| 握手验证「重试」 | 与「提交」同一位置互换，不另起一行 |

**长文本**：产品名最长 40 字符，顶栏 `max-width: 240px` 省略号截断、`title` 放全名；描述 200 字符在卡片里最多 2 行。每个界面验收时，要用 4 种语言里最长的文案在 390px 下各看一遍，不允许裁切和重叠。

### 3.7 Motion 弹簧 Token

| Token | 写法（`motion/react`） | 用途 |
| --- | --- | --- |
| `press` | 按下 `scale: 0.97`，`{ type: "spring", visualDuration: 0.12, bounce: 0 }` | 按钮、令牌按下 |
| `enter` | `{ type: "spring", visualDuration: 0.36, bounce: 0.12 }`，`y: 8 → 0`、`opacity: 0 → 1` | 立场抵达、资产填入、流水新行、决策卡出现 |
| `figure` | `{ type: "spring", visualDuration: 0.6, bounce: 0 }`（2× 时 0.4） | 现金、MRR、口碑、士气的数字；**金额不回弹**，回弹会让人看到不存在的数值 |
| `stamp` | `{ type: "spring", visualDuration: 0.28, bounce: 0.4 }`，`scale: 1.35 → 1`、`rotate: -12° → -6°`；`opacity` 单独 80ms 线性 | 拍板章、Verified 印章、结局等级章 |
| `unlock` | `{ type: "spring", visualDuration: 0.3, bounce: 0.3 }` | 锁图标翻开、工位亮起 |
| CSS 过渡 | `cubic-bezier(0.22, 1, 0.36, 1)`；悬停与切换 120ms，Popover/Tooltip 160ms，抽屉与弹窗 240ms | Base UI 浮层进出、颜色变化 |

全局规则：

- `<MotionConfig reducedMotion="user">` 包住应用：开启「减少动态效果」时位移和缩放关闭，只保留透明度；数字直接跳到终值。
- 只动 `transform` 和 `opacity`，不动 `width`、`height`、`top`、`left`、`margin`。
- 一局里会被点几十次的控件（暂停、倍速、语言、Tab、知识库筛选）只做 120ms 的颜色或表面变化。
- 不做常驻循环动画。只有两处「活状态」可以循环：工作中的工位进度线（跟随日历）和警报图标的 1.2 秒明暗呼吸，同屏最多一个呼吸元素。
- 所有日终动画时长不超过当天时长（1× 为 2 秒，2× 为 1 秒），与 PRD 5.2 一致。

### 3.8 关键微交互规格

| 时刻 | 触发 | 表现 | 时长与弹簧 |
| --- | --- | --- | --- |
| 开局入场 | 点「开局」 | 顶栏与指标条淡入；30 格账本条用一个从右往左收的裁切遮罩整体画出；D1 决策卡 `enter` 升起；任何点击或按键立即跳到终态 | 账本条 400ms，决策卡延后 200ms，总计 ≤ 700ms |
| 日历推进 | 每天 | 今天的格子 `scaleX` 线性填充；日终时该格刻上正负线（120ms 淡入），下一格开始填充 | 线性，等于当天时长 |
| 阶段横幅 | 进入新阶段 | 主舞台顶部一条 40px 横幅「阶段 3 · 团队扩招与增长」，`y: -8 → 0` 淡入，2 秒后淡出；`pointer-events: none`，不盖住任何控件 | 2 秒，日历不暂停 |
| 现金 / MRR 滚动 | 日终结算 | MotionValue 从旧值走到新值，格式化后写入文本；指标下方显示当日增量 `+$38`，带符号和颜色，保留到下一次结算 | `figure` |
| 首次盈利 | `MRR / 30` 首次不低于日支出 | MRR 格下方一条 1px `profit` 线 `scaleX: 0 → 1`，标记从「未盈利」换成「盈利 ▲」；曲线图在越线那天点亮一个点 | 400ms，一局一次 |
| 现金告急 | 跑道 ≤ 7 天 | 现金格的跑道文字变 `warn`，加 `triangle-alert` 图标；≤ 5 天进入警报态（见 3.9） | 静态，无闪烁 |
| 立场等待 | 请求发出 | 选项行立场区显示「思考中 · 7s」，秒数每秒跳一次，回执行显示「发送中」 | 计数不做动画 |
| 立场抵达 | 收到回复 | 占位淡出，正文 `enter` 升入；回执行「发送中 → 已送达 → 3.2s」交叉淡入。**不做逐字打字效果**，uAgent 是整段回复，假装流式是在编造过程 | `enter`；多条按真实到达时间先后出现，不人为错开 |
| 发言未送达 | 重试后仍失败 | 立场区换成「发言未送达」+「重试」按钮，位置与高度不变 | 120ms |
| 拍板 | 确认 | 选中行右上角盖一枚 `accent` 色章「已拍板 · D7」（`stamp` 图标 + 文字，描边圆角 8），其余两行降到 60% 透明度；1 秒后决策卡收起（PRD 5.4 第 10 条），流水新增一行 | `stamp`，收起用 `enter` 反向 |
| 工位解锁 | 日终 MRR 跨档 | 锁定行的 `lock` 翻成 `lock-open`（`rotate: -12° → 0`），虚线描边变实线，文字从「MRR ≥ $3,000 解锁」变「空工位 · 招聘」，招聘按钮淡入；每位员工的心情条上浮现「+8」上升 8px 后淡出 | `unlock`；「+8」900ms |
| 雇佣 / 离开 | 名单变化 | 团队列表用 `layout` 平滑重排；新员工行 `enter` 进入；离开见 3.9 | `enter` |
| 私聊 | 打开抽屉 | 抽屉 CSS 过渡进入；答复到达同立场抵达；「收入知识库」点击后按钮文字换成「已收入」，知识库计数 +1 | 240ms / `enter` |
| 外部 Agent 握手 | 提交挂牌 | 5 步纵向步骤表：格式、查重、解析地址、Ping、试面试。当前步显示已用时 / 时限（`4.2s / 25s`）和一条按真实耗时线性增长的细进度条；每步通过时 `check` 图标 `stamp` 弹入 | 进度条线性；图标 `stamp` |
| Verified 印章 | 第 5 步通过 | 预览卡右上角盖 `verified` 色印章：`badge-check` 图标 + `Verified Live uAgent` + 验证时间（Mono 12）；随后卡片状态变「已上架」 | `stamp` |
| 握手失败 | 任一步失败 | 该步行变 `loss`，写明失败原因（PRD 11.2 的 6 种之一）；「提交」原位换成「重试」 | 120ms |
| 结局揭晓 | 进入结局页 | 等级章 `stamp` 盖下；结局名与触发条件淡入；复盘官区域先显示「Roast 正在写复盘 · 9s」，到达后 `enter` 填入，不阻塞其他按钮 | `stamp` + `enter` |
| Toast | 系统提示 | 桌面左下，移动端顶部指标条下方；永远不盖住确认拍板条和开局按钮 | 160ms |

### 3.9 v3 2D 工作室：座位表与 5 种必做状态

**桌面布局**：主舞台顶部一块 `paper-1` 地板（圆角 16，高 280），8 个工位按 2 行 × 4 列固定排布，位置由工位序号决定，入职离职不重排其他人。

| 工位状态 | 表现 |
| --- | --- |
| 未解锁 | `paper-3` 底，虚线 `rule-strong` 描边，`lock` 图标 + 「MRR ≥ $6,000」 |
| 已解锁空位 | 实线描边，「空工位」+ 招聘入口 |
| 有人 | `paper-2` 底；48px 头像令牌（默认姓名首字母，Sin 提供立绘后替换）、姓名、岗位图标、4px 心情条（Base UI Meter）；整块是一个按钮，点开员工详情 |

岗位图标（Lucide）：Atlas `code`，Mira `pen-tool`，Blaze `trending-up`，Juno `heart-handshake`，Lex `scale`，Pip `sprout`，Rex `briefcase`，Nova `brain-circuit`，Forge `server-cog`。外部员工继承所选岗位的图标。

**5 种必做状态**

| 状态 | 桌面座位表 | < 640px 头像行（40px 令牌 + 16px 角标） |
| --- | --- | --- |
| 工作中 | 工位底边一条 2px `accent` 进度线，与当天日历同步填充；岗位动词小字（如「写代码」「跑投放」「回工单」「盯监控」，4 语） | 令牌底部 2px 进度弧，同步日历 |
| 思考中 | 工位上方气泡「思考中 · 7s」，`accent-soft` 底，秒数实时 | 令牌外 2px `accent` 圈 + 令牌下方 `7s` |
| 争论 | 气泡写「支持 B · 反对 A」；两个对立倡议者工位之间画一条 SVG 连线（`ink-2` 1.5px）。冲突组合同为倡议者时：连线改 `loss` 2px，中间标「冲突」，两个工位各做一次 `x: [0, -3, 3, -2, 2, 0]` 的 400ms 抖动，只抖一次 | `swords` 角标 + 选项字母；冲突组合时令牌外圈变 `loss` |
| 警报 | 整块地板描边改 2px `warn`（跑道 ≤ 5 天）或 `loss`（突发危机日），顶部一条 `warn-soft` / `loss-soft` 横带写「现金告急 · 跑道 4 天」，横带左侧 `siren` 图标 1.2 秒明暗呼吸；地板底色不变 | 头像行上方同样的横带 |
| 离职 | 令牌挂 `package` 角标、降到 50% 透明度，沿 x 轴滑向地板右侧「门口」并淡出（900ms），工位变空并写「Blaze 已离开 · D19」 | 令牌挂 `package` 角标，下移淡出 |

**加分 4 种（时间不够就只在员工卡片上写文字，PRD 12.2）**：低落（心情条变 `loss`，`cloud-rain` 角标）；庆祝（地板横带写里程碑，所有令牌同时上跳 6px 一次，不放彩纸）；入职（离职的反向，从门口走到工位）；失联（令牌 50% 透明，`wifi-off` 角标 +「请假」）。

所有状态切换都发生在工位或横带内部，不改变工位尺寸，不覆盖招聘、私聊等按钮（PRD 12.2）。

### 3.10 战报卡 1200×630 版式

```
┌──────────────────────────────────────────────────────────────────────────┐
│ 48                                                                        │
│  RelayPost（48/56 600）                                  ┌──────────┐     │
│  写一次产品更新，自动改写成……（22/32 ink-2，2 行截断）    │    A     │ 160×160│
│                                                         └──────────┘ −6°  │
│  ┌ 30 天曲线 680×240：MRR accent 3px / 现金 ink-2 2px / 盈亏线虚线 ┐ 现金 │
│  │                                                               │ MRR  │
│  └───────────────────────────────────────────────────────────────┘ 口碑 │
│  ○M Mira  ○B Blaze  ○J Juno  ○R Rex（40px 令牌 + 姓名）               士气 │
│  Indie Corp · D30 · seed 2918374 · 冲破 $10K MRR 的独立标杆（Mono 16 ink-3）│
└──────────────────────────────────────────────────────────────────────────┘
```

底色 `paper-1`，四周边距 48；文字用结算时的界面语言；所有颜色取自同一份 Token。

### 3.11 需要 Sin 提供的图片素材

按 Sin 规则，需要图的地方不硬画。本方案在没有任何素材时也完整可用，下面是能拿到就更好的清单：

| 素材 | 规格 | 没有时的兜底 |
| --- | --- | --- |
| 10 个角色头像（9 名官方员工 + 复盘官 Roast） | 512×512 PNG 或 WebP，透明底，同一画风，头肩构图 | 姓名首字母令牌 |
| 外部员工通用头像 | 同上 1 张 | 首字母令牌 |
| 7 张结局分享图（S、A、B、C、F1、F2、F3） | 1200×630，图上不放本地化长文案（PRD 14.3） | 用战报卡渲染函数生成纯排版版本 |
| 站点 Logo / favicon | SVG 或 512px PNG | 文字标「Indie Corp」+ 字母 favicon |

### 3.12 写进 `TechStack.md` 的 UI 视觉护栏

```md
## UI 视觉护栏（UI Agent 自守，Reviewer / Sweep 按此验收）

1. 只有浅色一套主题。组件内不出现任何十六进制色值、rgb() 或 Tailwind 默认色名；`@theme` 以 `--*: initial;` 开头，只定义风格定案里的 Token。
2. 文字只有 ink-1 / ink-2 / ink-3 三层；ink-3 只用于标签和计数，且不放在 paper-3 上。
3. accent 账本蓝只用于：今天的日历格、选中项、聚焦环、链接、MRR 曲线、拍板章。主按钮用 ink-1 底。
4. 任何盈亏、涨跌、成败都同时带符号或文字（+/−、▲/▼、盈利/未盈利），禁止只靠颜色。
5. 禁止渐变、发光、彩色阴影、霓虹描边、玻璃卡、彩纸特效、emoji 图标、AI 闪光图标。
6. 间距只用 4px 整数倍（4/8/12/16/20/24/32/40/48/64）；圆角只用 4/8/12/16 和整圆；嵌套内圆角 = 外圆角 − 内边距。
7. 不做盒子套盒子：分区靠标题、留白和发丝线；决策卡是唯一一层面板，选项是行不是卡。
8. 全站 font-variant-numeric: tabular-nums；金额统一 en-US 美元格式；数字列右对齐。
9. 字重只用 400/500/600；最小字号 12px；CJK 不加字距；切语言同步改 <html lang>。
10. 固定锚定：3.6 节清单里的控件位置不随动态内容变化，Sweep 用连续点击验证。
11. 动态内容（立场、计时、资产、系统状态）只在预留尺寸的容器里替换，不改变容器尺寸。
12. 动效只动 transform 和 opacity；高频控件只做 120ms 颜色变化；金额数字不回弹；不做常驻循环，警报呼吸同屏最多一个；全部尊重 prefers-reduced-motion。
13. 不伪造过程：不做打字机假流式；进度条只表示真实耗时；没有的数据不编造。
14. 浮层、焦点陷阱、键盘操作一律用 Base UI，禁止手写浮层；纯图标按钮必须有 aria-label；焦点环可见（2px accent，外偏移 2px）。
15. 每次 UI 提交前，在 1440 和 390 两个宽度、4 种语言里最长文案下真实渲染自查，并关闭会改色的浏览器扩展。
```

---

## 4. 交给 Main 的前端数据契约提醒

只列 UI 落地依赖、PRD 已有但需要确认字段形状的部分，不越权改后端：

1. 每日净现金流（PRD 6.1「当日净现金流」）逐日可读，用于账本条刻线和流水。
2. 每条 uAgent 文本带：`messageId`、`address`、`inferenceSource`（如 `asi1-mini` 或 `cf:<模型名>`）、`latencyMs`、`ackAt`（收到回执的时间，可空）、`requestedAt`（用于「思考中 · Ns」计时）、`lang`。
3. 日历时钟暴露「当天开始时间 + 是否暂停」，UI 的进度填充读同一个时钟，不另起计时器。
4. 握手验证按步骤推送事件：步骤序号、开始时间、结果、失败原因枚举（PRD 11.2 的 6 种）。

## 5. 待 Sin 确认

1. 风格方向定为 A「黑字账本」。
2. v1 到 v5 只做浅色一套主题。
3. Motion 锁 `14.14.0`，v5 前不升 15.x。
4. 3.11 的角色头像与分享图能否找 UI 要；要不到就按兜底方案做。
5. 2.x 中哪些参考站写入 Taste Anchors（建议 2.1、2.2、2.3、2.5、2.6）。

## 6. 来源

版本号来自 2026-12-13 对 `https://registry.npmjs.org/<包名>` 的直接查询。其余来源：

- [Base UI 发布记录](https://base-ui.com/react/overview/releases)、[Base UI 快速开始](https://base-ui.com/react/overview/quick-start)、[Base UI 动画指南](https://base-ui.com/react/handbook/animation)
- [Motion CHANGELOG](https://github.com/motiondivision/motion/blob/main/CHANGELOG.md)、[Motion 过渡与弹簧文档](https://motion.dev/docs/react-transitions)
- [Tailwind CSS v4 升级指南](https://tailwindcss.com/docs/upgrade-guide)、[Tailwind CSS 主题变量](https://tailwindcss.com/docs/theme)
- [InfoQ：React Router v8](https://www.infoq.com/news/2026/08/react-route-v8/)
- [Paraglide JS for React](https://paraglidejs.com/en/react)
- [shadcn/ui 2026-07 改默认 Base UI](https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default)
- [Lucide 1.0 移除品牌图标（DEV Community）](https://dev.to/davekurian/lucide-10-removes-brand-icons-and-optimizes-bundle-size-for-millions-of-projects-3n96)
- [Vite 8 + Rolldown 迁移（Certificates.dev）](https://certificates.dev/blog/migrating-to-vite-8-rolldown)
- 参考站：[Linear for Agents](https://linear.app/agents)、[TrustMRR](https://trustmrr.com/)、[Plausible 演示](https://plausible.io/plausible.io)、[Universal Paperclips](https://www.decisionproblem.com/paperclips/index2.html)、[teenage engineering](https://teenage.engineering/)、[Emil Kowalski](https://emilkowal.ski/ui/you-dont-need-animations)、[Rauno Freiberg](https://rauno.me/craft/interaction-design)
- 看过但不推荐：[Mercury](https://mercury.com/)（首页是营销光效大图，与产品界面无关）、[Baremetrics Open Startups](https://baremetrics.com/open-startups)（通用插画落地页）、[Stripe Press](https://press.stripe.com/)（重图像书店）。
