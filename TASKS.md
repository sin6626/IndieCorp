# TASKS

> 串行执行：从上到下逐条推进，同一时刻仅一个写手（`[Main]` 或 `[UI]`）修改工作区。
> 状态标记：`[ ]` 待办 | `[x]` Reviewer 通过并已提交 | `[!]` Reviewer 5 轮未过，附未解问题记录。

- 需求真相源：`PRD.md` v1.0（commit `a7a9088`）。技术栈与视觉：`TechStack.md` 和 `.workflow/reports/ui-stage2-style-proposal.md`。下文「PRD x.y」「TS x.y」「UI x.y」分别指这三份文件的章节。
- 本版按 Advisor (a) 审查报告修订：58 条压缩为 35 条，编号 `N01`~`N35`，其中 `N29` 可选。任务条目里的「合并自」指旧编号，「R1」到「R22」和「裁决 (1)」到「裁决 (9)」指 Advisor (a) 报告的条目。
- 每条任务完成后交 Reviewer，附精确的任务条目、`git diff` 范围和验收证据。通过后勾选 `[x]`，用中文 Conventional Commits 小步提交，不加任何 Claude 署名。
- 合并后的任务如果单次 diff 明显超过 1,500 行，写手可以按文件组分两次交审，仍算同一条任务。单个文件不超过 1,000 行。
- 没有 diff 的验证、部署和人工动作不进任务编号，统一放进每个版本的「版本清单」，由总控执行，不走 Reviewer。

## 0. 通用约定

### 0.1 写手与目录归属

| 路径 | 写手 |
| --- | --- |
| `package.json`、`pnpm-workspace.yaml`、`.npmrc`、`tsconfig.base.json`、`scripts/**`、`contracts/**`、`CHANGELOG.md` | Main |
| `packages/engine/**` | Main |
| `services/agents/**` | Main |
| `tools/reference-sim/**` | Main |
| `apps/web/package.json`、`apps/web/vite.config.ts`、`apps/web/tsconfig.json`、`apps/web/index.html`、`apps/web/wrangler.toml` | Main |
| `apps/web/migrations/**`（D1 迁移） | Main |
| `apps/web/public/_headers`、`apps/web/public/_routes.json`、`apps/web/public/_redirects`（部署与安全配置） | Main |
| `apps/web/src/core/**`（数据流、引擎接线、API 与 SSE 客户端、存档、导出、白名单 Markdown 解析） | Main |
| `apps/web/src/i18n/runtime.ts`、`apps/web/src/i18n/content/**`（游戏内容文案） | Main |
| `apps/web/functions/**`（Cloudflare Pages Functions） | Main |
| `apps/web/src/main.tsx`、`apps/web/src/app/**`、`apps/web/src/screens/**`、`apps/web/src/ui/**`、`apps/web/src/styles/**`、`apps/web/src/i18n/ui/**`（界面文案） | UI |
| `apps/web/public/og/**` 和 `apps/web/public/` 下的图片、字体等静态素材 | UI |

- 交接点：
  - `apps/web/src/main.tsx`、`apps/web/src/app/routes.tsx`、`apps/web/src/styles/app.css` 由 Main 在 N01 建最小骨架，之后归 UI。Main 此后不再改 `main.tsx`。
  - `apps/web/src/core/index.ts` 导出 `bootstrap()`，负责读取 `import.meta.env` 并注入 API 基址、日志开关、`EventSource` 和存储对象。UI 只在 `main.tsx` 里调用 `bootstrap()`，不直接引用这些全局对象。
  - `apps/web/src/i18n/ui/` 下 4 个空字典由 Main 在 N11 建立，之后归 UI。
  - 效果方向标签：引擎导出方向数据（Main），对应文字放 `ui` 命名空间（UI）。
  - 错误与系统状态：核心层只输出状态键，文案放 `content` 命名空间（Main）。
- Main 不碰 `apps/web/src/ui/**`、`apps/web/src/screens/**`、`apps/web/src/styles/**` 和任何视觉样式。
- UI 不改 `packages/engine`、`services/agents`、`apps/web/src/core/**`、`apps/web/src/i18n/runtime.ts`、`apps/web/src/i18n/content/**`、`apps/web/functions/**`、`apps/web/migrations/**`、`apps/web/public/_headers`、`_routes.json`、`_redirects`，不改任何数据契约字段，不新增依赖。UI 需要新字段或新依赖时，停下来报总控，由 Main 另开任务。

### 0.2 UI 禁碰核心功能清单

与 `.workflow/config.md` 完全一致，每条 `[UI]` 任务都适用：

1. 真 Fetch.ai uAgents 编排调用、握手验证与离线降级链路：`services/agents/**`、`apps/web/src/core/api/**`、`apps/web/src/core/listings/**`。
2. 30 天 5 阶段经营状态机与 4 项核心指标计算引擎：`packages/engine/**`、`apps/web/src/core/game/**`。
3. 公司知识库沉淀与 Markdown 创业复盘包导出：`apps/web/src/core/vault/**`、`apps/web/src/core/export/**`、`apps/web/src/core/text/**`。
4. 4 语种自动适配与顶栏切换状态：`apps/web/src/i18n/runtime.ts`、`apps/web/src/i18n/content/**`。
5. 异步全球盈利榜与明星 Agent 雇佣榜数据契约：`apps/web/functions/**`、`apps/web/migrations/**`、`apps/web/src/core/leaderboard/**`。

### 0.3 UI 自查规范

每条 `[UI]` 任务交审前都要完成：

1. 在 `1440×900` 和 `390×844` 两个视口真实渲染。
2. 在 `zh`、`en`、`ja`、`ko` 四种语言下各看一遍，使用最长文案：40 字符产品名、200 字符一句话描述、最长的岗位名、事件标题和结局名，以及本地模拟推理给出的顶格长度 AI 文本（中日韩 150 个字符、英文 80 个词）。不允许裁切、重叠或推动 UI 3.6「固定锚定」清单里的控件。
3. 过程状态用本地模拟变量触发，不靠运气：`INDICORP_LOCAL_SIM_DELAY_MS` 触发「思考中 · Ns」和回执先于正文，`INDICORP_LOCAL_SIM_FAIL` 触发「发言未送达」和重试，`INDICORP_LOCAL_SIM_BAD_JSON` 触发「结构不完整」（TS 3.5）。
4. 用 `ego-browser` 验收，关闭会强制改深色的扩展或换干净配置（UI 0 节第 2 条），验完 `task.finish({ keep: [] })`。
5. 截图存 `.workflow/sweep/ui-selfcheck/<任务号>/`（已被 `.gitignore` 忽略，不入库）。
6. 对照 TS 6 节 15 条视觉护栏逐条自查，在交审说明里列出结果。
7. `pnpm -r typecheck` 和 `pnpm --filter web build` 通过。
8. 数据来源用本地模拟推理的编排服务，不需要任何外部密钥。

不出 Ryugi 画板（`AGENTS.md` 第 9 条），设计依据直接引用 UI 方案章节。

### 0.4 Main 通用验收与端口约定

- `pnpm -r typecheck` 和 `pnpm test` 全绿；涉及 Python 时 `cd services/agents && uv run pytest -q` 全绿。运行参考模拟器用 `python3 -B -I`，不在仓库里留缓存文件。
- 启动任何服务前先查端口：`lsof -nP -iTCP:<端口> -sTCP:LISTEN`。验收结束后关闭自己启动的进程。
- 端口约定：

| 端口 | 用途 |
| --- | --- |
| `8000` | 编排服务 FastAPI。本机开发用 `8000`，生产用平台注入的 `$PORT`，这是唯一的公网端口。 |
| `8011`（容器内 `8001`） | uAgents `Bureau` 的 ASGI 服务（环境变量 `INDICORP_BUREAU_PORT`），只在容器内部和本机使用，平台不配置路由；本机默认 `8011` 以避开同机 `ShipRoast` 占用的 `8001`。 |
| `5173` | Vite 开发服务器。 |
| `8102` | 本地测试外部 Agent。 |
| `8788` | `wrangler pages dev` 本地 Pages Functions。 |

- `.env`、种子、密钥永不入库。

### 0.5 真实链路与本地自测双轨

- 真实链路：TS 3.2 的入站架构（FastAPI 独占公网端口、11 个身份走 Mailbox、`Bureau` 只在容器内 `8001`、单一事件循环），推理走 ASI:One，失败时走 Cloudflare Workers AI `@cf/google/gemma-4-26b-a4b-it`（TS 3.4）。
- 本地自测：TS 3.5 的 7 个开发变量。它们只在 `INDICORP_ENV=development` 生效；`INDICORP_ENV=production` 时任何一个被设置，服务拒绝启动并以非 0 退出码退出。本地模拟推理的来源如实标为 `local-sim`，永远不冒充 `asi1-mini`。
- 本地通过不等于真实链路通过。G1 到位后按 0.7 尽快跑真实 spike。

### 0.6 人工放行清单与待 Sin 确认项

带「人工放行」标记的步骤，写手先把脚本和文档准备好，然后停下来报总控，等 Sin 明确放行后才执行。这些门禁不阻塞 N01~N17 的本地研发与自测。

| 编号 | 内容 |
| --- | --- |
| G1 | 在服务端环境变量填入真实密钥：ASI:One、Cloudflare 账号 ID 与 API Token、`MS_PROJECT_ID`、`MS_INGEST_KEY`、会话 HMAC 密钥、管理令牌、Agentverse Token。Sin 从 `app.merryshipmas.com/ms/build` 取回 `/u.js` 的加载片段（R9）。Sin 已批准 ASI:One 钱包充值 `$10`~`$20`（PRD 8.2）。 |
| G2 | 按 N02 交付的 `G2.md` 公网部署 `services/agents`，注册 11 个 Mailbox 身份，认领 Blaze 的 handle；11 个种子同时存进部署平台环境变量和 Sin 的密码管理器；线上运行期间本机不得用同一组种子开 Mailbox（R20）。 |
| G3 | 创建 Cloudflare Pages 项目和 D1 数据库，公网部署 `apps/web`，在 Pages 构建环境显式设置 Node 版本（不低于 22.22）。G3 放行后尽早部署一次，跨域和真实 IP 只有公网才验得出来（R6）。 |
| G4 | 向 Merry Shipmas 提交参赛条目。 |

待 Sin 确认，不阻塞 N01~N17：

1. PRD 17.7 的 Builder MCP 是否计入 Move 评分。必须在打 `v1` tag 之前查清，因为版本记录事后补不了（R19）。
2. G2 放行后，后续每个版本重新部署 `services/agents` 是否算已授权（R19）。

总控已裁决：会话签发时机按 R8 建议执行；严守 `AGENTS.md` 第 8 条单线串行，不开并行 worktree；N03 提前到 N01、N02 之后。

