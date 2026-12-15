# Indie Corp 技术栈与视觉定案（`TechStack.md`）

- 状态：已锁定（2026-12-13，合并 Main Agent 后端架构建议与 UI Agent 阶段 2 调研方案「黑字账本」，按 Sin 授权采纳全部推荐项）。
- 修订：2026-12-13 按 Advisor (a) 开工前审查修订第 1~4 节：定下 `Bureau` 与 FastAPI 的入站架构、合并读接口、补齐 Cloudflare 兜底模型、地址校验规则、本地自测变量和 `.ts` 直跑护栏。
- 唯一需求真相源：[PRD.md](./PRD.md)（v1.0 已冻结）。
- 详细视觉设计规格与 Token 全表：[.workflow/reports/ui-stage2-style-proposal.md](./.workflow/reports/ui-stage2-style-proposal.md)（按 Sin 拍板跳过 Ryugi 画板，仅主动要求扣细节时再启）。
- 串行任务清单：[TASKS.md](./TASKS.md)。

---

## 1. 仓库与工作区结构（pnpm Monorepo + Python `uv`）

- 包管理硬规：Node 侧一律使用 `pnpm`（严禁 `npm` / `npx`），前端依赖使用 `pnpm add -E` 精确锁定版本；Python 侧使用 `uv` 锁定 `uv.lock`。
- TypeScript：`typescript@7.0.2`（2026-12-13 npm 最新），由 monorepo 根目录统一精确锁定。
- 目录规划：
  - `packages/engine`：纯 TypeScript 确定性经营引擎（无 IO、无浏览器/Node 专有依赖），供 `apps/web`、批量模拟脚本与 Cloudflare Pages Functions 榜单重放直接共用。
  - `apps/web`：前端 SPA 应用（React + Vite + Tailwind + Base UI + Motion）与 Cloudflare Pages Functions（`functions/`，承载榜单 API、`/r/:id` OG 元信息注入）。
  - `services/agents`：Python 3.12 编排服务与 Fetch.ai uAgents `Bureau`（FastAPI + uvicorn + 10 个官方 Chat Protocol uAgent + SQLite WAL）。
  - `tools/reference-sim`：PRD 数值校准参考模拟器（Python，已入库，作为 `packages/engine` 逐日对拍基准）。
  - `contracts/`：前后端共用的接口样例（`contracts/fixtures/*.json`）和约定说明（`contracts/README.md`），pytest 与 `node --test` 双端解析。

---

## 2. 确定性引擎（`packages/engine`）

- 语言与构建：TypeScript ESM 纯函数包，零运行时外部依赖，不单独构建，以 `.ts` 源码直接被 Vite、Node 24 原生类型剥离和 Pages Functions 打包器消费。
- `.ts` 直跑的 4 条护栏（本机 Node 24.21.0 实测：经 pnpm 默认符号链接导入工作区 `.ts` 包可用，实体位于 `node_modules` 内时报 `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`）：
  1. `tsconfig.base.json` 打开 `strict`、`erasableSyntaxOnly`、`verbatimModuleSyntax`、`allowImportingTsExtensions`、`noEmit`；所有相对导入写 `.ts` 后缀。
  2. 仓库不得设置 `node-linker=hoisted`，不得使用 `injected` 依赖，否则引擎实体会落进 `node_modules`。
  3. `apps/web/src/core/**` 只放 `.ts`，不写 JSX，不用 `paths` 别名，不直接读取 `import.meta.env`、`EventSource`、`localStorage`；这三样由 `apps/web/src/core/index.ts` 注入（Node 24 没有全局 `EventSource` 和 `localStorage`）。
  4. `pnpm exec tsc --showConfig` 的输出必须包含 `erasableSyntaxOnly`，用来确认 TypeScript 7.0.2 支持该选项。
