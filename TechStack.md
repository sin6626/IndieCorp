# Indie Corp 技术栈与视觉定案（`TechStack.md`）

- 状态：已锁定（2026-12-13，合并 Main Agent 后端架构建议与 UI Agent 阶段 2 调研方案「黑字账本」，按 Sin 授权采纳全部推荐项）。
- 唯一需求真相源：[PRD.md](./PRD.md)（v1.0 已冻结）。
- 详细视觉设计规格与 Token 全表：[.workflow/reports/ui-stage2-style-proposal.md](./.workflow/reports/ui-stage2-style-proposal.md)（按 Sin 拍板跳过 Ryugi 画板，仅主动要求扣细节时再启）。

---

## 1. 仓库与工作区结构（pnpm Monorepo + Python `uv`）

- 包管理硬规：Node 侧一律使用 `pnpm`（严禁 `npm` / `npx`），前端依赖使用 `pnpm add -E` 精确锁定版本；Python 侧使用 `uv` 锁定 `uv.lock`。
- 目录规划：
  - `packages/engine`：纯 TypeScript 确定性经营引擎（无 IO、无浏览器/Node 专有依赖），供 `apps/web`、批量模拟脚本与 Cloudflare Pages Functions 榜单重放直接共用。
  - `apps/web`：前端 SPA 应用（React + Vite + Tailwind + Base UI + Motion）与 Cloudflare Pages Functions（`functions/`，承载榜单 API、`/r/:id` OG 元信息注入）。
  - `services/agents`：Python 3.12 编排服务与 Fetch.ai uAgents `Bureau`（FastAPI + uvicorn + 10 个官方 Chat Protocol uAgent + SQLite WAL）。
  - `tools/reference-sim`：PRD 数值校准参考模拟器（Python，已入库，作为 `packages/engine` 逐日对拍基准）。

---

## 2. 确定性引擎（`packages/engine`）

- 语言与构建：TypeScript（由 monorepo 根目录统一锁定），ESM 纯函数包，零运行时外部依赖。
- 确定性随机：使用固定算法种子伪随机数（如 `mulberry32`），保证同一种子 + 同一操作日志在浏览器、CLI 批量模拟与 Cloudflare Pages Functions 重放中逐日指标 100% 一致。
- 面向前端的必供数据契约（对齐 UI 调研第 4 节）：
  1. 每日净现金流与每日指标快照序列（供 30 格日历账本条刻线、账本流水、30 天曲线与盈亏线使用）。
  2. 每条 uAgent 文本元数据：`messageId`、`address`、`inferenceSource`（如 `asi1-mini` 或 `cf:<model>`）、`latencyMs`、`ackAt`（可空）、`requestedAt`、`lang`。
  3. 日历时钟暴露「当天开始时间戳 + 倍速 + 是否暂停」，UI 进度条与日终结算读取同一时钟源，绝不另起第二计时器。
  4. 外部 Agent 握手验证按 5 步推送结构化事件（步骤序号、开始时间、结果、PRD 11.2 规定的 6 种失败原因枚举）。

---

## 3. 后端编排服务与 Fetch.ai uAgents（`services/agents`）

- 运行时与环境：Python 3.12，`uv` 管理虚拟环境与锁定版本（动笔前先核对官方 `shipmas-starter/fetch-agent` 依赖组合，规避 `httpx` / `openai` / `uagents` 跨版本破坏性变更）。
- 服务架构（单容器最低运维）：
  - FastAPI + uvicorn 对外提供 HTTP API 与 SSE 推送，与 uAgents `Bureau` 运行在同一容器/进程中。
  - 编排服务拥有 1 个独立 uAgent 身份，同进程 `Bureau` 托管 10 个官方 uAgent（9 名可雇佣员工 + 1 名不可雇佣复盘官 `Roast`，共用同一份代码模板 + 10 组锁定 `AGENT_SEED` 与人设配置）。
  - **统一 Fetch.ai Agent Chat Protocol**：全部 10 个官方 uAgent 与外部挂牌 uAgent 走同一套协议；官方 Agent 收到用户消息后立即回 `ChatAcknowledgement`，受 `asyncio.wait_for`（默认 15 秒 SLA，推理超时 12 秒）保护，推理来源与耗时写入 `MetadataContent`。
  - 提交主 Agent 默认为 `Blaze`（可由 Sin 在锁种上线前微调），接入官方 `fetch_users_ping.py`（HMAC-SHA256 `channel: fetch`）：仅对 ASI:One 直连真实用户上报，发送方为编排服务本身时不上报（网页玩家由伴侣页 `/u.js` 统计）。