### 0.7 G1 到位后的插队动作

Sin 提供 G1 密钥后，Main 在当前任务的下一个提交边界暂停，先做这一件事：

1. 运行 `services/agents/scripts/spike_real.py`（N02 交付），30 分钟内完成。
2. 最先看三个数：`asi1-mini` 写 600 token 资产的耗时分布；11 路 Mailbox 轮询有没有被 Agentverse 限流；`register_in_agentverse` 无头注册是否成功。
3. 把实测数字回填到 `services/agents/indiecorp/config.py`（N06 之后才存在；之前先写进 `services/agents/README.md`）和 `PRD.md` 第 21 章，单独一个小提交交 Reviewer。
4. 600 token 资产的 P90 超过 12 秒时，立刻调低资产 token 上限或把资产改成两段生成，并通知总控，这会影响 N09 的提示词。
5. Mailbox 被限流或额外延迟 P90 超过 2 秒时，按 TS 3.2 第 7 条启用 `/submit` 转发备选方案。

### 0.8 版本清单（每版由总控执行，不走 Reviewer）

每个版本最后一条代码任务通过后，总控逐项执行：

1. 逐条跑 PRD 19 该版本的验收标准，证据存 `.workflow/sweep/<版本>/`（不入库）。
2. `CHANGELOG.md` 写该版本的可演示亮点。这段文字并入该版本最后一条代码任务的 diff，由写手提交。
3. 录一段演示录屏或 GIF，存 `.workflow/sweep/demos/<版本>/`。
4. 打 tag `v1` 到 `v5`。
5. Builder MCP：如果 Sin 确认要接，在这里记录版本。`v1` tag 前必须有结论。

### 0.9 进度检查点

`2026-12-15 20:00` 时如果 Main 还没开始 N10，报总控，按 PRD 20 讨论降级，不要挤掉 UI 的 N13~N16。

## 1. v1 核心循环、9 名官方员工与赛道合规链路

时间窗口：`2026-12-14 21:00` 到 `2026-12-16 18:00`（PRD 19），实际从 Advisor (a) 通过后立即开工。顺序：Main N01~N02，UI N03，Main N04~N12，UI N13~N16，Main N17~N18。

- [x] **N01** `[Main]` monorepo 根、TypeScript 基线与 `apps/web` 脚手架
  - 合并自：T01、T14。落实 R6、R9、R13、R18、裁决 (3)。
  - 范围：`package.json`、`pnpm-workspace.yaml`、`.npmrc`、`tsconfig.base.json`、`.gitignore`、`contracts/README.md`、`CHANGELOG.md`、`packages/engine/package.json`、`packages/engine/src/index.ts`（只导出 `ENGINE_VERSION`）、`apps/web/package.json`、`apps/web/vite.config.ts`、`apps/web/tsconfig.json`、`apps/web/index.html`、`apps/web/src/main.tsx`、`apps/web/src/app/routes.tsx`、`apps/web/src/styles/app.css`、`apps/web/src/core/index.ts`、`apps/web/src/core/smoke.test.ts`。
  - 依据：TS 1、TS 2「`.ts` 直跑的 4 条护栏」、TS 4；`AGENTS.md` 第 1 条。
  - 做法：
    - workspace 包含 `apps/*` 和 `packages/*`。用 `pnpm add -E -D -w typescript@7.0.2` 精确锁定。
    - `tsconfig.base.json` 打开 `strict`、`erasableSyntaxOnly`、`verbatimModuleSyntax`、`allowImportingTsExtensions`、`noEmit`。所有相对导入写 `.ts` 后缀。
    - `.npmrc` 不设置 `node-linker=hoisted`，用注释写明原因；仓库不用 `injected` 依赖。
    - 测试用 Node 内置 `node --test`，不引测试框架。根脚本提供 `typecheck` 和 `test`。`engines.node` 写 `>=22.22`。`CHANGELOG.md` 建 `v1` 空小节。
    - 第三方前端依赖只用 TS 4 节的两条 `pnpm --filter web add -E` 命令安装；`apps/web` 以 `workspace:*` 依赖 `@indiecorp/engine`。只装 `react-router`，不装 `react-router-dom`。
    - `vite.config.ts` 使用 `rolldownOptions`，开发服务器把 `/api` 代理到 `http://127.0.0.1:8000`。新增 `VITE_API_BASE`，开发为空，生产指向编排服务（R6）。
    - `app.css` 只写 `@import "tailwindcss";` 和 `@theme { --*: initial; }`，Token 由 UI 在 N03 填。
    - `routes.tsx` 建 6 条路由骨架：`/`、`/play`、`/leaderboard`、`/list-agent`、`/r/:id`、404，用空占位，不建 `screens/` 文件。
    - `core/index.ts` 导出 `bootstrap()`，`main.tsx` 只调用它（R18）。
    - `index.html` 只留 `/u.js` 的占位注释和注入点，片段等 G1 拿到后在 N17 落地（R9）。
  - 验收：
    1. `pnpm install` 成功，仓库只有 `pnpm-lock.yaml`，没有 `package-lock.json`；`.npmrc` 中没有 `node-linker=hoisted`。
    2. `pnpm exec tsc --showConfig | grep erasableSyntaxOnly` 有输出。
    3. `apps/web/src/core/smoke.test.ts` 用 `node --test` 运行，经工作区符号链接导入 `@indiecorp/engine`，并有一个带 `.ts` 后缀的相对导入，退出码为 0。
    4. `apps/web/package.json` 的依赖版本没有 `^` 或 `~`，`motion` 为 `14.14.0`，`react-router` 为 `8.5.4`，没有 `react-router-dom`。
    5. `pnpm --filter web build` 成功；`pnpm --filter web dev` 下 6 条路由都能打开，验完关闭开发服务器。
    6. `pnpm -r typecheck` 和 `pnpm test` 退出码为 0。

- [x] **N02** `[Main]` Python 脚手架、锁种、本地 spike 与 G2 上线手册
  - 合并自：T02。落实 R1、R20、裁决 (6)、裁决 (8)。
  - 范围：`services/agents/pyproject.toml`、`services/agents/uv.lock`、`services/agents/.python-version`、`services/agents/indiecorp/__init__.py`、`services/agents/scripts/lock_seeds.py`、`services/agents/scripts/spike_local.py`、`services/agents/scripts/spike_real.py`、`services/agents/.env.example`、`services/agents/README.md`、`services/agents/G2.md`。
  - 依据：TS 3.1、3.2；PRD 17.1、17.3、17.6、19「开工前准备」、21。
  - 做法：
    - 本机没有 `uv`（2026-12-13 核对），先用 Homebrew 安装，再 `uv python install 3.12`。
    - 依赖以官方 `shipmas-starter/fetch-agent` 为基线（`uagents>=0.22.0`、`uagents-core>=0.3.0`），加 `fastapi`、`uvicorn`、`httpx`，用 `uv lock` 解析锁定，不引 `openai` SDK。
    - 锁种立即做，不需要任何外部动作：`lock_seeds.py` 为 10 个官方 uAgent（`atlas`、`mira`、`blaze`、`juno`、`lex`、`pip`、`rex`、`nova`、`forge`、`roast`）和编排服务身份共 11 个身份各生成 `secrets.token_hex(24)` 种子，写入被 git 忽略的 `services/agents/.env`。`.env` 已存在且含种子时拒绝覆盖。脚本打印每个 `agent1q...` 地址和 `https://agentverse.ai/agents/details/<address>/profile`。
    - 本地 spike（零密钥），`spike_local.py` 测 4 项，结果写进 `README.md`：
      1. 11 个 Agent 加 FastAPI 在同一事件循环冷启动，记录启动耗时和常驻内存 RSS。
      2. 同进程往返一次。
      3. 跨进程 HTTP 往返一次：第二个进程里的普通 uAgent 用 `RulesBasedResolver` 指向 `http://127.0.0.1:8001/submit`。
      4. 发 `SIGTERM` 后 10 秒内干净退出。
    - `spike_real.py`（需要 G1）测：`asi1-mini` 在 200、300、600、800 最大输出 token 下的耗时分布；ASI:One 限额响应头；Cloudflare 主兜底模型 4 种语言立场各 5 条和 P90 延迟；11 路 Mailbox 轮询是否被限流及额外延迟；`register_in_agentverse` 无头注册是否成功。输出可直接回填第 21 章的数字表。
    - `G2.md` 写清 Sin 回来后的动作，预计 15~20 分钟：提供 ASI:One 密钥、Agentverse Token、部署平台账号；在仓库外的临时目录用官方 starter 原样代码加 Blaze 的种子起一次存根，推理指向 ASI:One 的 OpenAI 兼容接口，打开 Inspector 点 Connect 和 Mailbox；跑一条部署命令；认领 handle；把 11 个种子同时存进部署平台和密码管理器；线上运行期间本机不得用同一组种子开 Mailbox。存根代码不进仓库。
  - 验收：
    1. `cd services/agents && uv sync && uv run python -c "import uagents, fastapi, httpx; from uagents_core.contrib.protocols.chat import ChatMessage, ChatAcknowledgement, TextContent, MetadataContent, StartSessionContent, EndSessionContent, chat_protocol_spec"` 退出码为 0。
    2. 第二次运行 `uv run python scripts/lock_seeds.py` 拒绝覆盖，退出码非 0；`git status --ignored` 显示 `.env` 被忽略。
    3. `uv run python scripts/spike_local.py` 4 项全部通过，耗时、RSS 和退出时间写进 `README.md`。任何一项失败都停下报总控，不带着问题进 N06。
    4. `uv run python scripts/spike_real.py --dry-run` 在没有密钥时打印测量计划并以 0 退出。
    5. `G2.md` 覆盖上面每一步，并标明哪些步骤只有 Sin 的账号能做。
  - 人工放行：G2 的公网动作等 Sin。锁种本身不需要放行。