- 兜底：上述护栏仍不能直跑时，给引擎加一步 `tsc` 构建并打开 `rewriteRelativeImportExtensions`。因为导入已经带 `.ts` 后缀，兜底只多一个配置项。
- 确定性随机：使用固定算法种子伪随机数 `mulberry32`，保证同一种子加同一操作日志在浏览器、CLI 批量模拟与 Cloudflare Pages Functions 重放中逐日指标完全一致。参考模拟器通过可选注入参数使用同一算法对拍，默认仍用 Python `random`，PRD 6.10 基线表保持可复现。
- 引擎重放不变量：私聊已答复每阶段不超过 3 次；失联与恢复事件只能出现在外部员工身上。违反时重放失败。
- 面向前端的必供数据契约（对齐 UI 调研第 4 节）：
  1. 每日净现金流与每日指标快照序列（供 30 格日历账本条刻线、账本流水、30 天曲线与盈亏线使用）。
  2. 每条 uAgent 文本元数据：`messageId`、`address`、`inferenceSource`（如 `asi1-mini`、`cf:<模型名>`、`local-sim`）、`latencyMs`、`ackAt`（可空）、`requestedAt`、`lang`。
  3. 日历时钟暴露「当天开始时间戳 + 倍速 + 是否暂停」，UI 进度条与日终结算读取同一时钟源，绝不另起第二计时器。
  4. 外部 Agent 握手验证按 5 步推送结构化事件（步骤序号、开始时间、结果、PRD 11.2 规定的 6 种失败原因枚举），经挂牌事件流 `GET /api/listings/:id/events` 推送。
- 效果方向标签：引擎导出每个选项的效果方向数据（口碑、获客、流失、心情的升降），对应文字放在界面文案 `ui` 命名空间。

---

## 3. 后端编排服务与 Fetch.ai uAgents（`services/agents`）

### 3.1 运行时与依赖

- Python 3.12，`uv` 管理虚拟环境与锁定版本。依赖以官方 `shipmas-starter/fetch-agent` 为基线（`uagents>=0.22.0`、`uagents-core>=0.3.0`），加 `fastapi`、`uvicorn`、`httpx`，不引 `openai` SDK。以 `uv lock` 解析结果为准；2026-12-13 PyPI 最新为 `uagents` 0.26.1、`uagents-core` 0.4.12。
- Chat Protocol 从 `uagents_core.contrib.protocols.chat` 导入，`MetadataContent.metadata` 的类型是 `dict[str, str]`，所有值必须是字符串。

### 3.2 入站架构与进程模型（已定，不在实现时现场选择）

1. **公网只暴露 FastAPI 一个端口**，即部署平台注入的 `$PORT`（本机开发为 `8000`）。`Bureau` 的 ASGI 服务只监听容器/本机内部的 `INDICORP_BUREAU_PORT`（容器默认 `8001`，本机开发默认 `8011` 以避开同机 `ShipRoast` 占用的 `8001`），平台不为它配置路由。不做同端口挂载，因为那需要访问 `bureau._server` 这类私有属性。
2. **入站一律走 Mailbox**：10 个官方 uAgent 加编排服务身份共 11 个身份。这是官方 starter 和主办方文档写明的路径，评委从 ASI:One 找 Blaze 走的就是它；Blaze 存根与正式实现使用同一种模式，交接不需要重新注册。`Bureau` 原生支持多个 Mailbox Agent。
3. **出站分两种传输**：编排服务对官方 uAgent 走同进程分发（`ctx.send` 命中同进程 `dispatcher` 时不签信封、不走 HTTP、不查 Almanac）；对外部 uAgent 走自建 `httpx` 出站（`follow_redirects=False`，解析端点后校验 IP，拒绝环回、私网、链路本地地址），外部回信经编排身份的 Mailbox 进来。不用 `ctx.send` 发外部消息，因为它的出站会跟随重定向且不校验地址。
4. **单一事件循环**：入口是一个 `asyncio.run(main())`。循环启动之后才构造 Agent 和 `Bureau(loop=当前循环)`，然后 `asyncio.gather(bureau.run_async(), uvicorn.Server(config).serve())`。禁止在模块导入时构造 Agent。收到 `SIGTERM` 后 10 秒内干净退出。
5. **开发期入站开关**：`INDICORP_AGENT_INBOUND=none|mailbox`。开发默认 `none`，不连 Agentverse；生产必须是 `mailbox`，否则拒绝启动。
6. **注册**：`Bureau` 的 `/connect` 只接受本机请求，部署到云上后 Inspector 无法逐个 Connect。真实 spike 时二选一：优先用脚本调用 `uagents.mailbox.register_in_agentverse` 加 Sin 的 Agentverse Token 一次注册 11 个身份；不可行时由 Sin 在本机逐个启动、逐个点 Connect。资料页文案通过 `Agent(readme_path=..., handle=...)` 随注册发布。
7. **备选方案**，只在真实 spike 证明 Mailbox 不可用时启用，触发条件是 Agentverse 对 11 路每秒轮询限流，或者 Mailbox 带来的额外延迟 P90 超过 2 秒：FastAPI 增加 `POST` 和 `HEAD` 的 `/submit`，原样转发到 `127.0.0.1:<INDICORP_BUREAU_PORT>/submit`，并设置 `Bureau(endpoint="https://<公网域名>/submit")`。仍然只有一个公网端口，约 15 行代码。