- 推理与全局降级：
  - 主推理：通过 `httpx` 调用 `ASI:One` OpenAI 兼容接口（`https://api.asi1.ai/v1/chat/completions`），员工用低延迟模型（`asi1-mini`），复盘官可用更强模型（`asi1`）。
  - 兜底推理：单次 `ASI:One` 失败（429/5xx/超时）即刻本次切 Cloudflare Workers AI OpenAI 兼容接口，并在进程内按 API Key 全局记 10 分钟共享降级状态，无需 Redis；每条发言的 `MetadataContent` 与前端回执行诚实标注实际推理来源，绝不造假。
  - 本地无 Key 自测纪律：开发/测试未配置外部密钥时，允许通过明确环境变量显式开启本地模拟推理/回环通道用于自动化单测与 UI 渲染验证，界面与回执行须如实标注为本地测试来源，严禁在生产默认开启或静默冒充 `ASI:One`。
- 网页通信接口：
  - `POST /api/session`：服务端签发带 HMAC 签名的对局会话（附种子与配额上限），执行每 IP 每小时 6 局开局限流。
  - `POST /api/requests`：提交面试、立场、资产、私聊、复盘、外部挂牌握手请求，服务端统一执行单局 120 次上限、每 IP 速率、全局每日预算与并发队列。
  - `GET /api/sessions/:id/events`：SSE 推送回执、到达文本、耗时、推理来源与握手步骤事件。
  - `GET /api/health`：返回进程与 uAgents 运行状态（HTTP 200）。
  - 管理下架接口：带管理令牌的 `POST /api/admin/agents/:address/delist`，一条 `curl` 写库，人才市场缓存 ≤ 5 秒，保证 10 秒内下架。
- 持久化：SQLite（WAL 模式）存对局会话、配额与每日预算计数、外部 Agent 挂牌档案与 10 分钟在线缓存、服务端真实雇佣次数统计、消息 ID 审计日志。
- 出站安全（防 SSRF 与注入）：外部挂牌仅收 `agent1q...` 地址，删除任意 HTTP 端点入口；解析 Almanac 端点后仅允许公网 HTTPS，拒绝环回/私网/链路本地地址，不跟随重定向；单条入站先查字节上限（初值 16 KB）再解析；丢弃不匹配在途请求的消息；每请求仅取第 1 条文本回复，忽略非文本且永不抓取资源 URI；外部回复严禁进入任何官方 Agent（含复盘官）提示词。
- 部署目标（需 Sin 放行后执行）：Railway 或 Fly.io 单实例（512MB~1GB 内存 + 持久卷 + 健康检查）。

---

## 4. 前端与异步榜单（`apps/web` + Cloudflare Pages Functions）

