# Indie Corp

30 天把一个点子做成盈利的公司。玩家雇佣运行在 Fetch.ai 上的 AI 员工（uAgents），看他们在关键决策日争论，由自己拍板，目标是在盈利的同时把 MRR 推过 $10K。Merry Shipmas 2026 Fetch.ai 赛道参赛作品。

需求见 [PRD.md](PRD.md)，技术栈见 [TechStack.md](TechStack.md)，任务清单见 [TASKS.md](TASKS.md)。

## 仓库结构

| 目录 | 内容 |
| --- | --- |
| `apps/web` | 网页（React 19 + Vite 8）。游戏逻辑与接口在 `src/core`，界面在 `src/screens`、`src/ui`。 |
| `packages/engine` | 确定性引擎：同一种子加同一操作日志，在浏览器、批量模拟和服务端重放结果一致。 |
| `services/agents` | 编排服务（FastAPI）和 10 个官方 uAgent（同一进程里的 `Bureau`）。见 [services/agents/README.md](services/agents/README.md)。 |
| `contracts` | 网页与编排服务共用的接口约定和样例。 |
| `scripts` | `e2e-local.ts`（本机端到端）、`check-secrets.sh`（构建产物密钥扫描）。 |
| `tools/reference-sim` | Python 参考模拟器。 |

## 安装

需要 Node 22.22 以上、pnpm、`uv` 和 Python 3.12。本仓库一律用 `pnpm`，不用 `npm`。

```bash
pnpm install
cd services/agents && uv sync && cd ../..
```

第一次运行编排服务前要有种子：`cd services/agents && uv run python scripts/lock_seeds.py`。种子已锁定的机器跳过这一步。

## 本地自测

一条命令起编排服务（本地模拟推理，不连任何外部服务）和网页，打开 <http://localhost:5173>：

```bash
(cd services/agents && INDICORP_LOCAL_SIM_INFERENCE=1 exec .venv/bin/python -m indiecorp.main) & pnpm --filter web dev; kill %1
```

按 Ctrl+C 停掉 Vite 后，`kill %1` 一并停掉编排服务（`exec` 让信号直接送到服务进程，它会在 10 秒内干净退出）。占用的端口：`5173`（Vite）、`8000`（FastAPI）、`8011`（`Bureau`）。本机 `8001` 被另一个项目占用，所以本机 `Bureau` 默认用 `8011`。

- 本地模拟推理的文本以「本地模拟推理」开头，来源标为 `local-sim`，不冒充 `asi1-mini`。
- 故障注入：`INDICORP_LOCAL_SIM_DELAY_MS`、`INDICORP_LOCAL_SIM_FAIL`、`INDICORP_LOCAL_SIM_BAD_JSON`、`INDICORP_OFFICIAL_AGENTS=off`，说明见 [services/agents/.env.example](services/agents/.env.example)。这些变量只在 `INDICORP_ENV=development` 生效。
- 不启动编排服务直接开 `pnpm --filter web dev`：网页用本地种子开局，所有 AI 位置显示「发言未送达」，结局页标明不可上榜。

不开浏览器的端到端：先按上面的命令起编排服务，再运行

```bash
node --experimental-eventsource scripts/e2e-local.ts
```

它用网页的 `core` 层打完一局，所有请求走真实 HTTP、SSE 和本机 uAgent 往返，检查 10 份资产、0 次「发言未送达」和导出里的地址。

### 本地预览生产构建

`apps/web/public/_headers` 是生产 CSP，`connect-src` 只放行 Railway/Fly 上的公网编排服务。`wrangler pages dev` 会照样下发它，页面连不上本机 `127.0.0.1:8000`。日常全栈开发用上面的 `pnpm --filter web dev`：Vite 把 `/api` 代理到 `8000`，把 `/api/leaderboard` 代理到 `8788`。

一定要用 `wrangler pages dev` 预览生产构建时，只改构建产物的临时副本，不改仓库里的 `public/_headers`：

```bash
VITE_API_BASE=http://127.0.0.1:8000 pnpm --filter web build
cp -R apps/web/dist "$TMPDIR/indiecorp-preview" && rm -- "$TMPDIR/indiecorp-preview/_headers"
cd apps/web && pnpm exec wrangler pages dev "$TMPDIR/indiecorp-preview" --port 8788 --binding INDICORP_SESSION_SECRET=<与编排服务相同的密钥>
```

