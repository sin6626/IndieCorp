# Indie Corp (`IndieCorp`) 项目协作规范

本项目是 Sin 参加 **Merry Shipmas 2026**（截稿 `2026-12-20 15:59 CST`）的独立参赛项目，采用 `sin-workflow` 轨道 1（0→1 完整轨）推进。本仓库是独立项目仓库，与本机其他项目完全物理隔离。

## 唯一真相源文档
- 需求真相源：`PRD.md`（经 Sin 冻结后为唯一需求边界）
- 技术栈与审美锚点：`TechStack.md`
- 串行任务清单：`TASKS.md`
- 工作流与角色模型配置：`.workflow/config.md`

## 仓库级硬约束（全体 Agent 必须遵守）
1. **包管理禁 `npm`**：本机磁盘紧张，严禁使用 `npm` / `npx`，Node 生态一律使用 `pnpm`（`pnpm install`、`pnpm run`、`pnpm dlx`）；Python 侧按 `TechStack.md` 选定轻量工具管理虚拟环境。
2. **禁止批量删除**：严禁执行 `rm -rf` 等递归/批量删除命令；删除单个明确路径文件须用 `rm -- "/abs/path/file"`。
3. **Git 提交规范**：
   - 本项目面向国际黑客松评委与海外开源社区，提交信息和 Tag 描述一律使用**英文 Conventional Commits**（如 `feat(engine): implement deterministic 30-day studio economy engine`、`fix(security): cap outbound/inbound bytes`）。
   - **本仓库为个人项目，提交信息和 PR 描述中严禁添加 `Co-Authored-By: Claude` 等署名。**
4. **真 Fetch.ai 底线**：网页端必须真实通过 Fetch.ai `uAgents` + Agentverse + `ASI:One` 编排执行面试、决策辩论、私聊追问与外部 Agent 握手验证，绝不做前后端割裂的两张皮假壳。
5. **多语言底线**：所有用户可见文案、预设点子、角色档案、事件与战报必须支持中、英、日、韩 4 语种（默认按 `navigator.language` 适配并支持顶栏一键切换）。
6. **浏览器验证规范**：页面验证与截图一律使用 `ego-browser`（ego-lite，默认 `Sin (Chrome)` / `Profile 6`），验完调用 `task.finish({ keep: [] })` 关闭任务空间。严禁操作用户日常 Chrome，严禁干扰用户已有的浏览器会话与任务空间，只操作自己新建的任务空间。
7. **电脑资源管理**：长驻 dev server 或后端 Agent 服务启动前先查端口，任务完成后主动关闭，避免占用本机内存。
8. **串行写码互斥**：严格按 `TASKS.md` 顺序串行执行，同一时刻仅允许一个写手（Main 或 UI）修改本工作区；每条任务完成后须经只读 Reviewer 审查通过再提交。
9. **UI 调研跳过 Ryugi 画板（Sin 拍板）**：阶段 2 与后续 `v1` 到 `v5` 所有迭代默认不使用 Ryugi 交互画板展示，UI Agent 直接交付调研后的风格设计方案、视觉技术栈选型与参考站链接供 Sin 拍板；仅当 Sin 主动明确要求扣细节时才启用 Ryugi 画板。

## 当前版本与常用验证命令（v1~v5 本地已封箱）
- **本地全量验收状态**：`TASKS.md` N01~N35（除依赖公网的 N18 实网与 N34 公网延迟补测）全部通过 5 轮独立 Reviewer 审查；独立 Sweep Round 1（9 P1 / 5 P2）→ 修复过审 → 全新 Sweep Round 2 已达成 **0 P0 / 0 P1 / 0 P2（15/15 回归清零）**。
- **常用只读验证命令**：
  - 类型与前端/引擎测试：`pnpm -r typecheck && pnpm test`（engine 54 + web 113）
  - 编排与 uAgents 后端测试：`cd services/agents && uv run pytest -q`（179 passed）
  - 生产构建检查：`pnpm --filter web build`（产物零 `/dev`、零 `statusCode`、零 `logCall`）
- **公网上线红线（G1~G4）**：严禁未经 Sin 放行私自部署生产、向 Merry Shipmas 提交条目、或对外社区发帖；线上部署与回填步骤见 `services/agents/G2.md` 与 `.workflow/reports/G1-G4-LAUNCH-CHECKLIST.md`。
