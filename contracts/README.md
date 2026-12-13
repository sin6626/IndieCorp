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

## 对局会话与请求

样例在 `contracts/fixtures/`：每类请求体 `request.<kind>.json`、每类事件 `event.<事件名>.json`、会话响应 `response.session.json`、人才市场响应 `response.market.json`、错误响应 `response.error.json`。`services/agents/tests/test_requests.py` 用服务端模型逐个校验这些样例。

- `POST /api/session`：无请求体。响应含 `sessionId`、`seed`（32 位无符号整数）、`token`、`expiresAt`（签发后 3 小时）和 `limits`（`requestsPerSession`、`ipRequestsPerHour`、`ipSessionsPerHour`）。网页在「首次面试」或「点击开局」两者较早的那一刻请求一次，之后整局复用。
- `GET /api/market`：人才市场唯一读接口。v1 返回 10 个官方 uAgent 的 `{id, address, official, hireable}`（复盘官 `roast` 不可雇佣）；网页据此显示人才卡地址、Agentverse 资料页 `https://agentverse.ai/agents/details/<address>/profile`，以及导出里未发言员工的地址。
- `POST /api/requests`：返回 HTTP 202 和 `{"requestId": ...}`，结果经事件流推送。公共字段：`sessionId`、`token`、`agentId`（官方 uAgent 的 id，如 `blaze`）、`kind`、`lang`（`zh`、`en`、`ja`、`ko`）、`idea`（`name` 不超过 40 个字符可空，`oneLiner` 10~200 个字符，`targetUsers` 不超过 80 个字符可空）。不允许多余字段。v1 的 `kind` 与专有字段：

| `kind` | 专有字段 |
| --- | --- |
| `interview` | `question`：1~100 个字符 |
| `stance` | `decision`（`day`、`title`、`options`：1~3 个 `{id, title}`）、`option`：倡议者被分配的选项 `A`、`B` 或 `C` |
| `asset` | `assetType`：`positioning`、`launch_post`、`pricing`、`objection_reply`、`landing_hero`、`competitor_counter`；`decision`、`choice` 可选；`newUserPrice`：`pricing` 必填 |
| `chat` | `question`：1~200 个字符；`state`（`day`、`cash`、`mrr`、`nps`、`morale`）；`recentDecisions`：最多 3 条 `{day, title, choice}`；`history`：最多 3 轮 `{question, answer}` |

`roast` 和 `offline_retry` 在 v2 加入，`resignation` 在 v3 加入。编排服务对官方 uAgent 失败的 1 次自动重试、资产结构不合格的 1 次重试，都算在原请求的 1 次额度里。

## 事件流

`GET /api/sessions/:id/events?token=` 返回 `text/event-stream`。每条事件有每局递增的 `id`，服务端缓存每局最近 200 条，按 `Last-Event-ID` 只补发之后的事件；空闲时每 15 秒发一次 `: ping` 注释。访问日志不记录这条路由的查询串。

| 事件 | 数据 |
| --- | --- |
| `system.status` | `status`（`ok` 或 `degraded`）、`officialAgents`（`on` 或 `off`）。每次连接时先发一次，不带 `id`、不进缓存 |
| `request.accepted` | `requestId`、`kind`、`agentId`、`requestedAt` |
| `request.acked` | `requestId`、`ackAt`。收到 uAgent 回执时推送，界面显示「已送达」；没有回执不算失败 |
| `agent.text` | `requestId`、`kind`、`agentId`、`text`、`meta`、`asset`、`structureIncomplete` |
| `request.failed` | `requestId`、`reason`、`statusKey` |

前端数据契约 2：`agent.text.meta` 固定 7 个字段：`messageId`（回复消息 ID）、`address`（回复者的 agent1q 地址）、`inferenceSource`、`latencyMs`（编排服务发出到收到回复的毫秒数）、`ackAt`（可空）、`requestedAt`、`lang`。时间都是 ISO 8601 UTC，精确到毫秒。

资产请求的 `asset` 是按 PRD 10.1 规整后的 JSON；结构校验失败重试 1 次仍失败时为 `null`、`structureIncomplete=true`，`text` 保留原始文本。`pricing` 主推档的 `monthlyPrice` 由服务端写成请求里的 `newUserPrice`。

## 错误码与状态键

HTTP 错误响应体都是 `{"error": 错误码}`。核心层只输出状态键，文案放在 `content` 命名空间。

| 错误码 | HTTP | 状态键 |
| --- | --- | --- |
| `bad_request` | 400 | `error.badRequest` |
| `unknown_agent` | 400 | `error.unknownAgent` |
| `session_token` | 401 | `error.sessionInvalid` |
| `session_expired` | 401 | `error.sessionExpired` |
| `ip_session_rate` | 429 | `error.tooManyGames` |
| `session_quota` | 429 | `error.sessionQuota` |
| `ip_request_rate` | 429 | `error.tooManyRequests` |

`request.failed` 的 `reason` 与 `statusKey`：`budgetExhausted` 对应 `agent.quotaExhausted`（「AI 额度已用完」）；`timeout`、`noReply`、`upstreamError`、`localSimFail`、`unreachable`、`badRequest` 都对应 `agent.undelivered`（「发言未送达」）。