编排服务启动时加上 `INDICORP_WEB_ORIGINS=http://127.0.0.1:8788`，否则跨域请求会被拒。榜单要先按 `apps/web/wrangler.toml` 的注释建好本地 D1 表。

## 检查

```bash
pnpm -r typecheck
pnpm test
cd services/agents && uv run pytest -q && cd ../..
pnpm --filter web build && bash scripts/check-secrets.sh
```

`check-secrets.sh` 读取 `services/agents/.env` 里每个密钥和种子的实际值，在 `apps/web/dist` 和 `apps/web/functions` 里逐个搜索，找到任何一个就失败。它只打印变量名，不打印值。

## 真实链路

真实链路的架构见 [TechStack.md](TechStack.md) 3.2：FastAPI 独占公网端口，11 个身份走 Agentverse Mailbox，推理走 ASI:One，失败时走 Cloudflare Workers AI。

1. G1 之后，把密钥填进 `services/agents/.env`（变量见 `.env.example`），先跑 `cd services/agents && uv run python scripts/spike_real.py`（TASKS 0.7）。
2. 生产部署用 `services/agents/Dockerfile` 和 `services/agents/railway.toml`，步骤见 [services/agents/G2.md](services/agents/G2.md)。
   - 容器启动命令是 `python -m indiecorp.main`，同一个进程起 FastAPI 和 `Bureau`。
   - 公网只暴露平台注入的 `$PORT`。`Bureau` 在容器内监听 `8001`，平台不配路由。
   - 健康检查指向 `/api/health`，等待时间 120 秒：11 个身份的构造约要 20~25 秒。
   - 平台变量：
     - G1 密钥：`INDICORP_SESSION_SECRET`、`INDICORP_ADMIN_TOKEN`（都要 32 个字符以上）、`ASI1_API_KEY`、`CF_ACCOUNT_ID`、`CF_API_TOKEN`、`MS_PROJECT_ID`、`MS_INGEST_KEY`。
     - 11 行 `AGENT_SEED_*`。
     - `INDICORP_WEB_ORIGINS`（网页的公网地址）。
     - 在 `/data` 挂持久卷放 SQLite。
   - 生产环境设置任何一个开发变量都会拒绝启动。
3. 网页部署到 Cloudflare Pages（G3）：构建命令 `pnpm --filter web build`，产物目录 `apps/web/dist`，Node 版本不低于 22.22。
   - 环境变量 `VITE_API_BASE` 设为编排服务的公网地址。
   - 部署前在 `apps/web/public/_headers` 的 CSP `connect-src` 里把编排服务域名收紧成那一个域名。

## 人工放行清单

以下步骤要 Sin 明确放行后才执行（TASKS 0.6）。

| 编号 | 内容 | 当前状态 |
| --- | --- | --- |
| G1 | 在服务端环境变量填入真实密钥：ASI:One、Cloudflare 账号 ID 与 API Token、`MS_PROJECT_ID`、`MS_INGEST_KEY`、会话 HMAC 密钥 `INDICORP_SESSION_SECRET`、管理令牌 `INDICORP_ADMIN_TOKEN`（下架接口）、Agentverse Token（`AGENTVERSE_API_KEY`）。Sin 从 `app.merryshipmas.com/ms/build` 取回 `/u.js` 加载片段。 | `/u.js` 片段未取回：`apps/web/index.html` 里留了占位注释。取回后原样贴在占位处，并把脚本域名核对进 `apps/web/public/_headers` 的 `script-src` 和 `connect-src`。 |
| G2 | 按 [G2.md](services/agents/G2.md) 公网部署 `services/agents`，注册 11 个 Mailbox 身份，认领 Blaze 的 handle；11 个种子同时存进部署平台和密码管理器；线上运行期间本机不得用同一组种子开 Mailbox。 | 待放行 |
| G3 | 创建 Cloudflare Pages 项目和 D1 数据库，公网部署 `apps/web`，构建环境 Node 版本不低于 22.22。 | 待放行 |
| G4 | 向 Merry Shipmas 提交参赛条目。 | 待放行 |

待 Sin 确认：PRD 17.7 的 Builder MCP 是否计入 Move 评分（打 `v1` tag 之前要有结论）；G2 之后每个版本重新部署 `services/agents` 是否算已授权。
