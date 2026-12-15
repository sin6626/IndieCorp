# Indie Corp · G1~G4 公网上线一键操作与避坑清单

> 生成时间：2026-12-14 · 代码基线：`d205d1a`（本地全量 v1~v5 封箱、345 条全绿测试、Sweep Round 2 0 P0/0 P1/0 P2、Advisor (d) 终审 A1 已清零）
> 截稿时间：**2026-12-20 15:59 CST**（建议 12-19 冻结提交，12-20 留作缓冲）
> 2026-12-14 v5.1 同步：`indie-corp` 槽位、Builder MCP、本机强密钥、远端 D1 已完成并在下方勾选；仓库公开前的 README 英文版与 `AGENTS.md` 清理已完成。
> 2026-12-15 上线收口：G1~G3 已上线，第 0 节的时间线已过时，以下面「当前状态」为准。

## 当前状态（2026-12-15）

已完成：

- [x] **G1**：`indie-corp` 槽位已加入 `fetch-hired`；ASI:One、Cloudflare、Agentverse 三个免费密钥和两个强密钥都已到位；`/u.js` 已接入首页（`data-project="indie-corp"`）。
- [x] **G2**：
  - 在 VPS 上跑通真实链路 spike：ASI:One 20/20，Cloudflare 兜底 20/20。
  - 编排服务常驻 VPS，经 Cloudflare HTTPS 反代为 `https://indiecorp-api.sin6626.me`。
  - 按 Agentverse 免费档 8 个槽位上限，用 `INDICORP_MAILBOX_IDENTITIES=orchestrator,blaze,mira,atlas,juno,lex,pip` 开了 7 个 Mailbox。
  - Blaze 已认领 `@indiecorp-blaze`，并在 ASI:One 上实机对话验证通过。
- [x] **G3**：远端 D1 `indiecorp-leaderboard` 已建表；Cloudflare Pages `https://indiecorp.pages.dev` 已上线，真机烟测通过。
- [x] **Merry Shipmas**：`v1` 已发布，Fetch.ai Sponsor Proof 草稿已保存。
- [x] **N34 公网立场延迟基准（2026-12-15）**：对 `https://indiecorp-api.sin6626.me` 连续跑 30 个决策日，共 75 个 stance 请求，0 失败，推理来源全部为 `asi1-mini`。
  - 第 1 条立场：P50 2,084 ms，P90 3,497 ms，最大 6,114 ms，达标（阈值 P50 ≤ 8 秒、P90 ≤ 15 秒）。
  - 全员到齐：P50 2,475 ms，P90 5,547 ms，最大 6,353 ms。
  - 已回填 `PRD.md` 第 21 章；实测比阈值好，`config.py` 不改。原始报告在本机 `.workflow/sweep/perf/N34-bench-public.md`（该目录不进 Git）。
- [x] **首页社交卡片**：`og:url`、`og:image`、`twitter:image` 已改为 `https://indiecorp.pages.dev` 的绝对地址；README 已加 Live links。

仅剩：

- [ ] 在 `https://app.merryshipmas.com/ms/build` 取回 `MS_PROJECT_ID` 和 `MS_INGEST_KEY`，填进 VPS 的服务端变量（服务端用户统计）。
- [ ] 2/2/1 互评：收满 2 条真实反馈，按反馈发布 `v2`。
- [ ] 把 11 行 `AGENT_SEED_*` 备份进密码管理器。
- [ ] G4：由 Sin 在 Merry Shipmas 正式提交。

---

## 0. 建议执行顺序（时间线最省心、避开 ASI:One 8~24 小时收录等待）

1. **今晚立刻做（约 15~20 分钟，最关键）**：完成 **G1**（开槽位拿密钥）+ **G2 第 1 步（Blaze 存根上线 + 认领 `@handle`）**，抢跑 ASI:One 8~24 小时索引收录；
2. **明天（12-15）**：跑真实 `spike_real.py` 回填 `PRD.md` 第 21 章 → 停 `blaze-stub` → 部署正式 `services/agents`（**N18**）→ 按下方防踩坑自检逐项冒烟 → 部署 Cloudflare Pages + D1（**G3**）→ 接 Builder MCP 并打真实版本 tag；
3. **12-16 ~ 12-18**：跑公网 30 轮立场基准 `bench_stances.py` → 顺手补上线后冲奖高杠杆小版本（如 ASI:One 直达链接、首页绝对 `og:image`）→ 按 `MARKETING-KIT.md` 去活动频道邀 Fetch.ai 队伍 45 秒挂牌顺手完成 `2/2/1 Feedback Gate` → 录 60 秒演示视频；
4. **12-19**：核对 PRD 17.1~17.6 逐条打勾，执行 **G4** 最终提交。

