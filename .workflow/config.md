# Workflow Config

- **Project**: IndieCorp
- **Default Track**: Track 1（0→1 完整轨）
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

## UI 禁碰核心功能清单（Protected Core Flows，PRD 与架构定稿后补全）
- [ ] 真 Fetch.ai `uAgents` 编排调用、握手验证与离线降级链路
- [ ] 30 天 5 阶段经营状态机与 4 项核心指标计算引擎
- [ ] 公司知识库沉淀与 Markdown 创业复盘包导出
- [ ] 4 语种（zh / en / ja / ko）自动适配与顶栏切换状态
- [ ] 异步全球盈利榜与明星 Agent 雇佣榜数据契约

## 选定的标杆参考站（Taste Anchors，阶段 2 锁定后填入）
- 待阶段 2 UI Agent 调研并由 Sin 挑选后写入