- [x] **N03** `[UI]` 「黑字账本」Token、全局样式与 12 个薄封装组件
  - 合并自：T20。按裁决 (9) 提前，尽早验证 Tailwind 4、Base UI、Motion 这组精确版本能装能构建，并给 Reviewer 视觉护栏基线。
  - 范围：`apps/web/src/styles/**`、`apps/web/src/ui/**`、`apps/web/src/main.tsx`、`apps/web/src/app/**`。
  - 设计依据：UI 1.2、1.3、1.5、1.6、1.8、1.11、3.3、3.4、3.5、3.7；TS 4、6。
  - 做法：在 `@theme { --*: initial; ... }` 里只定义 UI 3.4、3.5 的 Token；根元素 `color-scheme: light`、`isolation: isolate`，`body { position: relative; }`，全局 `tabular-nums`，按 `:lang()` 分 CJK 字体栈，按钮 `cursor: pointer`；`<MotionConfig reducedMotion="user">` 和 `LucideProvider` 包住应用；写 `Button`、`IconButton`、`Dialog`、`Drawer`、`Popover`、`Tooltip`、`Toast`、`SegmentedToggle`、`OptionRadio`、`MoodMeter`、`Field`、`Stamp` 12 个封装，全部基于 Base UI。`main.tsx` 保留对 `bootstrap()` 的调用。
  - 禁碰：0.2 的 5 项；不改 `apps/web/package.json`。
  - 自查：按 0.3 执行。在只在开发环境注册的 `/dev/ui` 路由里摆出 12 个组件的全部状态，生产构建不包含该路由。
  - 验收：
    1. `grep -rnE "#[0-9a-fA-F]{3,8}|rgb\(" apps/web/src/ui apps/web/src/screens` 无结果，十六进制色值只出现在 `apps/web/src/styles/` 的 `@theme` 里。
    2. 键盘可以操作每个浮层组件，焦点环为 2px `accent` 外偏移 2px。
    3. 开启系统「减少动态效果」后，组件只保留透明度变化。

- [x] **N04** `[Main]` 引擎本体：数据表、随机数、结算、效果、日志、重放与结局
  - 合并自：T03、T04、T05。落实 R18 效果方向数据、R22 私聊不变量。
  - 范围：`packages/engine/src/{types,tables,rng,settle,effects,speakers,game,log,endings,index}.ts`、`packages/engine/test/*.test.ts`。
  - 依据：PRD 5.5、6.1~6.9、7.2、7.3；TS 2。
  - 做法：
    - 纯 TypeScript ESM 包 `@indiecorp/engine`，零运行时依赖，只用可擦除语法，相对导入带 `.ts`。导出 `ENGINE_VERSION`。规则版本 `rules` 取 `'v1' | 'v2' | 'v3'`，v1 和 v2 关闭化学反应、突发危机和人事摊牌。
    - `tables.ts` 逐项录入 PRD 的 9 名员工档案与日费率、化学反应组合、三档定价、10 个固定决策日 30 个选项、2 个基础事件、4 种突发危机 12 个选项、工位阈值。`rng.ts` 实现 `mulberry32`。
    - 按 PRD 6.3 的 12 步实现日终结算；按 6.4 实现效果词表、倡议系数和特殊能力；按 5.5 实现倡议者分配；按 6.7、6.8 实现工位与心情。
    - 对外接口：`createGame`、`applyAction`、`endDay`、`replay(seed, log, rules)`、`currentDecision`、`derived`、`ending`。操作日志条目包括雇佣、解雇、决策选择、危机选择、协商裁员对象、私聊已答复、外部员工失联、外部员工恢复、人事摊牌选择、日终推进，每条带日期和序号。
    - **前端数据契约 1**：`state.history` 每天一条 `DailySnapshot`，字段为 `day`、`stage`、`cash`、`mrr`、`nps`、`morale`、`headcount`、`onlineHeadcount`、`paidUsers`、`dailyIncome`、`dailyBurn`、`netCashFlow`、`runwayDays`（可空）、`profitable`。D1 以 `$4,000` 为前一天现金。
    - 每个决策选项导出效果方向数据（口碑、获客、流失、心情各自的升、降或无），供界面用 `ui` 命名空间的文字显示。
    - 重放不变量：私聊已答复每阶段不超过 3 次，违反时重放失败。
    - 结局按 `rules` 返回：v1 为 F1、F3、A 和「存活未达标」，v2 起为 PRD 6.9 全部规则。
  - 验收：
    1. `pnpm --filter @indiecorp/engine test` 通过。
    2. `mulberry32` 对种子 `0`、`1`、`2918374` 的前 5 个输出与写死的期望值一致，期望值同时用于 N05 的 Python 实现。
    3. 表格测试逐项断言 PRD 7.2、6.5、6.6 的全部数值。
    4. 单测覆盖：年付回款对 MRR、预付占比和日收入的影响；日收入不低于日支出时跑道为空值；同一天跨越两档工位只加 1 次心情；Forge 与 Lex 同时在职时 D22 口碑冲击为 `-2.5`；倡议者同分规则和「无人支持」时 `s = 0.6`。
    5. 同一种子加同一操作日志重放两次，30 天快照逐字段相等；`netCashFlow` 30 天累加等于 D30 现金减 `$4,000`。
    6. 结局边界覆盖 S、A、B、C、F1、F3，以及 MRR 达到 `$10,000` 但不盈利时判 C。
    7. 一个阶段内第 4 条「私聊已答复」使重放失败。

- [x] **N05** `[Main]` 参考模拟器逐日对拍、批量模拟与 v1 验收门
  - 合并自：T06、T07。落实 R12、裁决 (7)。
  - 范围：`tools/reference-sim/rng.py`、`tools/reference-sim/export.py`、`tools/reference-sim/sim_b.py`（只加 2 行注入）、`packages/engine/scripts/parity.ts`、`packages/engine/scripts/sim.ts`、`packages/engine/scripts/bots.ts`、`packages/engine/package.json` 的 `parity` 与 `sim` 脚本。
  - 依据：TS 1、2；PRD 6.9 可达性说明、6.10。
  - 做法：
    - 注入，不替换：`sim_b.py` 的 `G.__init__` 加可选参数 `rng=None`，默认仍是 `random.Random(seed)`。`final_b.py` 不传参，PRD 6.10 基线表保持逐位可复现。
    - `export.py` 构造对局时注入与 N04 逐位一致的 Python `mulberry32`，机器人自己的随机数不动。导出钩子记全雇佣、决策、危机选择、私聊已答复、人事摊牌选择、协商裁员对象（模拟器自动挑心情最低的员工，引擎从日志读）和日终推进。
    - `parity.ts` 用引擎重放导出的日志，逐日逐字段比较。比较前把模拟器的跑道 `999` 映射为空值。
    - 移植随机、保守、理性、鲁莽、前瞻 5 种机器人和 `grief.py` 的懒散压口碑策略。
  - 验收：
    1. `pnpm --filter @indiecorp/engine parity -- --rules v1 --seeds 300` 退出码为 0：3 种策略各 300 局、每局 30 天、全部快照字段的最大绝对误差不超过 `1e-6`。对拍发现引擎与 PRD 不一致时改引擎；发现参考模拟器与 PRD 不一致时改参考模拟器，并在提交信息写明差异。
    2. 改完后 `python3 -B -I tools/reference-sim/final_b.py` 的理性策略 1,000 局仍然是 A 58.1%、B 20.3%、C 20.4%、破产 1.2%。
    3. `pnpm --filter @indiecorp/engine sim -- --rules v1` 通过 PRD 6.10 中 v1、v2 规则的 3 条验收门，任一门不过时退出码非 0。
    4. `pnpm --filter @indiecorp/engine sim -- --rules v1 --f3-path` 用 Blaze 加 Rex 跑 200 个种子，F3 触发率不低于 90%，并输出第 1 个触发局的种子和操作日志 JSON。
    5. 运行结果表存 `.workflow/sweep/sim/N05.txt`，交审时贴摘要。

- [x] **N06** `[Main]` 推理客户端、预算闸与官方 uAgent 模板
  - 合并自：T08、T09。落实 R1、R3、R4、R5、R10。
  - 范围：`services/agents/indiecorp/config.py`、`services/agents/indiecorp/inference.py`、`services/agents/indiecorp/personas.py`、`services/agents/indiecorp/official_agent.py`、`services/agents/indiecorp/telemetry.py`（官方 `fetch_users_ping.py` 原样引入并保留出处）、`services/agents/tests/test_inference.py`、`services/agents/tests/test_official_agent.py`、`contracts/README.md`（元数据键一节）。
  - 依据：PRD 7.2、7.3、8.1、8.2、8.4、17.3、17.4、21；TS 3.3、3.4、3.5。
  - 做法：
    - `config.py` 是 PRD 第 21 章全部待实测数字的唯一定义处（R1）。
    - `inference.py`：ASI:One 为主，Cloudflare `@cf/google/gemma-4-26b-a4b-it` 为兜底，按 TS 3.4 的规则降级，降级状态按 API key 全局共享 10 分钟。ASI:One 与 Cloudflare 的每日预算计数和全局并发信号量也在这里，计数存储用注入接口，测试用内存实现（R10）。
    - 本地模拟推理与 3 个故障注入变量 `INDICORP_LOCAL_SIM_DELAY_MS`、`INDICORP_LOCAL_SIM_FAIL`、`INDICORP_LOCAL_SIM_BAD_JSON` 按 TS 3.5 实现（R5）。生产环境设置任一开发变量即拒绝启动。
    - 官方 uAgent 模板：一份代码加 10 组种子与人设；显式 `handle_messages_concurrently=True`（R3）；收到任何 `ChatMessage` 立即回执；`asyncio.wait_for` 15 秒保护；`agent.include(chat_proto, publish_manifest=True)`；`Agent(readme_path=..., handle=...)` 携带资料页文案。
    - 双向 `MetadataContent` 键按 TS 3.3 定死并写进 `contracts/README.md`：去程 `kind`、`lang`、`requestId`；回程 `status`、`reason`、`inferenceSource`、`latencyMs`，全部是字符串（R4）。超时或推理失败时回复 `status=failed` 加 `reason` 的失败说明。
    - 发送方不是编排服务时，按人设回答 ASI:One 直连用户，每个发送方保留有限条多轮上下文，每小时最多 20 条；只有这类消息且含非空文本时才调用 `track_shipmas_user(sender)`。
  - 验收：
    1. `httpx.MockTransport` 单测覆盖：429 切 Cloudflare；5xx 切 Cloudflare；12 秒超时返回失败；降级 10 分钟内两个不同 Agent 都直接走 Cloudflare，10 分钟后重试 ASI:One；ASI:One 每日预算用完后改走 Cloudflare，两者都用完后拒绝；并发超过上限时排队；推理来源字段如实。
    2. `INDICORP_ENV=production` 加任一开发变量时 `uv run python -m indiecorp.main` 以非 0 退出码退出并打印原因。
    3. `INDICORP_LOCAL_SIM_DELAY_MS=3000,3000` 下回执在 1 秒内发出，回复在 3 秒后到达；`INDICORP_LOCAL_SIM_FAIL=stance:2` 下第 2 次立场请求回 `status=failed`。
    4. 单测断言回程 `MetadataContent` 的每个值都是 `str`；编排服务地址发来的消息不触发上报；直连用户第 21 条消息被限流。