---

## 1. G1 · 真实密钥与第 2 参赛项目槽位

- [x] **独立项目槽位**：已通过 Merry Shipmas Builder MCP 建好项目槽位 `indie-corp`，并加入 `fetch-hired`（Get your agent hired）主赛道。
- [x] **`/u.js` 统计脚本已接入**：`apps/web/index.html` 里是 `<script defer src="https://app.merryshipmas.com/u.js" data-project="indie-corp"></script>`，`_headers` 的 `script-src` 和 `connect-src` 已放行 `*.merryshipmas.com`。
- [ ] **在 `https://app.merryshipmas.com/ms/build` 取回服务端统计密钥**：`MS_PROJECT_ID`、`MS_INGEST_KEY`。
- [x] **Builder MCP 已授权并连通**（用于记录 Move 迭代版本，事后无法补录；仓库还没有任何 git tag，下面的版本 tag 可以照常打）。
- [x] **`CF_ACCOUNT_ID` 已写进本机 `services/agents/.env`**。
- [x] **其余真实平台密钥已到位**（三个都是免费档）：
  - `ASI1_API_KEY`（已批准 `$10~$20` 额度）
  - `AGENTVERSE_API_TOKEN`
  - `CF_API_TOKEN`（Cloudflare Workers AI 兜底 + Pages/D1 部署）
- [x] **两个高熵随机密钥已生成并写进本机 `services/agents/.env`**（不进 Git）：
  - `INDICORP_SESSION_SECRET`（≥ 32 字节随机串，后端与 Cloudflare Pages 两边必须完全一致）
  - `INDICORP_ADMIN_TOKEN`（≥ 32 字节随机串，用于 10 秒紧急下架违规外部 Agent）
- [x] **本机临时目录 `apps/web/.wrangler` 已清空**（先前本地预览留下的 miniflare 文件）。

---

## 2. G2 · 抢跑 Blaze 存根 + 正式部署 `services/agents`（N18）

详细逐行命令见 `services/agents/G2.md`，以下是 **Advisor (d) 终审提炼的 6 个线上必防大坑**：

### 阶段 A：今晚先抢跑 Blaze 存根（15 分钟，避开 8~24h 索引延迟）
- [x] Blaze 已认领 `@indiecorp-blaze`，并在 ASI:One 上实机对话验证通过（正式服务直接上线，没有再走存根）；
- [ ] 把 `services/agents/.env` 中的 **11 个官方种子**同步备份进你的密码管理器（严禁丢种，丢种会导致 Agentverse 地址全变）。

### 阶段 B：正式部署 `services/agents`（N18）

- [x] **已改走个人 Ubuntu VPS 常驻**：经 Cloudflare HTTPS 反代为 `https://indiecorp-api.sin6626.me`，7 路 Mailbox 已上线（`INDICORP_MAILBOX_IDENTITIES=orchestrator,blaze,mira,atlas,juno,lex,pip`），真实链路 spike 已通过。下面 Railway 专属的几条（配置文件路径、持久卷、休眠）不再适用。
- [ ] **VPS 自检：客户端真实 IP 头**。编排服务在 Cloudflare 后面，确认 `INDICORP_CLIENT_IP_HEADER` 取到的是访客 IP，而不是 Cloudflare 边缘或本机反代的地址。按下面第 2 条做跨网 IP 桶验证，第 7 次 429、换网络后 200 才算对；不对就改成 `cf-connecting-ip`，前提是源站只接受 Cloudflare 的流量。
- [ ] **VPS 自检：SQLite 路径在持久目录上**，重启后 `/api/market` 的 `hireCount` 仍在。

以下是原先针对 Railway 的清单，保留作参考：

