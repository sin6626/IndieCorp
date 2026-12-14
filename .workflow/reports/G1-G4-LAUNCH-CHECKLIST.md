# Indie Corp · G1~G4 公网上线一键操作与避坑清单

> 生成时间：2026-12-14 · 代码基线：`d205d1a`（本地全量 v1~v5 封箱、345 条全绿测试、Sweep Round 2 0 P0/0 P1/0 P2、Advisor (d) 终审 A1 已清零）
> 截稿时间：**2026-12-20 15:59 CST**（建议 12-19 冻结提交，12-20 留作缓冲）
> 2026-12-14 v5.1 同步：`indie-corp` 槽位、Builder MCP、本机强密钥、远端 D1 已完成并在下方勾选；仓库公开前的 README 英文版与 `AGENTS.md` 清理已完成。

---

## 0. 建议执行顺序（时间线最省心、避开 ASI:One 8~24 小时收录等待）

1. **今晚立刻做（约 15~20 分钟，最关键）**：完成 **G1**（开槽位拿密钥）+ **G2 第 1 步（Blaze 存根上线 + 认领 `@handle`）**，抢跑 ASI:One 8~24 小时索引收录；
2. **明天（12-15）**：跑真实 `spike_real.py` 回填 `PRD.md` 第 21 章 → 停 `blaze-stub` → 部署正式 `services/agents`（**N18**）→ 按下方防踩坑自检逐项冒烟 → 部署 Cloudflare Pages + D1（**G3**）→ 接 Builder MCP 并打真实版本 tag；
3. **12-16 ~ 12-18**：跑公网 30 轮立场基准 `bench_stances.py` → 顺手补上线后冲奖高杠杆小版本（如 ASI:One 直达链接、首页绝对 `og:image`）→ 按 `MARKETING-KIT.md` 去活动频道邀 Fetch.ai 队伍 45 秒挂牌顺手完成 `2/2/1 Feedback Gate` → 录 60 秒演示视频；
4. **12-19**：核对 PRD 17.1~17.6 逐条打勾，执行 **G4** 最终提交。

---

## 1. G1 · 真实密钥与第 2 参赛项目槽位

- [x] **独立项目槽位**：已通过 Merry Shipmas Builder MCP 建好项目槽位 `indie-corp`，并加入 `fetch-hired`（Get your agent hired）主赛道。
- [ ] **在 `https://app.merryshipmas.com/ms/build` 取回统计接入信息**：
  - `MS_PROJECT_ID`
  - `MS_INGEST_KEY`
  - `/u.js` 统计加载脚本片段（贴进 `apps/web/index.html` 的 `<!-- /u.js -->` 处）
- [x] **Builder MCP 已授权并连通**（用于记录 Move 迭代版本，事后无法补录；仓库还没有任何 git tag，下面的版本 tag 可以照常打）。
- [x] **`CF_ACCOUNT_ID` 已写进本机 `services/agents/.env`**。
- [ ] **其余真实平台密钥**：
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
- [ ] 按 `services/agents/G2.md` 第 1~7 步，在仓外临时目录用官方 starter + `services/agents/.env` 中已锁定的 Blaze 种子启动存根、通过 Inspector 连上 Mailbox、在 Agentverse 认领 `@handle`；
- [ ] 把 `services/agents/.env` 中的 **11 个官方种子**同步备份进你的密码管理器（严禁丢种，丢种会导致 Agentverse 地址全变）。

### 阶段 B：正式部署 `services/agents` 到 Railway（N18）
- [ ] **先停掉 `blaze-stub`**（存根与正式服务共用同一 Blaze 种子会抢 Mailbox 冲突！且上线期间本机严禁起同一套种子开 Mailbox）；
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

---

## 3. G3 · Cloudflare Pages + D1 前端与异步榜单上线

Advisor (d) 指出 Cloudflare Pages Git 自动构建默认 Node/pnpm 版本容易与本仓（Node ≥ 22.22、pnpm 12.6 `allowBuilds`）对不上，**推荐直接本机构建并上传，一次避开 3 个坑**：

- [x] **远端 D1 数据库已创建**：免费的 `indiecorp-leaderboard`，`database_id = 8a042c84-75e6-4e4d-b3db-04129bd84a1c`，已填进 `apps/web/wrangler.toml`。
- [x] **远端 D1 建表迁移已完成**：`migrations/0001_leaderboard.sql` 的表、索引和 `d1_migrations` 记录都已在远端建好。以后新增迁移时再执行：
  ```bash
  pnpm --filter web exec wrangler d1 migrations apply indiecorp-leaderboard --remote
  ```
