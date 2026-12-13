# Workflow Config

- **Project**: IndieCorp
- **Default Track**: Track 1（0 到 1 完整轨）
- **Branch Strategy**: main（空仓新项目在 main 推进）
- **Production Red Line**: 未经 Sin 明确放行，严禁直推生产或向 Merry Shipmas 提交正式参赛条目；个人项目提交使用中文 Conventional Commits，严禁附加 `Co-Authored-By: Claude`。
- **Hackathon Deadline**: 2026-12-20 15:59 CST（Merry Shipmas 2026 第 2 独立参赛项目槽位）
- **Languages**: 中文（zh）、英文（en）、日文（ja）、韩语（ko），默认依据 `navigator.language` 自动适配且顶栏一键切换。
- **Core Stack Requirement**: 真 Fetch.ai `uAgents` + Agentverse + `ASI:One` 推理 API（`https://api.asi1.ai/v1/chat/completions`，`asi1-mini` / `asi1`，免费额度不足时允许以 Cloudflare Workers AI 兜底并诚实标注）。
- **UI Stage 2 & Iteration Rule（Sin 拍板）**: 阶段 2 与后续 `v1` 到 `v5` 全部迭代默认**不使用 Ryugi 画板展示**，仅由 UI Agent 交付「视觉技术栈选型 + 标杆设计师/参考站链接 + 风格设计方向方案」供 Sin 拍板后直接锁定 `TechStack.md` 进阶段 3；仅在 Sin 主动提出「我要扣细节」时才启用 Ryugi 画板。

## Models（Sin 拍板锁定）
- **Main Agent**: `claude/claude-opus-5-5` (`--effort xhigh`)
- **UI Agent** (`--keep-open`): `claude/claude-opus-5-5` (`--effort xhigh`)
- **Reviewer Agent**: `antigravity/gemini-4-carbon-high`
- **Sweep Agent** (fresh each run): `antigravity/gemini-4-neon-xhigh`
- **Advisor Agent** (fresh each run): `claude/claude-fable-5-2` (`--effort high`)
- **Benchmark Agent** (optional, fresh each run): `antigravity/gemini-4-neon-xhigh`

## UI 禁碰核心功能清单（Protected Core Flows，与 `TASKS.md` 0.2 完全一致）

每条 `[UI]` 任务都不得修改以下路径。UI 需要新字段或新依赖时，停下来报总控，由 Main 另开任务。

1. 真 Fetch.ai uAgents 编排调用、握手验证与离线降级链路：`services/agents/**`、`apps/web/src/core/api/**`、`apps/web/src/core/listings/**`。
2. 30 天 5 阶段经营状态机与 4 项核心指标计算引擎：`packages/engine/**`、`apps/web/src/core/game/**`。
3. 公司知识库沉淀与 Markdown 创业复盘包导出：`apps/web/src/core/vault/**`、`apps/web/src/core/export/**`、`apps/web/src/core/text/**`。
4. 4 语种自动适配与顶栏切换状态：`apps/web/src/i18n/runtime.ts`、`apps/web/src/i18n/content/**`。
5. 异步全球盈利榜与明星 Agent 雇佣榜数据契约：`apps/web/functions/**`、`apps/web/migrations/**`、`apps/web/src/core/leaderboard/**`。

此外 UI 不改 `apps/web/public/_headers`、`_routes.json`、`_redirects`，不改任何数据契约字段，不新增依赖。完整写手归属见 `TASKS.md` 0.1。

## 选定的标杆参考站（Taste Anchors，阶段 2 锁定）
- **风格定案**：方向 A「黑字账本」（单一浅色暖纸主题，详规见 `.workflow/reports/ui-stage2-style-proposal.md`）
- **Linear for Agents**: https://linear.app/agents （学习点：Agent 回复下方等宽回执行与单行弱色上下文过程事件）
- **TrustMRR**: https://trustmrr.com/ （学习点：创业公司 MRR 排行榜右对齐等宽列与状态符号紧贴对象）
- **Plausible Analytics**: https://plausible.io/plausible.io （学习点：顶部指标格即下方折线图 Tabs + 列表行内嵌浅色比例条）
- **teenage engineering**: https://teenage.engineering/ （学习点：30 格编号日历细缝分组与硬件面板式定宽控件组）
- **Emil Kowalski / Rauno Freiberg**: https://emilkowal.ski/ui/you-dont-need-animations & https://rauno.me/craft/interaction-design （学习点：按频率克制动效、可随时打断过渡、破坏性操作仅按钮加确认框）