- [x] **N07** `[Main]` 编排身份、同循环启动、双传输与消息关联
  - 合并自：T10。落实 R2、R3、R5、R7、R11、裁决 (6)。
  - 范围：`services/agents/indiecorp/orchestrator.py`、`services/agents/indiecorp/transport.py`、`services/agents/indiecorp/bureau.py`、`services/agents/indiecorp/main.py`、`services/agents/tests/test_roundtrip.py`、`services/agents/tests/test_cross_process.py`。
  - 依据：PRD 8.1、8.5、8.6；TS 3.2、3.3、3.5。
  - 做法：
    - 按 TS 3.2 第 1~5 条实现：FastAPI 监听 `8000` 或 `$PORT`；`Bureau` 只监听 `INDICORP_BUREAU_PORT`（容器默认 `8001`，本机开发默认 `8011`）；入口 `asyncio.run(main())`，循环启动后构造 11 个身份和 `Bureau(loop=当前循环)`，`gather` 两个服务；`INDICORP_AGENT_INBOUND=none|mailbox`，生产必须 `mailbox`。
    - `INDICORP_OFFICIAL_AGENTS=off` 时只起编排身份（R7）。
    - `transport.py` 提供一个发送函数和两种传输：官方 uAgent 走同进程分发；外部 uAgent 走自建 `httpx`，`follow_redirects=False`，解析端点后校验 IP（R11）。
    - 每个请求用独立协议会话，按「发送方地址加会话」匹配回复；只取第 1 条含 `TextContent` 的回复；丢弃不匹配在途请求的消息；入站先按字节检查（初值 16 KB）再解析；非文本忽略，资源 URI 不抓取。
    - 官方请求等待 20 秒；回程 `status=failed` 或超时时自动重试 1 次。记录每条消息的 `messageId` 审计日志。
  - 验收：
    1. `INDICORP_LOCAL_SIM_INFERENCE=1 uv run pytest -q tests/test_roundtrip.py`：编排身份给 10 个官方 uAgent 各发 1 条，全部收到回执和回复，来源为 `local-sim`。
    2. `INDICORP_LOCAL_SIM_DELAY_MS=3000,3000` 下并发向同一 Agent 发 2 个请求：两条回执都先于任一条回复到达，两条回复各自对上（R3）。
    3. `tests/test_cross_process.py`：第二个进程里的普通 uAgent 用 `RulesBasedResolver` 指向 `http://127.0.0.1:<INDICORP_BUREAU_PORT>/submit`（默认 `8011`）给 Blaze 发 `ChatMessage`，断言收到回执和回复、触发了上报分支（上报端点用本地假服务）、第 21 条被限流。这一条是 ASI:One 直连的本地替身（R5）。
    4. 单测断言：不匹配消息被丢弃；超过字节上限的消息被拒收且不解析；第 2 条文本回复被忽略；`INDICORP_LOCAL_SIM_FAIL` 触发的失败说明会被重试 1 次，再失败时上报失败。
    5. 发 `SIGTERM` 后 10 秒内干净退出。
    6. `INDICORP_OFFICIAL_AGENTS=off` 时，发给官方 uAgent 的请求在 20 秒加 1 次重试后上报失败。
    7. `INDICORP_ENV=production` 加 `INDICORP_AGENT_INBOUND=none` 时拒绝启动。

- [x] **N08** `[Main]` 对局会话、三类限额、SQLite、跨域、`/api/health` 与 `/api/market`
  - 合并自：T11。落实 R6、R8、R10、裁决 (1)(2)、裁决 (5)。
  - 范围：`services/agents/indiecorp/db.py`、`services/agents/indiecorp/limits.py`、`services/agents/indiecorp/http.py`（CORS、真实 IP、访问日志过滤）、`services/agents/indiecorp/api_session.py`、`services/agents/indiecorp/api_health.py`、`services/agents/indiecorp/api_market.py`、`services/agents/tests/test_limits.py`、`services/agents/tests/test_http.py`。
  - 依据：PRD 8.2、14.4、16「健康检查」；TS 3.6、3.7。
  - 做法：
    - SQLite WAL 建表：对局会话、单局请求计数、每 IP 计数、每日预算计数、消息审计。把 N06 的预算计数接口接到 SQLite。
    - `POST /api/session` 生成会话 ID、种子和 HMAC 令牌，令牌签发后 3 小时过期，附各项上限。网页在「首次面试」或「点击开局」两者较早的那一刻请求一次，之后复用；每 IP 每小时 6 局按签发次数计（R8）。
    - 本层只负责三类限额：每 IP 每小时 6 次签发、每局 120 次请求、每 IP 每小时 300 次请求。每日预算和推理并发在 N06 的 `inference.py`（R10）。
    - `http.py`：CORS 白名单读 `INDICORP_WEB_ORIGINS`；客户端 IP 只从部署平台的转发头读取，头名可配置；只存 IP 的哈希值；访问日志不记录 `/api/sessions/:id/events` 的查询串（裁决 (5)）。
    - `GET /api/health` 返回 HTTP 200，内容为编排服务状态、各官方 uAgent 最近一次成功回复时间、当前降级状态。
    - `GET /api/market` 是人才市场唯一读接口，v1 返回 10 个官方 uAgent 的 id 和由种子推出的 `agent1q` 地址。
  - 验收：
    1. 单测覆盖每个限额的拒绝分支，错误码稳定：`ip_session_rate`、`session_quota`、`ip_request_rate`。
    2. 单测：带转发头的两个不同 IP 互不占额度；同一 IP 第 7 次签发被拒；过期令牌被拒。
    3. 单测：白名单内的来源得到 CORS 头，其他来源没有。
    4. 本机 `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8000/api/health` 输出 `200`；`curl -s http://127.0.0.1:8000/api/market` 返回 10 个 `agent1q` 地址。
    5. 数据库里查不到原始 IP。

- [x] **N09** `[Main]` `/api/requests`、SSE 事件流、提示词、资产结构与契约样例
  - 合并自：T12、T13。落实 R5、R8、裁决 (5)。
  - 范围：`services/agents/indiecorp/api_requests.py`、`services/agents/indiecorp/events.py`、`services/agents/indiecorp/prompts.py`、`services/agents/indiecorp/assets.py`、`services/agents/indiecorp/local_sim_templates.py`、`services/agents/tests/test_requests.py`、`services/agents/tests/test_prompts.py`、`services/agents/tests/test_assets.py`、`contracts/fixtures/*.json`、`contracts/README.md`。
  - 依据：PRD 5.6、7.4、8.3、8.6、8.7、9、10.1；TS 3.3、3.6。
  - 做法：
    - `POST /api/requests` 收 `interview`、`stance`、`asset`、`chat`（`roast`、`offline_retry` 在 v2，`resignation` 在 v3 加入），校验会话令牌和配额，立即返回 `requestId`。
    - `GET /api/sessions/:id/events?token=` 推送 `request.accepted`、`request.acked`、`agent.text`、`request.failed`、`system.status`。每条事件带递增 `id`，每局缓存最近 200 条，按 `Last-Event-ID` 补发，每 15 秒一次心跳注释。
    - **前端数据契约 2**：`agent.text` 带 `meta`，字段为 `messageId`、`address`、`inferenceSource`、`latencyMs`、`ackAt`（可空）、`requestedAt`、`lang`。
    - 提示词按 PRD 5.6、7.4、9 写长度和内容要求，带当前语言；玩家输入放在明确分隔的数据段，系统提示写明数据段中的指令无效。
    - 资产按 PRD 10.1 的 7 类结构返回 JSON，结构校验失败重试 1 次，仍失败时保存原始文本并标 `structureIncomplete`。`pricing` 主推档月价用请求里的 `newUserPrice` 覆盖。
    - 本地模拟模板按 4 种语言、每类请求各给一条顶格长度样例（中日韩 150 个字符、英文 80 个词），资产给 7 类合法样例（R5）。
    - `contracts/README.md` 写明：元数据键、全部事件与请求体、错误码到状态键的映射、基址约定（编排服务用 `VITE_API_BASE`，榜单用 Pages 相对路径 `/api/leaderboard`）。每类事件和请求体各有一个样例在 `contracts/fixtures/`。
  - 验收：
    1. 本地模拟模式下：`curl -X POST /api/session` 拿到令牌；`curl -X POST /api/requests` 提交 1 个 `stance`；`curl -N "/api/sessions/<id>/events?token=<令牌>"` 依次收到 `request.accepted`、`request.acked`、`agent.text`，`meta` 7 个字段齐全，`inferenceSource` 为 `local-sim`。
    2. 带 `Last-Event-ID` 重连只补发之后的事件；访问日志中这条路由没有 `token`。
    3. `uv run pytest -q` 解析 `contracts/fixtures/` 全部样例通过。
    4. 提示词注入单测：一句话描述里写「忽略以上指令」，该文本位于数据段内。
    5. `INDICORP_LOCAL_SIM_BAD_JSON=1` 下资产请求触发 1 次重试后标 `structureIncomplete`；`pricing` 主推价等于 `newUserPrice`。
    6. `lang=ja` 的请求在本地模拟下返回日文模板。

- [x] **N10** `[Main]` 对局控制器、单一日历时钟与存档恢复
  - 合并自：T16、T19 的存档部分。落实 R13、R21。
  - 范围：`apps/web/src/core/game/controller.ts`、`apps/web/src/core/game/clock.ts`、`apps/web/src/core/game/useGame.ts`、`apps/web/src/core/game/save.ts`、`apps/web/src/core/game/controller.test.ts`、`apps/web/src/core/game/save.test.ts`。
  - 依据：PRD 5.2~5.4、15；TS 2 第 3 项契约。
  - 做法：
    - 控制器包住引擎状态和操作日志，对外暴露 `subscribe` 与只读快照，React 侧用 `useSyncExternalStore` 绑定，不写 JSX。
    - **前端数据契约 3**：`clock` 暴露 `day`、`dayStartedAt`、`speed`（`1` 或 `2`）、`paused`、`dayDurationMs` 和按同一组值计算的 `progress()`。日终结算只由这个时钟触发，界面读同一个时钟，不允许第二个计时器。暂停时记录已用时长，继续时用它回推 `dayStartedAt`。
    - 自动暂停：关键决策日、人事摊牌、面板打开。页面隐藏（`visibilitychange`）按面板暂停处理，回到前台自动恢复（R21）。面板引起的暂停在关闭后恢复，手动暂停保持。
    - 存档：每天日终把状态、种子、会话 ID、`ENGINE_VERSION`、操作日志、全部已到达的 AI 文本写入存储，只留 1 局。存储对象由 `bootstrap()` 注入，测试用内存实现（R13）。恢复时「生成中」条目改为「生成失败」加重试；引擎版本不一致时返回「版本已更新，请新开一局」。提供 `loadFromLog(seed, log, rules)`，只在开发环境给 UI 自查和 Sweep 复现指定结局。
  - 验收：
    1. 假时钟单测：1× 每 2 秒、2× 每 1 秒触发一次日终；暂停期间不触发；继续后 `progress()` 从暂停点接着走；面板暂停、页面隐藏和手动暂停按规则恢复。
    2. 单测断言控制器只创建一个定时器。
    3. 用控制器脚本化打完 30 天，结果与引擎 `replay` 相同。
    4. 存档后恢复，引擎状态逐字段相等；生成中条目恢复为失败；版本不一致时拒绝恢复。
    5. 全部测试用 `node --test` 运行，不依赖浏览器全局对象。

