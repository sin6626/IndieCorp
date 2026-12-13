# contracts

编排服务（`services/agents`，Python）和网页（`apps/web`，TypeScript）共用的接口约定。`contracts/fixtures/*.json` 里的样例由 pytest 和 `node --test` 两端解析，两边的类型定义都必须能读进全部样例。

## 接口基址

- 编排服务的接口都在 `/api/*` 下。网页用 `VITE_API_BASE` 指定编排服务地址：开发期留空，Vite 把 `/api` 代理到 `http://127.0.0.1:8000`；生产指向编排服务的公网地址。
- 榜单接口在 Cloudflare Pages 的相对路径 `/api/leaderboard`，不拼 `VITE_API_BASE`。

## 官方 uAgent 消息元数据

编排服务和官方 uAgent 之间的每条 `ChatMessage` 都带一个 `MetadataContent`，所有值都是字符串（TS 3.3）。键名定义在 `services/agents/indiecorp/official_agent.py` 的常量里，改键必须两处同步。

去程（编排服务发给官方 uAgent）：

| 键 | 取值 |
| --- | --- |
| `kind` | `interview`、`stance`、`asset`、`chat`、`roast`、`resignation` 之一。其他值回复 `status=failed`、`reason=badRequest`。 |
| `lang` | `zh`、`en`、`ja`、`ko` 之一，决定回答语言。其他值按 `en` 处理。 |
| `requestId` | 编排服务生成的请求 ID，用于审计日志。官方 uAgent 不回传，回复按「发送方地址加会话」关联（PRD 8.5）。 |

回程（官方 uAgent 回复编排服务）：

| 键 | 取值 |
| --- | --- |
| `status` | `ok` 或 `failed`。 |
| `reason` | 成功时为空字符串。失败时为 `timeout`、`budgetExhausted`、`upstreamError`、`localSimFail` 或 `badRequest`。 |
| `inferenceSource` | `asi1-mini`、`asi1`（复盘官）、`cf:@cf/google/gemma-4-26b-a4b-it` 或 `local-sim`。失败时为空字符串。 |
| `latencyMs` | 推理耗时的毫秒数，十进制整数字符串。 |

- 失败时 `TextContent` 是一句按 `lang` 写的失败说明，不含任何编造的员工发言。界面上 `budgetExhausted` 显示「AI 额度已用完」，其余失败显示「发言未送达」。
- 外部 uAgent 没有这些键，任何非空 `TextContent` 都按成功处理。
- 官方 uAgent 回复 ASI:One 直连用户时只发 `TextContent`，不带 `MetadataContent`。