- [ ] **先停掉 `blaze-stub`**（存根与正式服务共用同一 Blaze 种子会抢 Mailbox 冲突！且上线期间本机严禁起同一套种子开 Mailbox）；这次没有起存根，不适用，但上线期间本机仍不能用同一组种子开 Mailbox；
- [ ] **在 Railway 确认 4 个“配错不报错但会让全站挂掉”的设置**：
  1. **配置文件路径**：服务 Root Directory 设为 `services/agents` 后，必须在 Railway Settings 显式指定 Config File Path 为 `/services/agents/railway.toml`，否则 `healthcheckPath=/api/health` 与 `healthcheckTimeout=120` 不生效；
  2. **客户端真实 IP 头**：环境变量务必加 `INDICORP_CLIENT_IP_HEADER=x-real-ip`（否则 Railway 代理转发头不一致时，全球所有访客会共用“每小时 6 局”桶！）；
  3. **挂载持久化卷 `/data`**：给 Railway 服务挂载 Volume 到 `/data`（配合 `INDICORP_DB_PATH=/data/indiecorp.sqlite`），否则每次重新部署都会清空会话表、已挂牌外部 Agent 和 `hireCount`；
  4. **关闭休眠（Serverless）**并核对必需生产环境变量：
     - `INDICORP_ENV=production`
     - `INDICORP_AGENT_INBOUND=mailbox`
     - `INDICORP_BUREAU_PORT=8001`（容器生产默认 8001，区别于本机开发 8011）
     - `INDICORP_WEB_ORIGINS=https://<你的正式前端域名>`（**严禁带尾斜杠**，如用自定义域名和 `pages.dev` 用英文逗号分隔）
     - 11 个官方种子 + `ASI1_API_KEY` + `CF_ACCOUNT_ID` + `CF_API_TOKEN` + `AGENTVERSE_API_TOKEN` + `MS_PROJECT_ID` + `MS_INGEST_KEY` + `INDICORP_SESSION_SECRET` + `INDICORP_ADMIN_TOKEN`；
- [ ] **N18 正式上线后 5 条必跑冒烟自检**：
  1. `curl -s https://<编排域名>/api/health` → 确认 `localSim: false`、`inference.degraded: false`；
  2. **跨网 IP 桶验证**：Wi-Fi 连续 `POST /api/session` 7 次（第 7 次应 429），立刻切手机热点请求 1 次必须是 `200`（若也是 429 说明 `INDICORP_CLIENT_IP_HEADER` 没生效）；
  3. **持久化卷验证**：打一局让某 Agent `hireCount` 变 1，触发一次重启/重部署，再查 `/api/market` 确认 `hireCount` 仍在；
  4. **Agentverse 真资料页验证**：逐个点开 `/api/market` 返回的 10 个官方 `agent1q...` 地址在 Agentverse 的资料页，确保全部真实可访问；
  5. **公网真实延迟回填**：按 `services/agents/G2.md` 第 10 节跑 `uv run python scripts/bench_stances.py --base-url https://<编排域名> --runs 30`，确认 `inferenceSource` 是 `asi1-mini`（绝非 `local-sim`）并把实测 P50/P90 回填 `PRD.md` 第 21 章。
     - 已完成（2026-12-15）：第 1 条立场 P50 2,084 ms，P90 3,497 ms，75 个请求 0 失败，全部 `asi1-mini`，已回填 `PRD.md` 第 21 章。

---

## 3. G3 · Cloudflare Pages + D1 前端与异步榜单上线

Advisor (d) 指出 Cloudflare Pages Git 自动构建默认 Node/pnpm 版本容易与本仓（Node ≥ 22.22、pnpm 12.6 `allowBuilds`）对不上，**推荐直接本机构建并上传，一次避开 3 个坑**：

- [x] **远端 D1 数据库已创建**：免费的 `indiecorp-leaderboard`，`database_id = 8a042c84-75e6-4e4d-b3db-04129bd84a1c`，已填进 `apps/web/wrangler.toml`。
- [x] **远端 D1 建表迁移已完成**：`migrations/0001_leaderboard.sql` 的表、索引和 `d1_migrations` 记录都已在远端建好。以后新增迁移时再执行：
  ```bash
  pnpm --filter web exec wrangler d1 migrations apply indiecorp-leaderboard --remote
  ```
- [ ] **写入 Cloudflare Pages 加密 Secret（必须与 VPS 上编排服务的值完全一致）**：真机烟测里提交全球榜成功就说明已写入，Sin 核对后勾选。
  ```bash
  cd apps/web   # 从仓库根目录进入
  pnpm exec wrangler pages secret put INDICORP_SESSION_SECRET --project-name indiecorp
  ```
- [x] **`/u.js` 已接入，首页社交卡片已改为绝对地址**：
  - `og:url` 为 `https://indiecorp.pages.dev/`，`og:image` 和 `twitter:image` 为 `https://indiecorp.pages.dev/og/S.png`。分享页 `/r/:id` 会先去掉这些首页标签再注入本条记录的，有单测保证每个标签只出现 1 次；
  - 编排服务的自定义域名 `https://indiecorp-api.sin6626.me` 已加进 `apps/web/public/_headers` 的 `connect-src`；
  - 若主办方展示页用 iframe 嵌入作品，核对 `_headers` 中的 `frame-ancestors` / `X-Frame-Options` 是否需对主办方域名放行。