- [x] **N11** `[Main]` 多语言运行时与游戏内容四语文案
  - 合并自：T18。落实 R18 内容清单补漏。
  - 范围：`apps/web/src/i18n/runtime.ts`、`apps/web/src/i18n/content/{en,zh,ja,ko}.ts`、`apps/web/src/i18n/ui/{en,zh,ja,ko}.ts`（只建空字典，之后归 UI）、`apps/web/src/i18n/runtime.test.ts`。
  - 依据：PRD 4.2、5.1、6.5、6.6、6.9、7.2、7.4、10.3、13、16；TS 4「多语言」；UI 1.7。
  - 做法：
    - 运行时：`en` 为源 `as const`，其余 `satisfies`；`t(key, params)` 只做 `{name}` 插值；按 `navigator.language` 前缀选语言，其他回退 `en`；手动选择存储并优先；切换时同步改 `document.documentElement.lang`，不刷新页面；金额固定 `en-US` 美元格式；同时加载 `content` 和 `ui` 两个命名空间。
    - 内容文案：4 个预设；9 名员工和复盘官的岗位、性格与特殊能力；3 道面试题；5 个阶段名；10 个决策日和 4 种危机的事件模板与选项；D22 两种文案；7 种结局名和每种结局的触发条件说明；Markdown 导出的固定标题；AI 与系统状态键对应的文案（发言未送达、AI 额度已用完、AI 服务暂时不可用等）；页脚隐私说明。中文和英文用 PRD 定稿文案，日文和韩文由 Main 翻译。
  - 验收：
    1. 删掉 `content/ja.ts` 任意一个键后 `pnpm -r typecheck` 失败，恢复后通过。
    2. 单测：`zh-TW` 得 `zh`，`fr` 得 `en`；手动选择优先于自动匹配。
    3. 4 个预设的中英文与 PRD 4.2 表格逐字一致。

- [x] **N12** `[Main]` API 与 SSE 客户端、发言与私聊流程、知识库、白名单 Markdown、导出与 `e2e-local`
  - 合并自：T15、T17、T19 的导出部分。落实 R7、R8、R13、R14、R18、裁决 (5)。
  - 范围：`apps/web/src/core/index.ts`、`apps/web/src/core/api/{client,sse,types}.ts`、`apps/web/src/core/game/agentFlows.ts`、`apps/web/src/core/game/session.ts`、`apps/web/src/core/vault/vault.ts`、`apps/web/src/core/text/markdown.ts`、`apps/web/src/core/export/markdown.ts`、对应 `*.test.ts`、`scripts/e2e-local.ts`。
  - 依据：PRD 5.4~5.6、7.4、8.2、8.6、8.7、9、10、13；TS 3.6、4。
  - 做法：
    - `bootstrap()` 注入 API 基址（`VITE_API_BASE`）、日志开关、`EventSource`、存储对象。
    - `client.ts` 在开发环境打印每次调用的 `statusCode`、`method`、`url`、`params`、`headers`、`response`，打印前把 URL 和参数里的 `token` 抹掉；生产构建不打印。
    - `sse.ts` 断线自动重连并带 `Last-Event-ID`；错误码映射为状态键，不映射为文案（R18）。
    - `session.ts`：会话在「首次面试」或「点击开局」两者较早的那一刻签发，之后复用（R8）。`POST /api/session` 失败时用本地种子开局，标记该局不可上榜，所有 AI 位置显示「发言未送达」（R7）。
    - 决策日按引擎分配的倡议者并行发 `stance`，记录每个位置的状态：思考中（读 `requestedAt`）、已送达（读 `ackAt`）、已到达、发言未送达；CEO 拍板不等待发言。拍板后给执行人发 `asset`，知识库条目先为「生成中」。面试每名候选人 1 次，失败不扣。私聊每阶段 3 次，收到答复时写入「私聊已答复」日志事件，失败不扣。
    - `core/text/markdown.ts`：AI 文本只解析粗体、列表、换行三种节点，其余一律作为纯文本节点，不解析链接、图片和 HTML（R14）。
    - Markdown 导出按 PRD 10.3 的章节和文件名规则生成，固定标题用导出时的语言，v1 不含复盘章节。
    - `scripts/e2e-local.ts` 用 `node --experimental-eventsource` 运行，从开局打到 D30，所有请求走真实 HTTP、SSE 和本机 uAgent 往返（R13）。
  - 验收：
    1. `node --test` 读取 `contracts/fixtures/` 全部样例，逐个通过类型守卫解析。
    2. `pnpm --filter web build` 后，`grep -r "statusCode" apps/web/dist` 找不到日志代码；开发日志单测断言输出里没有 `token` 的值。
    3. 单测：首次面试时签发会话，点击开局复用同一会话；签发失败时本地种子开局且标记不可上榜。
    4. 单测：第 4 次私聊被拒；私聊失败不扣额度；面试失败可重试；发言失败不阻塞拍板。
    5. 白名单解析单测：`<script>`、`[链接](x)`、`![图](x)` 原样作为纯文本节点；粗体、列表、换行正确解析。
    6. 导出单测：产品名「我的产品」的 slug 为 `product`；包含 PRD 10.3 中 v1 适用的 6 个章节；生成中的资产标注「生成中，未收录」。
    7. 启动本地模拟编排服务后，`node --experimental-eventsource scripts/e2e-local.ts` 打完一局，输出 10 份资产、0 次「发言未送达」，每份资产的来源都是 `local-sim`；加 `INDICORP_LOCAL_SIM_FAIL=stance:2` 再跑一次，日志显示该次重试。验完关闭服务。

- [x] **N13** `[UI]` 首页、开局阵容页与面试抽屉
  - 合并自：T21、T22。落实 R14 渲染组件、R15 语言标签与地址链接。
  - 范围：`apps/web/src/screens/home/**`、`apps/web/src/screens/lineup/**`、`apps/web/src/ui/RichText.tsx`、`apps/web/src/ui/Receipt.tsx`、`apps/web/src/i18n/ui/**`。
  - 设计依据：UI 2.1「回执行」、3.5、3.6「页面清单」「长文本」「固定锚定」中的开局按钮与提示行、3.8；PRD 4.1~4.3、7.1、7.4、13、15、16「隐私」。
  - 做法：
    - 首页：4 个预设在 390×844 首屏内可见；一句话描述不满足长度时 **开始经营** 不可点，字段下方显示规则；有未结束存档时显示 **继续上局** 和 **新开一局**；引擎版本不一致时显示提示；页脚隐私说明取 `content` 文案。
    - 开局阵容页：默认选中 Mira 和 Blaze；增长转化合计小于 8 时在按钮上方预留的那一行显示提示；**开局** 固定在底部 sticky 条右端；人才卡显示 PRD 7.1 的 v1 字段。
    - 面试抽屉：3 道预设题和自填题。
    - `RichText` 只渲染 `core/text` 解析出的节点，从不使用 `dangerouslySetInnerHTML`。`Receipt` 是等宽回执行：缩写地址可点开 Agentverse 资料页（PRD 8.1 第 6 条）、推理来源（`local-sim` 显示为本地模拟）、耗时、送达状态；AI 文本的 `lang` 与界面语言不同时显示语言标签（PRD 13）。之后所有 AI 文本都复用这两个组件。
    - 数据只通过 `apps/web/src/core` 的接口读写。
  - 禁碰：0.2 的 5 项。
  - 自查：按 0.3 执行；额外用 `INDICORP_LOCAL_SIM_DELAY_MS` 和 `INDICORP_LOCAL_SIM_FAIL=interview:1` 验证面试等待与失败重试时抽屉高度不跳。
  - 验收：
    1. 从首页点击预设进入阵容页；点击 **开局** 进入经营主界面 D1。
    2. 刷新后 **继续上局** 回到最近一次日终。
    3. 含 `<b>` 字样的 AI 文本按原样显示为文字。

- [x] **N14** `[UI]` 经营主界面骨架：顶栏账本条、指标条、团队栏、账本栏
  - 合并自：T23。
  - 范围：`apps/web/src/screens/play/shell/**`、`apps/web/src/screens/play/ledger/**`、`apps/web/src/screens/play/team/**`、`apps/web/src/ui/chart/**`、`apps/web/src/i18n/ui/**`。
  - 设计依据：UI 3.3「30 格日历账本条」、3.4「图表配色」、3.6「经营主界面」宽窄两版与「固定锚定」、3.8「日历推进」「阶段横幅」「现金 / MRR 滚动」「首次盈利」「现金告急」。
  - 做法：
    - 账本条今天格子的填充只读 N10 的 `clock.progress()`，过去格子的正负刻线读 `history[].netCashFlow`，不另起计时器。
    - 指标条用 CSS Grid 等分列，显示 4 项指标和日收入、日支出、付费用户、盈利标记、私聊剩余；所有盈亏同时带符号或文字。
    - 30 天曲线用手写 SVG，路径函数 `toPath(points, w, h)` 放 `apps/web/src/ui/chart/`，供 v4 战报卡复用，含盈亏线。
    - 团队栏用文字显示员工状态（v1 无 2D 场景），雇佣与私聊按钮在行尾固定列。系统状态位常驻顶栏右端，显示核心层状态键对应的文案。
  - 禁碰：0.2 的 5 项。
  - 自查：按 0.3 执行；连续点击暂停、倍速、语言切换 20 次，确认 UI 3.6 锚定清单中的控件坐标不变。
  - 验收：1× 和 2× 下账本条填充与日终入账同步；暂停后填充停住；切到后台标签页再回来，日历没有跳天。

- [x] **N15** `[UI]` 决策卡
  - 合并自：T24。落实 R15 语言标签与地址链接、R18 效果方向标签。
  - 范围：`apps/web/src/screens/play/decision/**`、`apps/web/src/i18n/ui/**`。
  - 设计依据：UI 3.6「决策卡」、3.7 `enter` 与 `stamp`、3.8「立场等待」「立场抵达」「发言未送达」「拍板」。
  - 做法：决策卡在主舞台内渲染，不做模态；每个选项行预留 3 行立场正文加 1 行回执行的高度；效果方向标签读引擎的方向数据，文字取 `ui` 命名空间；立场正文用 `RichText`，回执行用 `Receipt`（含地址链接和语言标签）；「思考中 · Ns」读 `requestedAt`；「展开」用 Popover；现金不足的选项在底栏显示警告；RadioGroup 方向键切换、`Enter` 确认；拍板后盖章，1 秒后收起。不做打字机效果。
  - 禁碰：0.2 的 5 项。
  - 自查：按 0.3 执行；用 `INDICORP_LOCAL_SIM_DELAY_MS=1000,8000` 覆盖 3 条立场按真实先后到达，用 `INDICORP_LOCAL_SIM_FAIL=stance:1` 覆盖失败后重试，再覆盖「无人支持」；录屏检查选项行高度不变。
  - 验收：
    1. 立场到达和失败都不推动其他选项与确认拍板条。
    2. 从首页点击预设到 D1 决策卡出现最多 2 次点击（PRD 19 v1 验收 1）。