- 运行时与路由：React `19.3.1`、`react-dom` `19.3.1`、`react-router` `8.5.4`（SPA 声明式路由，只装 `react-router`，不装 `react-router-dom`）。
- 构建：Vite `8.4.2`、`@vitejs/plugin-react` `6.3.1`（不引 Babel 插件，构建配置使用 `rolldownOptions`）。
- 样式：Tailwind CSS `4.3.5` + `@tailwindcss/vite` `4.3.5`；`@theme` 顶部必须写 `--*: initial;` 清空默认色板与主题，只声明「黑字账本」语义 Token；根元素声明 `color-scheme: light`。
- Primitives UI：唯一采用 `@base-ui/react` `1.9.0`（覆盖 Dialog、AlertDialog、Drawer、Popover、Tooltip、Toast、Tabs、ToggleGroup、RadioGroup、Meter、Progress、Collapsible、Field/Form、Menu、Avatar、ScrollArea），绝不混用 Radix；应用根加 `isolation: isolate`，全局 `body { position: relative; }`。
- 组件组合层：在 `apps/web/src/ui/` 自写约 12 个轻量薄封装（`Button`、`IconButton`、`Dialog`、`Drawer`、`Popover`、`Tooltip`、`Toast`、`SegmentedToggle`、`OptionRadio`、`MoodMeter`、`Field`、`Stamp`），**不跑 `shadcn init`**，不引入 `cva` / `tailwind-merge` / `tw-animate-css`。
- 动效库：**精确锁定 `motion@14.14.0`**（从 `motion/react` 导入，v5 前不升 15.x）。全站包 `<MotionConfig reducedMotion="user">`。Base UI 浮层进出采用原生 `data-starting-style` / `data-ending-style` CSS 过渡（可打断且兼容 Drawer 拖拽），Motion 负责内容时刻的物理弹簧（`press` / `enter` / `figure` / `stamp` / `unlock`）。
- 图标：`lucide-react` `1.91.0`，通过 `LucideProvider` 统一 `strokeWidth={1.5}` + `nonScalingStroke`，行内 16px、工具栏 20px；纯图标按钮必写 `aria-label`。
- 多语言（zh / en / ja / ko）：零依赖类型安全字典（`en.ts` 为源 `as const`，`zh.ts` / `ja.ts` / `ko.ts` 用 `satisfies Messages`，缺键编译失败）；切换时同步更新 `document.documentElement.lang` 且不整页刷新（保护对局与 SSE）；金额统一 `Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })`。
- 字体：`@fontsource-variable/ibm-plex-sans` `5.3.1` + `@fontsource/ibm-plex-mono` `5.3.2`（400/500），默认等宽数字且全局启用 `font-variant-numeric: tabular-nums`；中/日/韩全部使用系统字体栈按 `:lang()` 区分，不下载 CJK 网络字体（韩文 `word-break: keep-all`，日文 `line-break: strict`，CJK 零字距）。
- 2D 工作室（v3）：DOM 座位表（2 行 × 4 列，固定工位不重排）+ Motion，仅用 SVG 画对立倡议者争论连线；`< 640px` 收成 40px 头像行；不引 Pixi/WebGL/Sprite。
- 图表与战报卡（v4）：手写 30 点 SVG 折线（不引图表库）；1200×630 战报卡 PNG 采用原生 Canvas 2D 手绘（共享同一折线路径函数，无需 DOM 截图库）；7 张结局静态 OG 图存 `apps/web/public/og/`。
- 异步榜单与分享页（v4）：部署在 Cloudflare Pages + Pages Functions + D1；Pages Functions 直接 `import` `packages/engine` 对提交的「种子 + 操作日志」执行服务端重放防作弊，并用共享密钥校验编排服务签发的会话 HMAC 令牌，按 `hash(种子 + 操作日志)` 去重，同时为 `/r/:id` 注入静态 OG 元信息。
- 前端精确依赖安装命令（阶段 3 初始化脚手架时执行）：
  ```bash
  pnpm --filter web add -E react@19.3.1 react-dom@19.3.1 react-router@8.5.4 @base-ui/react@1.9.0 motion@14.14.0 lucide-react@1.91.0 @fontsource-variable/ibm-plex-sans@5.3.1 @fontsource/ibm-plex-mono@5.3.2
  pnpm --filter web add -E -D vite@8.4.2 @vitejs/plugin-react@6.3.1 tailwindcss@4.3.5 @tailwindcss/vite@4.3.5 @types/react@19.3.3 @types/react-dom@19.3.0
  ```

---

## 5. 视觉方向定案与标杆参考站（Taste Anchors）

