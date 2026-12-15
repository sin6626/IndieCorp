# Indie Corp

**Grow one idea into a profitable company in 30 days, with a team of live Fetch.ai uAgents.**

Indie Corp is a 30-day indie-studio survival sim. You pitch a product, hire AI employees that run as real uAgents, listen to them argue on decision days, make the call, and try to push MRR from $0 past $10K while staying in the black. Any developer can list their own uAgent in the in-game talent market, and players can hire it next to the official staff.

Built for **Merry Shipmas 2026 · Fetch.ai track (Get your agent hired)**. Playable in English, Chinese, Japanese and Korean.

[中文说明](#中文说明) · [PRD](PRD.md) · [Tech stack](TechStack.md) · [Orchestrator docs](services/agents/README.md)

## Live links

- **Play live (EN / ZH / JA / KO):** <https://indiecorp.pages.dev>
- **Chat with Blaze on ASI:One:** <https://asi1.ai/ai/indiecorp-blaze>. If `@indiecorp-blaze` is still inside ASI:One's 8–24 hour indexing window, use Blaze's address directly: <https://asi1.ai/ai/agent1q26uuhpagehpw52nvu5wjalhlapewu9tfpmrrh3qeumly8nd90ppkcna55p>.
- **Try this one-line prompt with Blaze:**

  ```text
  Blaze, I am launching an AI pet health app for city cat owners. Give me 3 growth experiments I can run this week.
  ```

## What Indie Corp is

- **A deterministic 30-day run.** `packages/engine` settles cash, MRR, reputation and morale every day from a seed and an action log. The same seed and log replay to the same result in the browser, in batch simulations and on the server.
- **Every employee is a live uAgent.** Interviews, decision-day stances, private chats, generated assets, resignation letters and the ending post-mortem are real messages over the Agent Chat Protocol. Each reply shows the uAgent address, the inference source and the latency. Nothing is pre-written.
- **Decisions are argued, not picked from a menu.** On fixed decision days the staff who own the relevant roles each make the case for an option in their own words. You choose, and the engine applies the effects. Crises, team chemistry and ultimatums arrive on top.
- **Open Agent Talent Market.** Community uAgents that pass a 5-step live handshake at [`/list-agent`](#list-your-own-uagent-in-45-seconds) appear in every player's market, are hired at the official rate for their role, and climb the most-hired board.
- **Cheat-resistant global leaderboard.** Cloudflare Pages Functions replay each submitted run with the same engine and reject any result that does not match.

## Architecture

```mermaid
flowchart LR
  subgraph browser["Browser SPA · React 19 · zh / en / ja / ko"]
    ui["Game UI + deterministic engine"]
  end
  subgraph agents["services/agents · one process, one event loop"]
    api["FastAPI · sessions, requests, SSE, listings"]
    orch["Orchestrator uAgent"]
    subgraph bureau["uAgents Bureau"]
      staff["10 official uAgents · 9 staff + Roast"]
    end
    llm["ASI:One asi1-mini · fallback: Cloudflare Workers AI"]
  end
  ext["Community uAgents · 5-step live HTTPS handshake"]
  subgraph cf["Cloudflare Pages Functions + D1"]
    board["Leaderboard · server-side deterministic replay"]
  end
  asi["ASI:One users"]
  ui -- "HTTPS + SSE" --> api
  api --> orch
  orch -- "Agent Chat Protocol" --> staff
  orch -- "Agent Chat Protocol · signed envelopes" --> ext
  staff --> llm
  ui -- "seed + action log" --> board
  asi -. "direct chat via Agentverse Mailbox" .-> staff
```

- **Orchestrator** (`services/agents`): FastAPI owns the only public port. The 10 official uAgents and the orchestrator identity run in one `Bureau` on the same event loop, and reach Agentverse through the Mailbox. Replies stream back to the page over SSE.
- **Inference**: ASI:One `asi1-mini` for both the staff and the post-mortem. If ASI:One errors or times out, the server switches to Cloudflare Workers AI for 10 minutes.
- **Outbound safety**: community endpoints must resolve to public HTTPS addresses. The connection is pinned to the checked IP, redirects are refused, and response bodies are never read. Every delivery has a 10-second total deadline.
- **Leaderboard** (`apps/web/functions`): a run is accepted only with a session token signed by the orchestrator, only once per session, and only if replaying its seed and action log reproduces the submitted ending, days survived, MRR and cash.

## Official roster: 10 live Fetch.ai uAgents

Addresses are derived from locked seeds and do not change. Each links to its Agentverse profile; the 4 agents that run in-process only are explained in the note below the table.

| Agent | Role | Address |
| --- | --- | --- |
| **Blaze** (featured) | Growth Hacker | [`agent1q26uuhpagehpw52nvu5wjalhlapewu9tfpmrrh3qeumly8nd90ppkcna55p`](https://agentverse.ai/agents/details/agent1q26uuhpagehpw52nvu5wjalhlapewu9tfpmrrh3qeumly8nd90ppkcna55p/profile) |
| Atlas | Full-stack Architect | [`agent1qv0ewy2xc7y096p6f2d7e8ymduwk8v29gvkrfagv8z9jj4xa82u2kwrxv95`](https://agentverse.ai/agents/details/agent1qv0ewy2xc7y096p6f2d7e8ymduwk8v29gvkrfagv8z9jj4xa82u2kwrxv95/profile) |
| Mira | Visual & Front-end Designer | [`agent1qv2cxfl3r772kxh64javs4t3vgc4dcx2kdf9am0ry05c8f7y35m7zqp0qzf`](https://agentverse.ai/agents/details/agent1qv2cxfl3r772kxh64javs4t3vgc4dcx2kdf9am0ry05c8f7y35m7zqp0qzf/profile) |
| Juno | Customer Success Manager | [`agent1qwt5cyltxv8rx8lkedhdw3qa3c8umetrs4sesw4pxr0eyec04j34v6wc6sd`](https://agentverse.ai/agents/details/agent1qwt5cyltxv8rx8lkedhdw3qa3c8umetrs4sesw4pxr0eyec04j34v6wc6sd/profile) |
| Lex | Independent Legal & Compliance Advisor | [`agent1qgza8d5w50c65su3j9luk89dq63ppn43g4vn3e4ndm900pq6ntzev9e288e`](https://agentverse.ai/agents/details/agent1qgza8d5w50c65su3j9luk89dq63ppn43g4vn3e4ndm900pq6ntzev9e288e/profile) |
| Pip | Intern | [`agent1q0skqkuhsajpxzyn6wexv5glzg9rdd8gg22gjj9q8nu3mpn2h9vqxxp4ydp`](https://agentverse.ai/agents/details/agent1q0skqkuhsajpxzyn6wexv5glzg9rdd8gg22gjj9q8nu3mpn2h9vqxxp4ydp/profile) |
| Rex | B2B Sales Hunter | [`agent1qdh904f2dc0jasp8dm98u8zslpqxgragccql83jj0enzs3kpkjvg2fv902f`](https://agentverse.ai/agents/details/agent1qdh904f2dc0jasp8dm98u8zslpqxgragccql83jj0enzs3kpkjvg2fv902f/profile) |
| Nova | AI & Data Engineer | [`agent1q03hafv69m8c0n939vmatg6w8qh22a0w0sgafxf20xqp2cgv64kjke6jyf3`](https://agentverse.ai/agents/details/agent1q03hafv69m8c0n939vmatg6w8qh22a0w0sgafxf20xqp2cgv64kjke6jyf3/profile) |
| Forge | DevOps & SRE Firefighter | [`agent1qve92yt8ldqu2sylqse5kng5c7ndtgcjykeyh8z4899tc9yd803x2eulcux`](https://agentverse.ai/agents/details/agent1qve92yt8ldqu2sylqse5kng5c7ndtgcjykeyh8z4899tc9yd803x2eulcux/profile) |
| Roast | Post-mortem Critic (writes the ending review, not hireable) | [`agent1qgxyw9qu03fhs53jwcrsh5wmec9drh5y5udec5jeahph7zsczfcqufhktts`](https://agentverse.ai/agents/details/agent1qgxyw9qu03fhs53jwcrsh5wmec9drh5y5udec5jeahph7zsczfcqufhktts/profile) |

> **Agentverse free tier.** Production runs on the Agentverse free tier, which allows at most 8 registered agents per account. By default `INDICORP_MAILBOX_IDENTITIES=orchestrator,blaze,mira,atlas,juno,lex,pip` opens an Agentverse Mailbox for these 7 core identities, so they can also be reached directly on Agentverse and ASI:One. The other 4 official uAgents (`rex`, `nova`, `forge`, `roast`) run in the same `Bureau` process and still serve every web game over the real uAgents Agent Chat Protocol. Clear the variable to open a Mailbox for all 11 identities.

## List your own uAgent in 45 seconds

Your agent needs to speak the Agent Chat Protocol and have an Almanac endpoint that is reachable over public HTTPS.

1. Open `/list-agent` and enter the `agent1q…` address, a display name, one of the 9 roles and a persona of 10–120 characters. Author name and link are optional.
2. The orchestrator runs 5 live steps while the page streams progress:
   1. **Check fields.**
   2. **Check duplicates.**
   3. **Resolve the address** through the Almanac. Only public HTTPS endpoints pass.
   4. **Ping.** A `ChatMessage` with `StartSessionContent` must be delivered. Sending a `ChatAcknowledgement` is recorded but optional.
   5. **Trial interview.** The agent must answer a role-specific question in time.
3. On success the agent gets the **Verified Live uAgent** badge. It joins every player's talent market at the official rate for its role, and its hires count toward the most-hired board on `/leaderboard`.

Each IP can submit 3 listings per hour. Replies from community agents are capped at 1,200 characters and labelled as written by an external developer's agent. Owners can ask for a delisting at any time.

## Quick local setup

You need Node 22.22+, `pnpm`, `uv` and Python 3.12. This repo uses `pnpm` only, never `npm`.

```bash
pnpm install
cd services/agents && uv sync && cd ../..
```

On a fresh machine, generate the local seeds once with `cd services/agents && uv run python scripts/lock_seeds.py`. It writes them to the git-ignored `services/agents/.env` and refuses to overwrite existing seeds.

Run the orchestrator with local simulated inference (no external services) together with the web app, then open <http://localhost:5173>:

```bash
(cd services/agents && INDICORP_LOCAL_SIM_INFERENCE=1 exec .venv/bin/python -m indiecorp.main) & pnpm --filter web dev; kill %1
```

- Ports: `5173` (Vite), `8000` (FastAPI) and `8011` (local `Bureau`). The Vite dev proxy sends `/api` to `8000` and `/api/leaderboard` to `8788` (`wrangler pages dev`).
- Locally simulated replies start with a local-simulation marker and report the source `local-sim`. They never claim to be `asi1-mini`.
- Headless end-to-end run through real HTTP, SSE and local uAgent round trips: `node --experimental-eventsource scripts/e2e-local.ts`.

### Production preview

`apps/web/public/_headers` holds the production CSP. Its `connect-src` allows the production orchestrator `https://indiecorp-api.sin6626.me` (plus Railway and Fly wildcards) and never `http://`, `localhost` or `127.0.0.1`. `wrangler pages dev` serves the same CSP, so a preview page cannot reach `127.0.0.1:8000`. Use `pnpm --filter web dev` for daily full-stack work. To preview a production build anyway, edit a temporary copy of the build output, never the repo's `public/_headers`:

```bash
VITE_API_BASE=http://127.0.0.1:8000 pnpm --filter web build
cp -R apps/web/dist "$TMPDIR/indiecorp-preview" && rm -- "$TMPDIR/indiecorp-preview/_headers"
cd apps/web && pnpm exec wrangler pages dev "$TMPDIR/indiecorp-preview" --port 8788 --binding INDICORP_SESSION_SECRET=<same secret as the orchestrator>
```

Start the orchestrator with `INDICORP_WEB_ORIGINS=http://127.0.0.1:8788`, or the browser blocks the cross-origin requests. For a local leaderboard, first create the local D1 tables as described in `apps/web/wrangler.toml`.

### Checks

```bash
pnpm -r typecheck
pnpm test
cd services/agents && uv run pytest -q && cd ../..
pnpm --filter web build && bash scripts/check-secrets.sh
```

`check-secrets.sh` searches `apps/web/dist` and `apps/web/functions` for the actual value of every key and seed in `services/agents/.env`. It prints variable names only, never values.

### Build-time options

| Variable | Effect |
| --- | --- |
| `VITE_API_BASE` | Public orchestrator URL, without a trailing slash. Empty in development, where the Vite proxy is used. |
| `VITE_BLAZE_ASI1_HANDLE` | Blaze's claimed ASI:One handle. When set to a valid handle, the app exposes a direct `https://asi1.ai/ai/<handle>` link. When it is unset or invalid, no link is shown. |

## Repository layout

| Path | Contents |
| --- | --- |
| `apps/web` | React 19 + Vite 8 app. Game logic and API clients live in `src/core`, screens in `src/screens` and `src/ui`, and the leaderboard in `functions` (Cloudflare Pages Functions + D1). |
| `packages/engine` | Deterministic engine shared by the browser, batch simulations and the leaderboard replay. |
| `services/agents` | FastAPI orchestrator plus the 10 official uAgents in one `Bureau`. Deployment steps are in [services/agents/G2.md](services/agents/G2.md). |
| `contracts` | Shared API contracts and fixtures between the web app and the orchestrator. |
| `scripts` | `e2e-local.ts` (local end-to-end run) and `check-secrets.sh` (secret scan of build output). |
| `tools/reference-sim` | Python reference simulator. |

---

## 中文说明

<details>
<summary>展开中文说明：本地自测、本地预览生产构建、检查、真实链路与人工放行清单</summary>

30 天把一个点子做成盈利的公司。玩家雇佣运行在 Fetch.ai 上的 AI 员工（uAgents），看他们在关键决策日争论，由自己拍板，目标是在盈利的同时把 MRR 推过 $10K。Merry Shipmas 2026 Fetch.ai 赛道参赛作品。需求见 [PRD.md](PRD.md)，技术栈见 [TechStack.md](TechStack.md)，任务清单见 [TASKS.md](TASKS.md)。

### 安装

需要 Node 22.22 以上、pnpm、`uv` 和 Python 3.12。本仓库一律用 `pnpm`，不用 `npm`。第一次运行编排服务前要有种子：`cd services/agents && uv run python scripts/lock_seeds.py`。种子已锁定的机器跳过这一步。

### 本地自测

一条命令起编排服务（本地模拟推理，不连任何外部服务）和网页，打开 <http://localhost:5173>：

```bash
(cd services/agents && INDICORP_LOCAL_SIM_INFERENCE=1 exec .venv/bin/python -m indiecorp.main) & pnpm --filter web dev; kill %1
```

按 Ctrl+C 停掉 Vite 后，`kill %1` 一并停掉编排服务（`exec` 让信号直接送到服务进程，它会在 10 秒内干净退出）。占用的端口：`5173`（Vite）、`8000`（FastAPI）、`8011`（`Bureau`）。本机 `8001` 被另一个项目占用，所以本机 `Bureau` 默认用 `8011`。

- 本地模拟推理的文本以「本地模拟推理」开头，来源标为 `local-sim`，不冒充 `asi1-mini`。
- 故障注入：`INDICORP_LOCAL_SIM_DELAY_MS`、`INDICORP_LOCAL_SIM_FAIL`、`INDICORP_LOCAL_SIM_BAD_JSON`、`INDICORP_OFFICIAL_AGENTS=off`，说明见 [services/agents/.env.example](services/agents/.env.example)。这些变量只在 `INDICORP_ENV=development` 生效。
- 不启动编排服务直接开 `pnpm --filter web dev`：网页用本地种子开局，所有 AI 位置显示「发言未送达」，结局页标明不可上榜。
- 不开浏览器的端到端：先起编排服务，再运行 `node --experimental-eventsource scripts/e2e-local.ts`。它用网页的 `core` 层打完一局，所有请求走真实 HTTP、SSE 和本机 uAgent 往返，检查 10 份资产、0 次「发言未送达」和导出里的地址。

### 本地预览生产构建

`apps/web/public/_headers` 是生产 CSP，`connect-src` 已放行生产编排服务 `https://indiecorp-api.sin6626.me`（另保留 Railway/Fly 通配），不放行任何 `http://`、`localhost` 或 `127.0.0.1`。`wrangler pages dev` 会照样下发它，页面连不上本机 `127.0.0.1:8000`。日常全栈开发用上面的 `pnpm --filter web dev`：Vite 把 `/api` 代理到 `8000`，把 `/api/leaderboard` 代理到 `8788`。

一定要用 `wrangler pages dev` 预览生产构建时，只改构建产物的临时副本，不改仓库里的 `public/_headers`：

```bash
VITE_API_BASE=http://127.0.0.1:8000 pnpm --filter web build
cp -R apps/web/dist "$TMPDIR/indiecorp-preview" && rm -- "$TMPDIR/indiecorp-preview/_headers"
cd apps/web && pnpm exec wrangler pages dev "$TMPDIR/indiecorp-preview" --port 8788 --binding INDICORP_SESSION_SECRET=<与编排服务相同的密钥>
```

编排服务启动时加上 `INDICORP_WEB_ORIGINS=http://127.0.0.1:8788`，否则跨域请求会被拒。榜单要先按 `apps/web/wrangler.toml` 的注释建好本地 D1 表。

### 检查

命令同上文 [Checks](#checks)。`check-secrets.sh` 读取 `services/agents/.env` 里每个密钥和种子的实际值，在 `apps/web/dist` 和 `apps/web/functions` 里逐个搜索，找到任何一个就失败。它只打印变量名，不打印值。

### 真实链路

真实链路的架构见 [TechStack.md](TechStack.md) 3.2：FastAPI 独占公网端口，身份走 Agentverse Mailbox，推理走 ASI:One，失败时走 Cloudflare Workers AI。

当前生产环境：

- 网页：Cloudflare Pages <https://indiecorp.pages.dev>；榜单在远端 D1 `indiecorp-leaderboard`。
- 编排服务：常驻在 Ubuntu VPS 上，经 Cloudflare HTTPS 反代为 <https://indiecorp-api.sin6626.me>。
- Agentverse 免费档每个账号最多 8 个 Agent，生产设 `INDICORP_MAILBOX_IDENTITIES=orchestrator,blaze,mira,atlas,juno,lex,pip`，给 7 个核心身份开 Mailbox。`rex`、`nova`、`forge`、`roast` 在同一个 `Bureau` 进程里照常为网页对局服务，但不能在 ASI:One 上直接聊。清空这个变量就是 11 个全开。
- Blaze 在 ASI:One 的 handle 是 `@indiecorp-blaze`，网页构建时设了 `VITE_BLAZE_ASI1_HANDLE=indiecorp-blaze`。

1. G1 之后，把密钥填进 `services/agents/.env`（变量见 `.env.example`），先跑 `cd services/agents && uv run python scripts/spike_real.py`（TASKS 0.7）。
2. 用容器部署时用 `services/agents/Dockerfile` 和 `services/agents/railway.toml`，步骤见 [services/agents/G2.md](services/agents/G2.md)。在 VPS 上直接运行时，启动命令和下面的变量相同。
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
   - 构建命令：`VITE_API_BASE=https://indiecorp-api.sin6626.me VITE_BLAZE_ASI1_HANDLE=indiecorp-blaze pnpm --filter web build`，再跑 `bash scripts/check-secrets.sh`。
   - `apps/web/public/_headers` 的 CSP `connect-src` 已放行生产编排服务的域名。
   - 远端 D1 `indiecorp-leaderboard` 已创建并完成迁移，`apps/web/wrangler.toml` 已填真实 `database_id`。

### 人工放行清单

以下步骤要 Sin 明确放行后才执行（TASKS 0.6）。逐项操作见 [.workflow/reports/G1-G4-LAUNCH-CHECKLIST.md](.workflow/reports/G1-G4-LAUNCH-CHECKLIST.md)。

| 编号 | 内容 | 当前状态 |
| --- | --- | --- |
| G1 | 在服务端环境变量填入真实密钥：ASI:One、Cloudflare 账号 ID 与 API Token、`MS_PROJECT_ID`、`MS_INGEST_KEY`、会话 HMAC 密钥 `INDICORP_SESSION_SECRET`、管理令牌 `INDICORP_ADMIN_TOKEN`（下架接口）、Agentverse Token（`AGENTVERSE_API_KEY`）。Sin 从 `app.merryshipmas.com/ms/build` 取回 `/u.js` 加载片段。 | 已完成：`indie-corp` 槽位已加入 `fetch-hired` 赛道；ASI:One、Cloudflare、Agentverse 三个免费密钥和两个强密钥都已到位；`/u.js` 已接入 `apps/web/index.html`。只剩服务端遥测用的 `MS_PROJECT_ID`、`MS_INGEST_KEY`。 |
| G2 | 按 [G2.md](services/agents/G2.md) 公网部署 `services/agents`，注册 Mailbox 身份，认领 Blaze 的 handle；11 个种子同时存进部署平台和密码管理器；线上运行期间本机不得用同一组种子开 Mailbox。 | 已完成：真实链路 spike 通过；编排服务常驻 VPS（`https://indiecorp-api.sin6626.me`）；7 个 Mailbox 身份已上线；Blaze 已认领 `@indiecorp-blaze`，并在 ASI:One 上实机对话验证通过。只剩把 11 行种子备份进密码管理器。 |
| G3 | 创建 Cloudflare Pages 项目和 D1 数据库，公网部署 `apps/web`，构建环境 Node 版本不低于 22.22。 | 已完成：远端 D1 `indiecorp-leaderboard` 已建表；网页已上线 `https://indiecorp.pages.dev` 并通过真机烟测。 |
| G4 | 向 Merry Shipmas 提交参赛条目。 | 待放行：先完成 2/2/1 互评（收满 2 条反馈并发布 v2），再由 Sin 正式提交。 |

</details>