- [x] **Cloudflare Pages 已上线 `https://indiecorp.pages.dev`，真机烟测通过**。以后重新部署：
  ```bash
  # 在仓库根目录执行
  VITE_API_BASE=https://indiecorp-api.sin6626.me VITE_BLAZE_ASI1_HANDLE=indiecorp-blaze pnpm --filter web build
  bash scripts/check-secrets.sh
  cd apps/web && pnpm exec wrangler pages deploy dist --project-name indiecorp --branch main
  ```
- [ ] **上线后 4 项快检**：
  1. 在 `/ms/build` 保存最终线上 URL 后，无痕窗口打开线上首页，检查控制台零 CSP 报错、`/u.js` 统计请求返回 2xx；
  2. 浏览器 `OPTIONS` / 开一局玩通 30 天，确认第 1 条立场来源为 `asi1-mini`，提交全球盈利榜成功写入远端 D1 并打开 `/r/:id`；
  3. 给 `https://<编排域名>/api/health` 配一个免费外部存活监控（每 5 分钟 Ping 一次，如 UptimeRobot / Better Stack）；
  4. 备好应急下架违规外部 Agent 命令：
     ```bash
     curl -X POST -H "Authorization: Bearer $INDICORP_ADMIN_TOKEN" \
       "https://<编排域名>/api/admin/agents/<agent1q地址>/delist"
     ```

---

## 4. 真实版本边界 Git Tag 与 2/2/1 Feedback Gate（G4 提交前）

- [ ] **公开推送到 `https://github.com/sin6626/IndieCorp` 前确认**：
  - 注意本仓历史提交邮箱为你的 QQ 邮箱（不改写历史，公开前确认是否可接受）。
  - [x] 根目录 `README.md` 已改为英文为主的双语版：项目介绍、Mermaid 架构图、10 个官方 uAgent 地址表、`/list-agent` 挂牌说明、本地开发与生产预览命令；顶部已加 Live links（线上网址、Blaze 的 ASI:One 链接和 1 行示例 Prompt），地址表下注明了 Agentverse 免费档只开 7 个 Mailbox。
  - [x] `AGENTS.md` 里本机其他项目名和浏览器空间编号已清理。
- [ ] **真实里程碑 Git Tag 映射（在确认是否接 Builder MCP 之后再打）**：
  - `v1` → `b18216f`（核心循环 + 10 官方 uAgent + 黑字账本 + 知识库）
  - `v2` → `dd4ecfe`（外部 Agent 5 步真协议握手 + 雇佣/解雇/失联 + 完整结局与 Roast）
  - `v3` → `fb0af2c`（2D 工作室 9 种全状态 + 化学反应 + 4 危机 + 摊牌与 F2）
  - `v4` → `13e6d41`（D1 防作弊异步榜单 + 明星雇佣榜 + `/r/:id` OG + Canvas 战报卡）
  - `v5` → `d205d1a`（性能基准 + PRD 8.2 预取 + 四语无障碍与键盘通关 + Sweep 0 P0/P1/P2 + Advisor (d) 安全加固）
- [x] **上线后冲奖小迭代（v5.1）**：
  - 首页、员工详情抽屉、结局页的 ASI:One 直达入口已实现（读 `CoreRuntime.blazeAsi1Url`），构建时设 `VITE_BLAZE_ASI1_HANDLE=indiecorp-blaze` 就会显示；
  - 首页已加一行实时在线指标（直读 `/api/market`）。
- [x] **Merry Shipmas `v1` 已发布，Fetch.ai Sponsor Proof 草稿已保存**。
- [ ] **2/2/1 Feedback Gate（建议 12-18 前完成；还要收满 2 条反馈并发布 `v2`）**：
  - 实测 2 个他人参赛项目并给具体建议；
  - 收集 2 条真实用户反馈（优先找 Fetch.ai 赛道队伍边邀他们挂牌边互测！）；
  - 按反馈发 1 次真实版本更新并记进 `CHANGELOG.md`。
- [ ] **G4 最终提交（建议 12-19 冻结提交）**：
  - 录制 60 秒演示视频（分镜见 `.workflow/reports/MARKETING-KIT.md`），传 YouTube（Unlisted）或赛事平台；
  - 核对 `PRD.md` 17.1~17.6 全部链接（公网网址、Agentverse 资料页、`https://asi1.ai/ai/<handle>` 与 1 行示例 Prompt、60 秒演示视频），由 Sin 亲自提交。