- [ ] **写入 Cloudflare Pages 加密 Secret（必须与 Railway 后端完全一致）**：
  ```bash
  cd apps/web   # 从仓库根目录进入
  pnpm exec wrangler pages secret put INDICORP_SESSION_SECRET --project-name indiecorp
  ```
- [ ] **贴入 `/u.js` 并定域名后升级首页 `og:image`**：
  - 将 G1 拿到的 `/u.js` 片段贴入 `apps/web/index.html`；
  - 确定最终线上域名后，将 `apps/web/index.html` 的 `og:image` 从 `/og/S.png` 改为完整绝对地址 `https://<你的正式域名>/og/S.png`（X 与社交爬虫要求绝对 URL）；
  - 若后端使用自定义域名而非 `*.up.railway.app` / `*.fly.dev`，同步把该域名加入 `apps/web/public/_headers` 的 `connect-src`；
  - 若主办方展示页用 iframe 嵌入作品，核对 `_headers` 中的 `frame-ancestors` / `X-Frame-Options` 是否需对主办方域名放行。
- [ ] **本机构建 + 密钥扫描 + 直接部署 Pages**：
  ```bash
  # 在仓库根目录执行；Blaze 认领 handle 后再加 VITE_BLAZE_ASI1_HANDLE=<handle> 点亮 ASI:One 直达入口
  VITE_API_BASE=https://<编排域名无尾斜杠> pnpm --filter web build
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
  - [x] 根目录 `README.md` 已改为英文为主的双语版：项目介绍、Mermaid 架构图、10 个官方 uAgent 地址表、`/list-agent` 挂牌说明、本地开发与生产预览命令；线上网址和 Blaze 的 ASI:One handle 定下来后再补进去。
  - [x] `AGENTS.md` 里本机其他项目名和浏览器空间编号已清理。
- [ ] **真实里程碑 Git Tag 映射（在确认是否接 Builder MCP 之后再打）**：
  - `v1` → `b18216f`（核心循环 + 10 官方 uAgent + 黑字账本 + 知识库）
  - `v2` → `dd4ecfe`（外部 Agent 5 步真协议握手 + 雇佣/解雇/失联 + 完整结局与 Roast）
  - `v3` → `fb0af2c`（2D 工作室 9 种全状态 + 化学反应 + 4 危机 + 摊牌与 F2）
  - `v4` → `13e6d41`（D1 防作弊异步榜单 + 明星雇佣榜 + `/r/:id` OG + Canvas 战报卡）
  - `v5` → `d205d1a`（性能基准 + PRD 8.2 预取 + 四语无障碍与键盘通关 + Sweep 0 P0/P1/P2 + Advisor (d) 安全加固）
- [ ] **上线后高杠杆冲奖小迭代（v5.1，建议每天发 1 次真实更新拉 Move 分）**：
  - 认领完 Blaze `@handle` 后，在首页 / 员工详情抽屉 / 结局页加上 `https://asi1.ai/ai/<handle>` 直达入口（直接把游戏玩家导流进 Fetch.ai ASI:One 赛道计数！）。核心层已就绪：构建时设 `VITE_BLAZE_ASI1_HANDLE=<handle>`，`CoreRuntime.blazeAsi1Url` 就是直达链接，不设时为 `null`；界面入口待 UI 补；
  - 首页加一行真实在线指标（直读 `/api/market`：`10 个 uAgent 在线 · 累计被雇佣 N 次 · M 个外部 Agent`）。
- [ ] **2/2/1 Feedback Gate（建议 12-18 前完成）**：
  - 实测 2 个他人参赛项目并给具体建议；
  - 收集 2 条真实用户反馈（优先找 Fetch.ai 赛道队伍边邀他们挂牌边互测！）；
  - 按反馈发 1 次真实版本更新并记进 `CHANGELOG.md`。
- [ ] **G4 最终提交（建议 12-19 冻结提交）**：
  - 录制 60 秒演示视频（分镜见 `.workflow/reports/MARKETING-KIT.md`），传 YouTube（Unlisted）或赛事平台；
  - 核对 `PRD.md` 17.1~17.6 全部链接（公网网址、Agentverse 资料页、`https://asi1.ai/ai/<handle>` 与 1 行示例 Prompt、60 秒演示视频），由 Sin 亲自提交。