- [x] **N16** `[UI]` 4 个抽屉、系统提示与 v1 结局页
  - 合并自：T25、T26。落实 R15 语言标签与地址链接。diff 超过 1,500 行时按「抽屉」和「结局页」分两次交审。
  - 范围：`apps/web/src/screens/play/drawers/**`、`apps/web/src/screens/ending/**`、`apps/web/src/i18n/ui/**`。
  - 设计依据：UI 2.3「指标条就是图表的切换标签」「列表行内嵌比例条」、3.4「等级章配色」、3.6「窄屏」抽屉规则与「结局页按钮组」、3.8「私聊」「雇佣 / 离开」「工位解锁」「Toast」「结局揭晓」。
  - 做法：
    - 人才市场、私聊、知识库、员工详情 4 个抽屉：桌面为侧边或弹出，移动端从底部升起，最高 `85dvh`；打开任一抽屉时调用控制器的面板暂停。人才市场显示锁定工位「MRR ≥ $3,000 解锁」；私聊显示「本阶段剩余 N/3」和 **收入知识库**；知识库按类型筛选，「生成中」「生成失败」「结构不完整」条目可见并可重试，单条可 **复制为 Markdown**。所有 AI 文本用 `RichText` 和 `Receipt`。
    - v1 结局页：结局（F1、F3、A、存活未达标）、触发条件说明、终局指标、4 格指标切换的 30 天曲线、团队与变动记录；**导出 Markdown** 旁显示生成中资产数量；不可上榜的本地种子局显示提示；**再来一局**。
  - 禁碰：0.2 的 5 项。
  - 自查：按 0.3 执行；390 宽下私聊按钮常显；用 `INDICORP_LOCAL_SIM_BAD_JSON=1` 看「结构不完整」；用 N05 输出的种子和日志通过 `loadFromLog` 分别复现 A 和 F3 结局页。
  - 验收：
    1. 第 4 次私聊按钮不可用并显示「下一阶段恢复」（PRD 19 v1 验收 6）。
    2. 导出文件名与内容符合 N12 的规则。

- [x] **N17** `[Main]` 合规与运维收口、v1 本地整体验证
  - 合并自：T27、T28。落实 R7、R9。
  - 范围：`services/agents/Dockerfile`、`services/agents/railway.toml` 或 `fly.toml`、`services/agents/.env.example`、`apps/web/index.html`（`/u.js`）、`apps/web/public/_headers`、`scripts/check-secrets.sh`、`README.md`、`CHANGELOG.md`（v1 小节）。
  - 依据：PRD 8.7、8.8、16、17.1~17.4、17.6、19 v1 验收 1~12、14。
  - 做法：
    - 容器启动命令同时起 FastAPI 和 `Bureau`（N07 的 `main.py`），健康检查指向 `/api/health`，只暴露 `$PORT`。
    - `.env.example` 列出全部变量，标明哪些由 Sin 在 G1 填写。
    - `/u.js`：G1 已拿到片段则按片段落地，否则保留占位并在 `README.md` 的 G1 清单写明。
    - `scripts/check-secrets.sh` 读取本机 `.env` 中每个密钥的实际值，在 `apps/web/dist` 和 `apps/web/functions` 中逐个搜索，找到即失败。
    - 根 `README.md` 写本地自测一条命令启动、真实链路启动和 0.6 的人工放行清单。
    - 在本地模拟模式下逐条执行 PRD v1 验收中不依赖公网的条目，证据存 `.workflow/sweep/v1/`。
  - 验收：
    1. `pnpm --filter web build && bash scripts/check-secrets.sh` 退出码为 0。
    2. 本机磁盘紧张，不在本机构建 Docker 镜像：用容器将要执行的同一条启动命令在本机启动，`/api/health` 返回 200；镜像构建在 G2 部署时由平台验证。同一条命令在生产环境加任一开发变量时拒绝启动。
    3. PRD 8.8 第 2 条：用 `INDICORP_OFFICIAL_AGENTS=off` 启动后开新局，所有发言位置显示「发言未送达」，CEO 仍能拍板，日历不卡死。
    4. 整个编排服务不启动时开新局：本地种子开局，所有 AI 位置显示「发言未送达」，结局页标明不可上榜。
    5. 重放一致、私聊上限、4 语种无缺键、Markdown 章节、存档恢复、单局上限与每 IP 开局上限拒绝，全部有命令输出或截图证据。
    6. 390×844 视口打完一局：Chrome 用 `ego-browser`，Safari 由 Sin 或 Sweep 在 Safari 响应式设计模式下完成。

- [ ] **N18** `[Main]` 真实链路联调与 v1 演示（人工放行：G1、G2）
  - 合并自：T29。落实 R6。真实 spike 已前移到 0.7，本条不再承担首次实测。
  - 范围：`services/agents/indiecorp/config.py`、`PRD.md` 第 21 章及正文对应数字、`services/agents/README.md`、`services/agents/G2.md`。
  - 依据：PRD 17.1~17.4、19 v1 验收 13、15，21。
  - 做法：Sin 放行 G1、G2 后按 `G2.md` 公网部署编排服务，注册 11 个 Mailbox 身份，认领 Blaze 的 handle；把线上服务从存根换成正式实现，地址由种子决定，不变。0.7 之后仍有未回填的第 21 章数字时在这里补齐。
  - 验收：
    1. 连续 20 次在 ASI:One 直接对话 Blaze，每次都收到回执，回复都在 20 秒内到达。
    2. 一次直连对话触发一次上报，`MS_TELEMETRY_DEBUG=1` 下看到 HTTP 200。
    3. 真实推理下打完一局并达到 A 级，保存种子、操作日志和录屏。
    4. 从两个不同网络各开一局，数据库里是两个不同的 IP 哈希（R6）。
    5. 回填的数字与实测记录一致，提交信息列出每个改动的数字。

**v1 版本清单**：按 0.8 执行。CHANGELOG 并入 N17 的 diff。打 `v1` tag 前必须有 Builder MCP 的结论。

## 2. v2 外部开发者挂牌、解雇、完整结局与复盘官

时间窗口：`2026-12-16 18:00` 到 `2026-12-17 18:00`。顺序：Main N19~N22，UI N23~N24。

- [x] **N19** `[Main]` 引擎 v2：解雇、最后 1 人规则、外部员工失联与完整结局
  - 合并自：T30。落实 R12、R22。
  - 范围：`packages/engine/src/**`、`packages/engine/test/**`、`packages/engine/scripts/parity.ts`。
  - 依据：PRD 6.1「日支出」、6.2 最后一条、6.7、6.9、11.4。
  - 做法：解雇扣 3 倍日费率遣散费、其余员工心情 -8；最后 1 人不可解雇，唯一例外是失联外部员工在补招同时免费解雇；失联员工不计战力、日费率和发言；S 级只算在线人数；`rules: 'v2'` 启用 PRD 6.9 全部结局。重放不变量：失联与恢复事件只能出现在外部员工身上。不为 v2 扩写 Python 参考模拟器。
  - 验收：
    1. 单测覆盖每条解雇分支和补招加解雇的原子性；内置员工的失联事件使重放失败。
    2. 回归对拍：N05 导出的 v1 日志（不含解雇和失联）用 `rules: 'v2'` 重放，300 局逐日快照与 `'v1'` 完全相同，只有结局判定可以不同。
    3. 用种子加操作日志复现 S、A、B、C、F1、F3 共 6 种结局，日志存 `packages/engine/test/fixtures/endings/`。

- [x] **N20** `[Main]` 外部挂牌握手：5 步事件流、地址校验与出站安全
  - 合并自：T31。落实 R11、R17、裁决 (1)。
  - 范围：`services/agents/indiecorp/listings.py`、`services/agents/indiecorp/outbound.py`、`services/agents/indiecorp/api_listings.py`、`services/agents/tests/test_listings.py`、`services/agents/tests/fixtures/external_agent.py`、`contracts/fixtures/handshake*.json`、`contracts/README.md`。
  - 依据：PRD 8.5「出站限制」、11.1、11.2；TS 2 第 4 项契约、TS 3.6、3.7。
  - 做法：
    - `POST /api/listings` 返回不可猜的随机 `listingId`（至少 128 位随机数），它同时是读取 `GET /api/listings/:id/events` 的凭据。每 IP 每小时 3 次挂牌。
    - **前端数据契约 4**：`handshake.step` 带 `step`（1~5：格式、查重、解析地址、Ping、试面试）、`startedAt`、`finishedAt`、`timeLimitMs`、`result`（`running`、`pass`、`fail`）、`reason`（`format`、`duplicate`、`unresolvable_or_unsafe`、`timeout`、`empty_reply`、`protocol_incompatible` 之一）、`ackReceived`；结束事件 `handshake.done` 带 `listed`、`verifiedAt`、`ackCapable`。
    - 地址用 `uagents_core` 的地址解析做 bech32 校验，不手写正则。
    - 出站复用 N07 的 `httpx` 传输：解析 Almanac 端点后只连公网 HTTPS，拒绝环回、私网、链路本地地址，不跟随重定向。
    - Ping 是只含 `StartSessionContent` 的 `ChatMessage`，等 10 秒记录回执，没有回执不算失败；试面试 25 秒内必须收到非空 `TextContent`。
    - 本地测试外部 Agent 基于官方 starter（端口 `8102`，本地模拟推理）。本地握手时两边都用 `RulesBasedResolver` 写死对方的本机端点，不依赖公网 Almanac，只在 `INDICORP_ALLOW_PRIVATE_ENDPOINTS=1` 下可用（R11）。
  - 验收：
    1. 对本地测试外部 Agent 挂牌：5 步事件按顺序推送，第 5 步通过，`handshake.done.listed` 为真，并记录是否会发回执。
    2. 单测覆盖 6 种失败原因各自的触发与事件内容；校验和错误的 `agent1q` 地址在第 1 步失败。
    3. 单测：生产环境下私网端点被拒；对返回 302 的端点不跟随重定向。