### 3.3 官方 uAgent 与消息约定

- 10 个官方 uAgent（9 名可雇佣员工加不可雇佣复盘官 `Roast`）共用同一份代码模板，配 10 组锁定 `AGENT_SEED` 与人设配置；编排服务另有 1 个身份。
- 全部 11 个身份显式设置 `handle_messages_concurrently=True`。`uagents` 默认值为 `False`，会让同一 Agent 的第二条消息连同回执一起排在第一条推理之后。
- 官方 uAgent 收到任何 `ChatMessage` 立即回 `ChatAcknowledgement`，整次回复受 `asyncio.wait_for` 15 秒保护（`AGENT_SLA_SECONDS=15`），推理超时 12 秒（`LLM_TIMEOUT_SECONDS=12`）。
- 编排服务与官方 uAgent 之间用 `MetadataContent` 双向传递约定键，全部是字符串值，写在 `contracts/README.md`：
  - 去程：`kind`（`interview`、`stance`、`asset`、`chat`、`roast`、`resignation`）、`lang`、`requestId`。
  - 回程：`status`（`ok` 或 `failed`）、`reason`、`inferenceSource`、`latencyMs`（用 `str()` 转换）。
  - 外部 uAgent 没有这些键，任何非空 `TextContent` 都按成功处理。
- 提交主 Agent 默认为 `Blaze`。接入官方 `fetch_users_ping.py`（HMAC-SHA256，`channel: fetch`），只对发送方不是编排服务、且含非空文本的 ASI:One 直连用户消息上报；网页玩家由伴侣页 `/u.js` 统计。

### 3.4 推理、预算与降级（`indiecorp/inference.py`）

- 主推理：`httpx` 调用 ASI:One OpenAI 兼容接口 `https://api.asi1.ai/v1/chat/completions`。员工和复盘官都用 `asi1-mini`（2026-12-15 起：生产上 `asi1` 写 800 token 的复盘超过 12 秒推理时限，并触发全站降级）。
- 兜底推理：Cloudflare Workers AI OpenAI 兼容接口 `https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1/chat/completions`，**主兜底模型锁定为 `@cf/google/gemma-4-26b-a4b-it`**，推理来源标为 `cf:@cf/google/gemma-4-26b-a4b-it`。
  - 选择依据（2026-12-13 核对 Cloudflare 模型目录）：未标弃用；MoE 每次只激活约 4B 参数，延迟低；上下文 256K；单价为输入每百万 token `$0.10`、输出 `$0.30`；Gemma 系列面向多语言。
  - 已排除：`@cf/meta/llama-3.1-8b-instruct-fast` 与 `@cf/qwen/qwen2.5-7b-instruct-fast` 不在当前目录；`@cf/qwen/qwen3-30b-a3b-fp8` 已于 2026-11-20 标记弃用；`@cf/meta/llama-3.3-70b-instruct-fp8-fast` 输出单价 `$2.253`，约为主选的 7.5 倍。
  - 真实 spike 时对主兜底模型实测 4 种语言立场各 5 条和 P90 延迟。日文或韩文质量不可用、或 P90 超过 12 秒时，改用候选 `@cf/zai-org/glm-4.7-flash`（未标弃用，100 多种语言，需关闭默认推理思考），并回填本节。