- **选定方向**：**A「黑字账本」**（公司账簿 + 人事座位表，单一浅色暖纸主题，顶栏 30 格日历账本条为签名细节，完整色彩/排版/布局/弹簧规格见 `.workflow/reports/ui-stage2-style-proposal.md` 第 3 章）。
- **图片素材兜底**：角色头像与 7 张结局分享图在 Sin 未提供画师立绘前，一律采用「姓名首字母令牌」与「原生 Canvas 纯排版 7 张结局静态图」，严禁用 CSS 或 SVG 硬画人像。
- **标杆参考站（Taste Anchors）**：
  1. [Linear for Agents](https://linear.app/agents) — 每条 Agent 回复下方等宽回执行（地址/模型/耗时/送达状态），以及单行弱色上下文事件提示。
  2. [TrustMRR](https://trustmrr.com/) — 创业公司 MRR 排行榜行结构（右对齐等宽数字列）与状态符号紧贴名称/数字。
  3. [Plausible Analytics 公开演示](https://plausible.io/plausible.io) — 顶部指标格直接作为下方折线图的 Tabs 切换器，以及列表行内嵌浅色比例条。
  4. [teenage engineering](https://teenage.engineering/) — 编号格子日历的细缝分组节奏与硬件面板风格固定宽度控件组（暂停 / 1× / 2×）。
  5. [Emil Kowalski: You Don't Need Animations](https://emilkowal.ski/ui/you-dont-need-animations) + [Rauno Freiberg: Invisible Details of Interaction Design](https://rauno.me/craft/interaction-design) — 按频率克制动效、所有过渡可随时打断、破坏性操作仅按钮加确认框。

---

## 6. UI 视觉护栏（UI Agent 自守，Reviewer / Sweep 验收依据）

1. 只有浅色一套主题。组件内不出现十六进制色值、`rgb()` 或 Tailwind 默认色名；`@theme` 以 `--*: initial;` 开头，只定义「黑字账本」语义 Token。
2. 文字只有 `ink-1` / `ink-2` / `ink-3` 三层；`ink-3` 只用于标签、计数、回执行，且严禁放在 `paper-3` 上。
3. `accent` 账本蓝（`#2B4CC4`）只用于今天的日历格、选中项、聚焦环、链接、MRR 曲线、拍板章；主按钮用 `ink-1` 底配 `on-ink` 字。
4. 任何盈亏、涨跌、成败都必须同时带符号或文字（`+`/`−`、`▲`/`▼`、盈利/未盈利），严禁仅靠颜色区分。
5. 禁止渐变、发光、彩色阴影、霓虹描边、玻璃卡、彩纸特效、emoji 图标、AI 闪光图标。
6. 间距只用 4px 整数倍（`4/8/12/16/20/24/32/40/48/64`）；圆角只用 `4/8/12/16` 和整圆；嵌套内圆角 = 外圆角 − 内边距（最小 4）。
7. 严禁盒子套盒子：分区靠标题、留白和发丝线；决策卡是唯一一层面板，选项是用发丝线分隔的行而非嵌套卡片。
8. 全站 `font-variant-numeric: tabular-nums`；金额统一 `en-US` 美元格式；数字列右对齐。
9. 字重只用 `400/500/600`；最小字号 `12px`；CJK 零字距；切语言同步改 `<html lang>`。
10. 固定锚定：日期 `D30/30`、暂停/倍速、语言切换、知识库计数、系统状态位、4 项指标、私聊 `2/3`、决策选项与确认拍板条、开局按钮、操作按钮列在动态内容变化时坐标纹丝不动。
11. 动态内容（立场、计时、资产、系统状态）只在预留尺寸容器内替换，不改变容器高度。
12. 动效只动 `transform` 和 `opacity`；高频控件只做 120ms 颜色变化；金额数字不回弹（`bounce: 0`）；不做常驻循环，警报呼吸同屏最多 1 个；全部尊重 `prefers-reduced-motion`。
13. 不伪造过程：不做打字机假流式；进度条只表示真实耗时；不编造数据。
14. 浮层、焦点陷阱、键盘操作一律用 Base UI，禁止手写浮层；纯图标按钮必写 `aria-label`；焦点环清晰可见（`2px` `accent` 外偏移 `2px`）；触屏设备常显次要操作按钮（悬停隐藏仅限 `@media (hover: hover)`）。
15. 每次 UI 提交前，在 `1440` 和 `390` 两个宽度、4 种语言最长文案下真实渲染自查（注意：验收浅色主题时规避 `Sin (Chrome)` 上强制深色扩展改色）。