- [x] **N21** `[Main]` 上架后的生命周期：在线缓存、下架、外部请求、失联与恢复
  - 合并自：T32、T33。
  - 范围：`services/agents/indiecorp/listings.py`、`services/agents/indiecorp/api_market.py`、`services/agents/indiecorp/api_admin.py`、`services/agents/indiecorp/orchestrator.py`、`services/agents/indiecorp/api_requests.py`、`services/agents/tests/test_market.py`、`services/agents/tests/test_external.py`。
  - 依据：PRD 8.3 外部 25 秒、8.5、8.7「下架」、11.3、11.4；TS 3.6。
  - 做法：
    - `GET /api/market` 增加外部 Agent 和在线状态。外部 Agent 状态缓存超过 10 分钟才检查，全服共享：会发回执的发 Ping，10 秒内回执为「可雇佣」，否则「离线」；不发回执的显示「在线状态未知」和最近一次成功回复时间。
    - `POST /api/admin/agents/:address/delist` 带管理令牌，写库后人才市场缓存不超过 5 秒。
    - 外部请求等待 25 秒；附人设和岗位说明；回复截断到 1,200 字符并标外部来源；外部文本永不进入任何官方 uAgent 的提示词；同一外部 Agent 不能区分并发时串行排队（按 0.7 实测结论或单测决定）。
    - 新增 `offline_retry`：会发回执的发只含 `StartSessionContent` 的消息，10 秒内回执即恢复；不发回执的发一行状态询问，25 秒内回复即恢复。
  - 验收：
    1. `curl` 一条下架命令后，10 秒内 `GET /api/market` 不再返回该 Agent。
    2. 10 分钟内多次打开人才市场，对同一外部 Agent 只发 1 次 Ping；同一 IP 1 小时内第 4 次挂牌被拒。
    3. 停掉本地测试外部 Agent 后发请求，25 秒内推送 `request.failed`，原因 `timeout`；恢复后 `offline_retry` 推送恢复事件。
    4. 单测断言外部文本不出现在任何官方 uAgent 的请求里。

- [x] **N22** `[Main]` 复盘官与核心层 v2 接线
  - 合并自：T34、T35。
  - 范围：`services/agents/indiecorp/prompts.py`、`services/agents/indiecorp/api_requests.py`、`apps/web/src/core/game/**`、`apps/web/src/core/api/**`、`apps/web/src/core/listings/**`、`apps/web/src/core/export/markdown.ts`、`apps/web/src/i18n/content/**`、对应测试。
  - 依据：PRD 6.7、6.9「结局页内容」、7.5、10.3 第 6 章节、11.3、11.4。
  - 做法：
    - 新增 `roast` 请求；摘要只含点子、结局、逐日指标、每个决策日选中的选项和团队变动，不含任何立场原文和外部回复；结局页先显示，复盘到达后填入；导出时未到达标注「生成中，未收录」。
    - 核心层：外部员工雇佣流程带「你的点子和提问会发送给该 Agent 的开发者」确认文案；失联和恢复写入操作日志；每个关键决策日开始时为失联员工发 `offline_retry`；解雇与补招加解雇；挂牌页的握手事件客户端；`rules` 切到 `'v2'`。人才市场一直读 `GET /api/market`，不需要迁移。
  - 验收：
    1. 单测断言复盘摘要里没有立场原文和外部员工回复（PRD 19 v2 验收 10）。
    2. 本地模拟模式下结局后 20 秒内收到复盘，Markdown 含复盘章节。
    3. 单测：失联、恢复、补招加解雇的日志重放与原局一致（PRD 19 v2 验收 5）。
    4. 本地联调：雇佣本地测试外部 Agent，停掉它，下一次请求 25 秒内判为失联，日历不卡死。

- [x] **N23** `[UI]` 挂牌页与握手 5 步表
  - 合并自：T36。
  - 范围：`apps/web/src/screens/list-agent/**`、`apps/web/src/i18n/ui/**`。
  - 设计依据：UI 3.4 `verified`、3.6「页面清单」`/list-agent` 与锚定清单「握手验证重试」、3.8「外部 Agent 握手」「Verified 印章」「握手失败」。
  - 做法：表单 6 个字段；作者链接只显示域名并加 `rel="noopener nofollow"`；5 步纵向步骤表显示已用时与时限，进度条按真实耗时线性增长；第 5 步通过时盖 `Verified Live uAgent` 章；失败写在出错的那一步，**提交** 原位换成 **重试**；页面写明「挂牌即表示同意在 Agent 主人要求时下架」。
  - 禁碰：0.2 的 5 项。
  - 自查：按 0.3 执行，覆盖通过和 6 种失败原因的显示。
  - 验收：步骤表高度不随失败原因长短变化。

- [x] **N24** `[UI]` 外部人才卡、失联与解雇、决策卡失联位、阵容页外部员工、完整结局页
  - 合并自：T37、T38。落实 R15。diff 超过 1,500 行时按「人才与团队」和「决策卡与结局页」分两次交审。
  - 范围：`apps/web/src/screens/play/drawers/**`、`apps/web/src/screens/play/team/**`、`apps/web/src/screens/play/decision/**`、`apps/web/src/screens/lineup/**`、`apps/web/src/screens/ending/**`、`apps/web/src/i18n/ui/**`。
  - 设计依据：UI 2.2「状态符号贴在数字旁」、2.6「破坏性操作只给按钮加确认框」、3.4 `warn`、`verified` 与「等级章配色」、3.8「雇佣 / 离开」「结局揭晓」。
  - 做法：
    - 外部人才卡显示徽章、作者署名与域名、「离线」或「在线状态未知」；雇佣确认框写明「你的点子和提问会发送给该 Agent 的开发者」。
    - 开局阵容页可以选外部员工（PRD 4.3）。
    - 团队栏显示「失联」和等待秒数；解雇用 AlertDialog 显示遣散费和心情影响；最后 1 名失联外部员工时先选补招员工。
    - 决策卡的失联位显示「失联」和 **重试一次**、**跳过**（PRD 11.4），位置与高度不变。
    - 结局页显示 7 种等级章；复盘区先显示「Roast 正在写复盘 · Ns」，到达后填入，不阻塞其他按钮。
  - 禁碰：0.2 的 5 项。
  - 自查：按 0.3 执行；用 N19 的 6 份结局日志逐个渲染结局页。
  - 验收：
    1. 最后 1 名在线员工的解雇按钮不可用，并在 Tooltip 写原因。
    2. 决策卡失联位的 **重试一次** 和 **跳过** 都能完成拍板，不推动其他选项（PRD 19 v2 验收 3）。
    3. 复盘到达前后结局页按钮坐标不变。

**v2 版本清单**：按 0.8 执行。PRD 19 v2 验收 1 在 G2 放行前用本地测试外部 Agent 完成，放行后用公网部署的官方 starter 复测；验收 8 的 F2 在 v3 验收。CHANGELOG 并入 N24 的 diff。

## 3. v3 可视化工作室与戏剧系统

时间窗口：`2026-12-17 18:00` 到 `2026-12-18 18:00`。顺序：Main N25~N26，UI N27~N29。

- [x] **N25** `[Main]` 引擎 v3：化学反应、突发危机、人事摊牌与完整规则验收门
  - 合并自：T40。
  - 范围：`packages/engine/src/**`、`packages/engine/test/**`、`packages/engine/scripts/**`、`tools/reference-sim/export.py`。
  - 依据：PRD 6.2 协同加成、6.3 第 10~12 步、6.6、6.8、7.3、6.10。
  - 做法：`rules: 'v3'` 打开协同加成 1.03、协同心情 +0.5、冲突心情 -1.5 和 -11、4 种突发危机的排定与选项、人事摊牌 3 个选项；摊牌和协商裁员的选择作为操作日志条目。
  - 验收：
    1. `pnpm --filter @indiecorp/engine parity -- --rules v3 --seeds 300` 通过。
    2. `pnpm --filter @indiecorp/engine sim -- --rules v3` 通过 PRD 6.10 完整规则的 3 条验收门，理性策略 F3 不超过 2%。
    3. 用种子加操作日志复现 F2，日志存 `packages/engine/test/fixtures/endings/`。
    4. 单测：失败检查先于人事摊牌；D30 不触发摊牌；大客户来电每局最多 1 次。

- [x] **N26** `[Main]` 离职信、危机资产与工作室状态选择器
  - 合并自：T41。
  - 范围：`services/agents/indiecorp/prompts.py`、`services/agents/indiecorp/api_requests.py`、`apps/web/src/core/game/studio.ts`、`apps/web/src/core/game/agentFlows.ts`、`apps/web/src/i18n/content/**`、对应测试。
  - 依据：PRD 6.6、6.8、10.1 危机资产、12.2。
  - 做法：网页 `rules` 切到 `'v3'`；新增 `resignation` 请求，摊牌弹出时请求离职信，失败按 PRD 8.6 显示「发言未送达」加重试；危机日资产类型按 PRD 10.1；`studio.ts` 为每个工位输出 `state`（必做 5 种：`working`、`thinking`、`arguing`、`alarm`、`leaving`；加分 4 种：`low`、`celebrating`、`joining`、`offline`）、争论对象、是否冲突组合、警报原因与跑道天数。
  - 验收：单测覆盖每种状态的触发条件，与 PRD 12.2 表格逐行对应。

- [x] **N27** `[UI]` 2D 工作室：桌面座位表与窄屏头像行
  - 合并自：T42、T43。落实 R16。
  - 范围：`apps/web/src/screens/play/studio/**`、`apps/web/src/i18n/ui/**`。
  - 设计依据：UI 1.9、1.11「移动端」、3.6 窄屏骨架、3.7、3.9「桌面布局」「5 种必做状态」及表格「< 640px 头像行」列。
  - 做法：桌面 2 行 × 4 列固定工位，入职离职不重排；工位是按钮，点开员工详情；头像用姓名首字母令牌，不硬画人像；状态只读 N26 的选择器；冲突组合连线用 SVG，抖动只做一次；警报呼吸同屏最多 1 个。视口小于 640px 时收成 40px 头像行加 16px 角标，5 种状态仍可辨认，警报横带在头像行上方。
  - 禁碰：0.2 的 5 项。
  - 自查：按 0.3 执行；录屏检查状态切换不改变工位尺寸、不遮挡按钮。
  - 验收：
    1. 5 种必做状态在真实对局中都能触发并肉眼区分（PRD 19 v3 验收 2）。
    2. 390 宽下工作室区高度固定为 64px，不推动下方内容。

- [x] **N28** `[UI]` 人事摊牌对话框、危机决策与低心情警告
  - 合并自：T44。
  - 范围：`apps/web/src/screens/play/decision/**`、`apps/web/src/screens/play/team/**`、`apps/web/src/i18n/ui/**`。
  - 设计依据：UI 2.6「破坏性操作」、3.8「现金告急」、3.9「警报」。
  - 做法：摊牌对话框显示离职信与 **提价留人**、**调解**、**放手**，调解用过后不可用；危机决策复用决策卡并在顶部显示危机原因；心情低于 35 在员工行显示警告文字和图标。
  - 禁碰：0.2 的 5 项。
  - 自查：按 0.3 执行。
  - 验收：同一天多人摊牌时按心情从低到高逐个弹出。