- 降级规则：单次 ASI:One 返回 429、402、额度错误或 5xx 时，本次改走 Cloudflare；12 秒超时时本次回复失败说明。两种情况都在进程内按 API key 全局记录 10 分钟降级状态，11 个身份同进程共享，不需要 Redis。
- 全局每日预算计数（ASI:One 与 Cloudflare 各一份）和全局推理并发信号量都放在 `inference.py`，覆盖网页请求和 ASI:One 直连用户两类流量。计数存储通过注入接口提供，生产接 SQLite。
- 第 21 章所有待实测数字只在 `indiecorp/config.py` 一处定义，回填等于改配置。

### 3.5 本地自测纪律

以下变量只在 `INDICORP_ENV=development` 生效，`INDICORP_ENV=production` 时任何一个被设置，服务都拒绝启动并以非 0 退出码退出：

| 变量 | 作用 |
| --- | --- |
| `INDICORP_LOCAL_SIM_INFERENCE=1` | 官方 uAgent 不调用外部推理接口，按请求类型和语言用本地模板生成文本；消息仍经本机 uAgent Chat Protocol 真实往返；推理来源如实标为 `local-sim`，绝不冒充 `asi1-mini`。 |
| `INDICORP_LOCAL_SIM_DELAY_MS=<min>,<max>` | 本地模拟推理在区间内随机延时，用来触发「思考中 · Ns」、回执先于正文和超时。 |
| `INDICORP_LOCAL_SIM_FAIL=<kind>:<第几次>` | 指定类型的第几次请求返回失败说明，用来触发「发言未送达」和自动重试。 |
| `INDICORP_LOCAL_SIM_BAD_JSON=1` | 资产请求返回非法 JSON，用来触发结构校验重试和 `structureIncomplete`。 |
| `INDICORP_AGENT_INBOUND=none` | 不连 Agentverse Mailbox。 |
| `INDICORP_OFFICIAL_AGENTS=off` | 只起编排身份，不起 10 个官方 uAgent，用于 PRD 8.8 停机测试。 |
| `INDICORP_ALLOW_PRIVATE_ENDPOINTS=1` | 允许外部出站连接本机地址，只给本地测试外部 Agent 用。 |
| `INDICORP_LOCAL_ENDPOINTS=<json>` | 为本地测试外部 Agent 指定静态地址到本机端点的解析映射，绕开公网 Almanac。 |

### 3.6 网页通信接口

| 接口 | 说明 |
| --- | --- |
| `POST /api/session` | 签发对局会话（会话 ID、种子、HMAC 令牌、各项上限）。网页在「首次面试」或「点击开局」两者较早的那一刻请求一次，之后整局复用。每 IP 每小时 6 局按签发次数计。令牌签发后 3 小时过期。 |
| `POST /api/requests` | 提交 `interview`、`stance`、`asset`、`chat`、`roast`、`resignation`、`offline_retry` 请求。服务端执行单局 120 次上限和每 IP 请求速率。不处理外部挂牌握手。 |
| `GET /api/sessions/:id/events?token=` | SSE 推送 `request.accepted`、`request.acked`、`agent.text`、`request.failed`、`system.status` 等对局事件，支持 `Last-Event-ID` 补发。不推送握手步骤事件。 |
| `POST /api/listings` | 提交外部 Agent 挂牌表单，返回不可猜的随机 `listingId`，`listingId` 同时是读取该挂牌事件流的凭据。每 IP 每小时 3 次。 |
| `GET /api/listings/:id/events` | SSE 推送握手 5 步事件 `handshake.step` 与结束事件 `handshake.done`。 |
| `GET /api/market` | 人才市场唯一读接口。v1 返回 10 个官方 uAgent 的 id 与由种子推出的地址；v2 加外部 Agent 与在线状态；v4 加累计雇佣次数 `hireCount`。明星 Agent 雇佣榜读同一接口。 |
| `GET /api/health` | 返回 HTTP 200，内容为编排服务状态、各官方 uAgent 最近一次成功回复时间、当前降级状态。 |
| `POST /api/admin/agents/:address/delist` | 带管理令牌的下架接口，一条 `curl` 写库，人才市场缓存不超过 5 秒，保证 10 秒内下架。 |

- SSE 令牌放在查询串的 3 个条件：令牌签发后 3 小时过期；编排服务访问日志不记录 `/api/sessions/:id/events` 的查询串；令牌不写进任何前端日志，开发日志打印 URL 时抹掉 `token`。
- 跨域与真实 IP：生产环境网页（Cloudflare Pages）与编排服务（Railway 或 Fly.io）跨域。编排服务用 `INDICORP_WEB_ORIGINS` 白名单设置 CORS；客户端 IP 只从部署平台的转发头读取，不信任其他来源的头；数据库只存 IP 的哈希值。
- 基址约定：网页用 `VITE_API_BASE` 指向编排服务，开发期为空（Vite 把 `/api` 代理到 `8000`）。榜单 API 在 Pages 的相对路径 `/api/leaderboard`，与编排服务的 `/api/*` 靠基址区分，写在 `contracts/README.md`。

### 3.7 持久化、出站安全与部署

- 持久化：SQLite（WAL 模式）存对局会话、单局与每 IP 计数、每日预算计数、外部 Agent 挂牌档案与 10 分钟在线缓存、服务端真实雇佣次数统计、消息 ID 审计日志。
- 外部挂牌地址校验：只收 `agent1q...` 地址，用 `uagents_core` 的地址解析做 bech32 校验，不手写正则。
- 出站安全：解析 Almanac 端点后只连公网 HTTPS，拒绝环回、私网、链路本地地址，不跟随重定向；单条入站先查字节上限（初值 16 KB）再解析；丢弃不匹配在途请求的消息；每个请求只取第 1 条文本回复，忽略非文本且永不抓取资源 URI；外部回复严禁进入任何官方 Agent（含复盘官）的提示词。
- 部署目标（需 Sin 放行后执行）：Railway 或 Fly.io 单实例（512MB~1GB 内存、持久卷、健康检查指向 `/api/health`）。
- 种子保管：11 个 `AGENT_SEED` 同时存进部署平台的环境变量和 Sin 的密码管理器。线上服务运行时，本机不得用同一组种子开 Mailbox，否则两个进程会抢同一个信箱。

---

## 4. 前端与异步榜单（`apps/web` + Cloudflare Pages Functions）