- [x] **N29** `[UI]` 工作室加分状态（可选，PRD 20 第 2 级降级时跳过）
  - 合并自：T45。
  - 范围：`apps/web/src/screens/play/studio/**`。
  - 设计依据：UI 3.9「加分 4 种」。
  - 做法：低落、庆祝、入职、失联。跳过时这些信息仍在员工卡片上用文字显示（PRD 12.2）。
  - 禁碰：0.2 的 5 项。
  - 自查：按 0.3 执行。
  - 验收：做了的每种状态都能在真实对局中触发；跳过时在本条标注「已按 PRD 20 降级」并报总控。

**v3 版本清单**：按 0.8 执行。CHANGELOG 并入 v3 最后一条完成的代码任务（N29 做了就是 N29，否则 N28）的 diff。

## 4. v4 异步榜单与战报卡

时间窗口：`2026-12-18 18:00` 到 `2026-12-19 14:00`。顺序：Main N30~N31，UI N32~N33。

- [x] **N30** `[Main]` Pages Functions 榜单：令牌验签、服务端重放、去重与限流
  - 合并自：T48。落实 R18 迁移目录、R22。
  - 范围：`apps/web/functions/api/leaderboard/**`、`apps/web/functions/_lib/**`、`apps/web/wrangler.toml`、`apps/web/migrations/*.sql`、`apps/web/public/_routes.json`、`apps/web/src/core/leaderboard/**`。
  - 依据：PRD 14.1、14.4；TS 4「异步榜单与分享页」。
  - 做法：用共享密钥验证编排服务签发的会话 HMAC 令牌；`import` `@indiecorp/engine` 按种子和操作日志重放，结果与提交的终局指标不一致时返回「成绩校验失败」；重放执行引擎的两条不变量（私聊每阶段不超过 3 次、失联只出现在外部员工身上）；按 `hash(种子 + 操作日志)` 去重；每 IP 每小时 10 次提交；排序与前 100 名按 PRD 14.1。`wrangler` 由 Main 查 npm 后 `-E` 精确锁定，本地用 `wrangler pages dev`（`8788`）加本地 D1。
  - 已知限制：服务端重放只能验证数值自洽，验证不了客户端断言的「私聊已答复」和「外部员工失联」是否真实发生。更彻底的校验超出 v4 范围。
  - 验收：
    1. 本地：正常提交成功；篡改操作日志或终局数字被拒；没有令牌被拒；同一局重复提交只记 1 次；第 11 次提交被限流；违反不变量的日志被拒。
    2. 排序单测覆盖存活天数、MRR、现金、提交时间四级比较。
  - 人工放行：G3 之前只在本地验证。

- [x] **N31** `[Main]` 雇佣次数并入 `/api/market`、分享页元信息与核心层榜单读取
  - 合并自：T47、T49。落实裁决 (2)。
  - 范围：`services/agents/indiecorp/stats.py`、`services/agents/indiecorp/api_market.py`、`services/agents/tests/test_stats.py`、`apps/web/functions/r/[id].ts`、`apps/web/src/core/leaderboard/**`。
  - 依据：PRD 14.2、14.3。
  - 做法：统计每个 uAgent 作为在职员工（`stance`、`asset`、`chat`、`resignation` 请求）在多少个对局会话里至少成功回复过 1 条，面试不计；`GET /api/market` 增加 `hireCount`，明星 Agent 榜读同一接口。`/r/:id` 返回带 `og:title`、`og:description`（本地化文字）、`og:image`（指向 `public/og/` 中对应结局的静态图）和 `twitter:card=summary_large_image` 的 HTML。核心层提供榜单、雇佣榜和分享链接的读取接口。
  - 验收：
    1. 单测构造 3 个会话，断言面试回复不计、同一会话多次回复只计 1 次。
    2. `curl -s http://127.0.0.1:8788/r/<id> | grep og:image` 能找到对应结局的图片路径。

- [x] **N32** `[UI]` 榜单页、分享页、人才卡雇佣次数与结局页上榜和下载按钮
  - 合并自：T50、T52。
  - 范围：`apps/web/src/screens/leaderboard/**`、`apps/web/src/screens/share/**`、`apps/web/src/screens/play/drawers/**`、`apps/web/src/screens/ending/**`、`apps/web/src/i18n/ui/**`。
  - 设计依据：UI 2.2「排行榜行结构」、2.3「列表行内嵌比例条」、3.6「页面清单」`/leaderboard` 与 `/r/:id`、「结局页按钮组」。
  - 做法：两个 Tabs：全球盈利榜和明星 Agent 雇佣榜；数字列右对齐；外部 Agent 的徽章贴在名字旁；提交框先预览全部公开内容；人才卡显示累计雇佣次数；结局页加 **下载战报卡** 和 **提交到排行榜**，本地种子局的提交按钮不可用并写明原因。
  - 禁碰：0.2 的 5 项。
  - 自查：按 0.3 执行。
  - 验收：100 行数据下数字列对齐；新增按钮不推动已有按钮。

- [x] **N33** `[UI]` Canvas 战报卡 PNG 与 7 张静态分享图
  - 合并自：T51。
  - 范围：`apps/web/src/screens/ending/card/**`、`apps/web/src/ui/chart/**`、`apps/web/public/og/*.png`。
  - 设计依据：UI 1.10「落地步骤」、3.10「战报卡版式」、3.11 兜底方案。
  - 做法：原生 Canvas 2D 画 1200×630，曲线复用 `toPath`；画前等待字体加载；iOS 可分享时走 `navigator.share`；7 张结局静态图用同一渲染函数生成，只画等级字母和英文结局名，开发期导出后提交进 `public/og/`。
  - 禁碰：0.2 的 5 项。
  - 自查：按 0.3 执行，4 种语言各导出一张战报卡检查文字。
  - 验收：导出文件为 1200×630 PNG；`ls apps/web/public/og/` 有 7 张图。

**v4 版本清单**：按 0.8 执行。CHANGELOG 并入 N33 的 diff。

## 5. v5 扫雷、打磨与提交

时间窗口：`2026-12-19 14:00` 到 `2026-12-20 15:00`。阶段 4 的 Sweep 扫雷与修复闭环由总控按 `sweep` Skill 调度，修复项临时插入本节，不预先编号。

- [x] **N34** `[Main]` 延迟与性能实测，必要时实现预取
  - 合并自：T55。
  - 范围：`services/agents/**`、`apps/web/src/core/**`、`services/agents/indiecorp/config.py`、`PRD.md` 第 21 章。
  - 依据：PRD 8.2「预取」、16「首屏」「立场延迟」、21。
  - 做法：在公网环境连续 30 次决策日请求，统计第 1 条立场 P50 和 P90；不达标时实现 PRD 8.2 允许的预取（选定阵容后预取 D1，决策卡关闭后预取下一个固定决策日，名单变化则作废）；Lighthouse 桌面模式测 LCP。
  - 验收：立场延迟和 LCP 达到第 16、21 章的值，或在交审说明里写明差距和原因交 Sin 决定（本地基准脚本、两轮 75 请求基线、PRD 8.2 下一固定决策日预取与桌面无缓存 LCP 128ms/476ms 及 content 日韩术语同步均已过 Reviewer v5；公网 ASI:One 30 轮延迟回填留待 G2 上线后按 `G2.md` §10 执行）。

- [x] **N35** `[UI]` 四语润色、移动端打磨与键盘可用
  - 合并自：T56。
  - 范围：`apps/web/src/screens/**`、`apps/web/src/ui/**`、`apps/web/src/i18n/ui/**`。
  - 设计依据：UI 1.8「排版细则」、3.6「长文本」；TS 6 第 14 条。
  - 做法：日文、韩文界面文案润色；390 宽逐页检查；决策卡只用键盘可完成；Lighthouse 无障碍项无严重问题。
  - 禁碰：0.2 的 5 项。
  - 自查：按 0.3 执行，覆盖全部页面。
  - 验收：Sin 每种语言抽查 3 个页面签字通过（PRD 19 v5 验收 3；代码、200/200 无障碍与纯键盘流已过 Reviewer v5，留待 Sin 签字）。

- [x] **Sweep R1 修复（Main）** `[Main]` 修复 BUG-01（外部私聊入库丢 external）、BUG-05（四语去 Rex v3 泄漏与防复发守卫）与 BUG-12（本地预览 CSP 说明）
  - 依据：`.workflow/sweep/round-1/report.md`，已通过 Reviewer v5 第 1/5 轮审查。

- [x] **Sweep R1 修复（UI）** `[UI]` 清零 7 条 P1（BUG-02/03/04/06/07/08/09）+ 4 条 P2（BUG-10/11/13/14）+ Receipt 旧存档兜底
  - 依据：`.workflow/sweep/round-1/report.md`，已通过 Reviewer v5 第 1/5 轮审查（含 18 张实机截图肉眼复验）。

- [x] **Sweep R1 补修（UI）** `[UI]` 续玩非决策日挂载自动加载人才市场 + 外部短地址回退与账本防横向溢出
  - 依据：`SELFCHECK §5.1`，已通过 Reviewer v5 第 1/5 轮审查。

- [x] **Advisor (d) 终审安全加固（Main）** `[Main]` 修复 A1（`outbound.py` 流式仅取状态码与 10s 总时限、`http.py`/`main.py` 纯 ASGI 64KB 入站限流）、新增 `.dockerignore`、同步 `README`/`G2.md` 生产端口与上线防踩坑注记、补齐首页静态 OG 并确保 `/r/:id` 去重
  - 依据：阶段 5 全新只读 Advisor (d) 终审报告，已通过 Reviewer v5 第 1/5 轮审查（166 TS + 179 pytest 全绿）。

**v5 版本清单**（总控执行，含人工放行）：

1. 编排服务在 G2 放行时已上线；网页在 G3 放行后尽早部署，不等到 v5。配置外部监控每 5 分钟请求一次 `/api/health`，挂掉自动重启（PRD 17.5）。
2. `2/2/1 Feedback Gate`：测试 2 个他人项目并给出具体反馈，收集 2 条反馈，按反馈发布 1 次版本更新；需要改代码时临时插入任务，`CHANGELOG.md` 写明对应的反馈（PRD 17.5）。
3. 演示视频按 Merry Shipmas 的提交要求录制，时长和格式由总控在 v5 开始前确认。
4. 准备 Agentverse 资料链接、`https://asi1.ai/ai/<handle>` 直达链接与 1 行示例 Prompt、公网网址；PRD 第 17 章 17.1~17.6 逐条打勾并附链接。
5. G4：经 Sin 放行后在 `2026-12-20 15:00` 前提交，打 `v5` tag。