- 运行时与路由：React `19.3.1`、`react-dom` `19.3.1`、`react-router` `8.5.4`（SPA 声明式路由，只装 `react-router`，不装 `react-router-dom`）。
- 构建：Vite `8.4.2`、`@vitejs/plugin-react` `6.3.1`（不引 Babel 插件，构建配置使用 `rolldownOptions`）。环境变量 `VITE_API_BASE` 见 3.6。
- 样式：Tailwind CSS `4.3.5` + `@tailwindcss/vite` `4.3.5`；`@theme` 顶部必须写 `--*: initial;` 清空默认色板与主题，只声明「黑字账本」语义 Token；根元素声明 `color-scheme: light`。
- Primitives UI：唯一采用 `@base-ui/react` `1.9.0`（覆盖 Dialog、AlertDialog、Drawer、Popover、Tooltip、Toast、Tabs、ToggleGroup、RadioGroup、Meter、Progress、Collapsible、Field/Form、Menu、Avatar、ScrollArea），绝不混用 Radix；应用根加 `isolation: isolate`，全局 `body { position: relative; }`。
- 组件组合层：在 `apps/web/src/ui/` 自写约 12 个轻量薄封装（`Button`、`IconButton`、`Dialog`、`Drawer`、`Popover`、`Tooltip`、`Toast`、`SegmentedToggle`、`OptionRadio`、`MoodMeter`、`Field`、`Stamp`），**不跑 `shadcn init`**，不引入 `cva` / `tailwind-merge` / `tw-animate-css`。
- AI 文本渲染：PRD 8.7 规定的白名单 Markdown（粗体、列表、换行）由 `apps/web/src/core/text/` 解析为结构化节点，`apps/web/src/ui/` 的渲染组件只渲染这些节点；其余内容一律按纯文本显示。
- 动效库：**精确锁定 `motion@14.14.0`**（从 `motion/react` 导入，v5 前不升 15.x）。全站包 `<MotionConfig reducedMotion="user">`。Base UI 浮层进出采用原生 `data-starting-style` / `data-ending-style` CSS 过渡（可打断且兼容 Drawer 拖拽），Motion 负责内容时刻的物理弹簧（`press` / `enter` / `figure` / `stamp` / `unlock`）。
- 图标：`lucide-react` `1.91.0`，通过 `LucideProvider` 统一 `strokeWidth={1.5}` + `nonScalingStroke`，行内 16px、工具栏 20px；纯图标按钮必写 `aria-label`。
- 多语言（zh / en / ja / ko）：零依赖类型安全字典（`en.ts` 为源 `as const`，`zh.ts` / `ja.ts` / `ko.ts` 用 `satisfies Messages`，缺键编译失败）；分 `content`（游戏内容，Main 维护）和 `ui`（界面文案，UI 维护）两个命名空间；切换时同步更新 `document.documentElement.lang` 且不整页刷新（保护对局与 SSE）；金额统一 `Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })`。
- 字体：`@fontsource-variable/ibm-plex-sans` `5.3.1` + `@fontsource/ibm-plex-mono` `5.3.2`（400/500），默认等宽数字且全局启用 `font-variant-numeric: tabular-nums`；中/日/韩全部使用系统字体栈按 `:lang()` 区分，不下载 CJK 网络字体（韩文 `word-break: keep-all`，日文 `line-break: strict`，CJK 零字距）。
- 2D 工作室（v3）：DOM 座位表（2 行 × 4 列，固定工位不重排）+ Motion，仅用 SVG 画对立倡议者争论连线；`< 640px` 收成 40px 头像行；不引 Pixi/WebGL/Sprite。
- 图表与战报卡（v4）：手写 30 点 SVG 折线（不引图表库）；1200×630 战报卡 PNG 采用原生 Canvas 2D 手绘（共享同一折线路径函数，无需 DOM 截图库）；7 张结局静态 OG 图存 `apps/web/public/og/`。
- 异步榜单与分享页（v4）：部署在 Cloudflare Pages + Pages Functions + D1；Pages Functions 直接 `import` `packages/engine` 对提交的「种子 + 操作日志」执行服务端重放防作弊，并用共享密钥校验编排服务签发的会话 HMAC 令牌，按 `hash(种子 + 操作日志)` 去重，同时为 `/r/:id` 注入静态 OG 元信息。服务端重放只能验证数值自洽，验证不了客户端断言的事件（私聊已答复、外部员工失联），由引擎重放不变量（见第 2 节）兜底。
- 部署配置文件 `apps/web/public/_headers`、`_routes.json`、`_redirects` 和 `apps/web/migrations/**` 由 Main 维护。G3 时在 Cloudflare Pages 构建环境显式设置 Node 版本（不低于 22.22）。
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
  1. [Linear for Agents](https://linear.app/agents)：每条 Agent 回复下方等宽回执行（地址/模型/耗时/送达状态），以及单行弱色上下文事件提示。
  2. [TrustMRR](https://trustmrr.com/)：创业公司 MRR 排行榜行结构（右对齐等宽数字列）与状态符号紧贴名称/数字。
  3. [Plausible Analytics 公开演示](https://plausible.io/plausible.io)：顶部指标格直接作为下方折线图的 Tabs 切换器，以及列表行内嵌浅色比例条。
  4. [teenage engineering](https://teenage.engineering/)：编号格子日历的细缝分组节奏与硬件面板风格固定宽度控件组（暂停 / 1× / 2×）。
  5. [Emil Kowalski: You Don't Need Animations](https://emilkowal.ski/ui/you-dont-need-animations) + [Rauno Freiberg: Invisible Details of Interaction Design](https://rauno.me/craft/interaction-design)：按频率克制动效、所有过渡可随时打断、破坏性操作仅按钮加确认框。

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
