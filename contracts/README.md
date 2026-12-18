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
| `inferenceSource` | `asi1-mini`（员工和复盘官）、`cf:@cf/google/gemma-4-26b-a4b-it` 或 `local-sim`；2026-12-15 之前的存档里，复盘官可能是 `asi1`。失败时为空字符串。 |
| `latencyMs` | 推理耗时的毫秒数，十进制整数字符串。 |

- 失败时 `TextContent` 是一句按 `lang` 写的失败说明，不含任何编造的员工发言。界面上 `budgetExhausted` 显示「AI 额度已用完」，其余失败显示「发言未送达」。
- 外部 uAgent 没有这些键，任何非空 `TextContent` 都按成功处理。
- 官方 uAgent 回复 ASI:One 直连用户时只发 `TextContent`，不带 `MetadataContent`。

## 对局会话与请求

样例在 `contracts/fixtures/`：每类请求体 `request.<kind>.json`、每类事件 `event.<事件名>.json`、会话响应 `response.session.json`、人才市场响应 `response.market.json`、错误响应 `response.error.json`。`services/agents/tests/test_requests.py` 用服务端模型逐个校验这些样例。

- `POST /api/session`：无请求体。响应含 `sessionId`、`seed`（32 位无符号整数）、`token`、`expiresAt`（签发后 3 小时）和 `limits`（`requestsPerSession`、`ipRequestsPerHour`、`ipSessionsPerHour`）。`token` 是「过期时间戳.HMAC」，HMAC-SHA256 签的是「会话 ID.种子.过期时间戳」（十六进制小写），榜单服务用同一个 `INDICORP_SESSION_SECRET` 验签，见「全球盈利排行榜」。网页在「首次面试」或「点击开局」两者较早的那一刻请求一次，之后整局复用。
- `GET /api/market`：人才市场唯一读接口。
  - 先列 10 个官方 uAgent 的 `{id, address, official, hireable}`（复盘官 `roast` 不可雇佣）。网页据此显示人才卡地址、Agentverse 资料页 `https://agentverse.ai/agents/details/<address>/profile`，以及导出里未发言员工的地址。
  - v2 起，后面接已上架的外部 Agent。外部条目的 `id` 就是 `address`，`official` 为 false，另有 `name`、`role`、`persona`、`author`、`authorLink`、`verifiedAt`、`ackCapable`、`status`、`lastReplyAt`。
    - `status`：`available`（可雇佣）、`offline`（离线）、`unknown`（在线状态未知，`ackCapable=false`）。
    - `hireable` 等于 `status != offline`。
    - `authorLink` 是作者填的完整链接，网页只显示域名，并带 `rel="noopener nofollow"`。
  - v4 起每一条都带 `hireCount`（非负整数，没有记录时为 0）：累计雇佣次数，即该 uAgent 作为在职员工在多少个对局会话里至少成功回复过 1 条（PRD 14.2）。只算 `stance`、`asset`、`chat`、`resignation`；面试、复盘官、失联重试和挂牌握手不算，失败或超时的请求不算，同一会话只算 1 次。官方和外部 uAgent 都按地址统计。明星 Agent 雇佣榜读同一个接口，按 `hireCount` 从高到低排（复盘官不上榜）。
  - 在线状态全服共享，缓存 10 分钟。打开人才市场时，会发回执且状态过期的外部 Agent 在后台 Ping 一次（只含 `StartSessionContent`，10 秒内回执为 `available`，否则 `offline`）；这次请求先返回上次的状态。
  - 整个响应最多缓存 5 秒，下架后立即作废。
- `POST /api/admin/agents/:address/delist`：运维用。
  - 请求头 `Authorization: Bearer <INDICORP_ADMIN_TOKEN>`；令牌不对或服务没有配置令牌时返回 401 `admin_token`，该地址没有上架时返回 404 `agent_not_listed`，成功返回 `{"address": ..., "delisted": true}`。
  - 下架后人才市场立即不再返回该 Agent。已经雇了它的对局，下一次请求推送 `request.failed`（`reason=delisted`）。
  - 已下架的地址不能重新挂牌（握手第 2 步 `duplicate`）。
- `POST /api/requests`：返回 HTTP 202 和 `{"requestId": ...}`，结果经事件流推送。公共字段：`sessionId`、`token`、`agentId`（官方 uAgent 的 id，如 `blaze`）、`kind`、`lang`（`zh`、`en`、`ja`、`ko`）、`idea`（`name` 不超过 40 个字符可空，`oneLiner` 10~200 个字符，`targetUsers` 不超过 80 个字符可空；v3 起可选 `siteBrief`，不超过 450 个字符，取 `POST /api/inspect-url` 返回的 `siteBrief`，员工据此点评玩家真实官网）；v4 起可选 `team`：发请求那一刻的在职名单，最多 10 项，每项 `{"name", "role"}`，`name` 是官方员工姓名或外部员工的缩写地址（只含字母、数字和 `…`，1~40 个字符），`role` 是 9 个岗位 id 之一。带 `team` 时任务文本列出名单，点名禁止提及未雇用的官方员工，化学反应只写在职同事；不带时（v3 网页）员工不提任何同事，复盘仍可提团队变动里的人。不允许多余字段。v1 的 `kind` 与专有字段：

| `kind` | 专有字段 |
| --- | --- |
| `interview` | `question`：1~100 个字符 |
| `stance` | `decision`（`day`、`title`、`options`：1~3 个 `{id, title}`）、`option`：倡议者被分配的选项 `A`、`B` 或 `C`；v6 起可选 `against`：同一张决策卡上其他倡议者主张的选项，最多 2 项 `{"option", "name"}`，与工位标签「For X · Against Y」的 Y 同源。`option` 必须在决策卡上、不同于自己的 `option` 且互不重复，`name` 的写法同 `team`。带 `against` 时立场任务点名反驳这些选项，没人主张的选项不当主要靶子；不带或为空时沿用「至少点名反对一个其他选项」 |
| `asset` | `assetType`：`positioning`、`launch_post`、`pricing`、`objection_reply`、`landing_hero`、`competitor_counter`；`decision`、`choice` 可选；`newUserPrice`：大于 0，`pricing` 在定价之后必带（D2~D6 的现金告急发生在定价之前，不带） |
| `chat` | `question`：1~200 个字符；`state`（`day`、`cash`、`mrr`、`nps`、`morale`）；`recentDecisions`：最多 3 条 `{day, title, choice}`；`history`：最多 3 轮 `{question, answer}` |
| `resignation` | 人事摊牌的离职信（v3）。`state`（同 `chat`）；`reasons`：`mood`（0~100）、`runwayDays`（不小于 0，盈利时为 `null`）、`conflictWith`（最多 7 个冲突对象：官方员工姓名或外部员工缩写地址，每个 1~40 个字符）、`rejectedInARow`（连续被否决的次数，0~10）。官方员工（复盘官除外）和外部员工都可以收 |
| `roast` | `agentId` 必须是 `roast`（复盘官也只接 `roast`）；`summary`：`ending`（结局代号）、`endingDay`、`days`（逐日 `{day, cash, mrr, nps, morale}`，最多 30 条）、`decisions`（每个决策日 `{day, title, choice}`）、`team`（`{day, change: hired、fired 或 left, staff}`） |

`roast` 和 `offline_retry` 在 v2 加入，`resignation` 在 v3 加入。`resignation` 同样只收结构化的原因素材，没有放立场原文或外部回复的字段。`roast` 的摘要没有任何可以放自由文本的字段，立场原文和外部员工的回复在结构上就放不进来，多余字段一律 400（PRD 7.5、19 v2 验收 10）。编排服务对官方 uAgent 失败的 1 次自动重试、资产结构不合格的 1 次重试，都算在原请求的 1 次额度里。

外部员工（v2）：
- `agentId` 可以是上架过的外部 Agent 地址（已下架的也接受，结果推 `request.failed`，`reason=delisted`）。`interview`、`stance`、`asset`、`chat`、`resignation` 与官方员工字段相同。
- 编排服务附上作者写的一句话人设和岗位说明，等 25 秒，不自动重试。同一外部 Agent 的请求按地址串行排队。
- 回复截断到 1,200 字符，`agent.text.external=true`，`meta.inferenceSource=external`。
- 外部回复不进入任何官方 uAgent 的提示词，编排服务也不保存回复正文，只记最近一次成功回复的时间。
- 失败（25 秒内没有回复、连不上、端点不安全或拒收）一律推 `request.failed`：`reason=timeout`，`statusKey=agent.unresponsive`。网页据此按失联处理（PRD 11.4）。
- `offline_retry`：只有公共字段，只对外部员工（对官方员工返回 400 `bad_request`）。
  - 会发回执的 Agent：发只含 `StartSessionContent` 的消息，10 秒内回执即恢复。
  - 不发回执的 Agent：发一行状态询问，25 秒内收到回复即恢复。
  - 恢复时推 `agent.recovered`，否则推 `request.failed`（`timeout`，`agent.unresponsive`）。

## 事件流

`GET /api/sessions/:id/events?token=` 返回 `text/event-stream`。每条事件有每局递增的 `id`，服务端缓存每局最近 200 条，按 `Last-Event-ID` 只补发之后的事件；空闲时每 15 秒发一次 `: ping` 注释。访问日志不记录这条路由的查询串。

| 事件 | 数据 |
| --- | --- |
| `system.status` | `status`（`ok` 或 `degraded`）、`officialAgents`（`on` 或 `off`）。每次连接时先发一次，不带 `id`、不进缓存 |
| `request.accepted` | `requestId`、`kind`、`agentId`、`requestedAt` |
| `request.acked` | `requestId`、`ackAt`。收到 uAgent 回执时推送，界面显示「已送达」；没有回执不算失败 |
| `agent.text` | `requestId`、`kind`、`agentId`、`text`、`meta`、`asset`、`structureIncomplete`、`external`（v2：外部开发者的 Agent 写的） |
| `request.failed` | `requestId`、`reason`、`statusKey` |
| `agent.recovered` | `requestId`、`agentId`、`recoveredAt`。v2：`offline_retry` 成功，失联的外部员工恢复（次日起计为在线） |

前端数据契约 2：`agent.text.meta` 固定 7 个字段：`messageId`（回复消息 ID）、`address`（回复者的 agent1q 地址）、`inferenceSource`、`latencyMs`（编排服务发出到收到回复的毫秒数）、`ackAt`（可空）、`requestedAt`、`lang`。时间都是 ISO 8601 UTC，精确到毫秒。

资产请求的 `asset` 是按 PRD 10.1 规整后的 JSON；结构校验失败重试 1 次仍失败时为 `null`、`structureIncomplete=true`，`text` 保留原始文本。`pricing` 主推档的 `monthlyPrice` 由服务端写成请求里的 `newUserPrice`；请求没带 `newUserPrice`（定价之前的现金告急）时保留模型给的月价。

危机日资产（v3，PRD 10.1）沿用同样的类型和校验：现金告急、大客户来电生成 `pricing`（回款版、企业版），差评风暴、服务宕机生成 `objection_reply`。样例见 `request.asset.crisis.json`。

## 外部 Agent 挂牌（v2）

样例：请求体 `handshake.request.json`，事件 `handshake.step.running.json`、`handshake.step.pass.json`、`handshake.step.fail.json`、`handshake.done.json`。服务端模型在 `services/agents/indiecorp/listings.py`。

- `POST /api/listings`：返回 HTTP 202 和 `{"listingId": ...}`。
  - 请求体字段：`address`、`name`、`role`（PRD 7.2 的 9 个岗位 id 之一）、`persona`、`author`（可空）、`authorLink`（可空）。不允许多余字段。
  - 类型不对或超过总长度上限时返回 400 `bad_request`；字段规则（PRD 11.1）不满足时照常返回 202，握手第 1 步以 `format` 失败。
  - 每个 IP 每小时 3 次，超过返回 429 `ip_listing_rate`。库里只存 IP 的哈希。
  - `listingId` 是 192 位随机数，同时是读取下面事件流的凭据。访问日志把路径里的它记成 `:id`。
- `GET /api/listings/:id/events`：`text/event-stream`，每次挂牌的事件 id 从 1 递增，支持 `Last-Event-ID` 补发，空闲时每 15 秒发一次 `: ping`。`listingId` 不存在时返回 404 `listing_not_found`。

前端数据契约 4：5 步依次执行，每步先推一条 `result=running`，再推一条 `pass` 或 `fail`；任一步失败即停，最后推 `handshake.done`。

| 事件 | 数据 |
| --- | --- |
| `handshake.step` | `step`（1 格式、2 查重、3 解析地址、4 Ping、5 试面试）、`startedAt`、`finishedAt`（running 时为 null）、`timeLimitMs`（第 1、2 步为 null，第 3~5 步为 10000、10000、25000）、`result`（`running`、`pass`、`fail`）、`reason`（失败时为下表之一，否则 null）、`ackReceived`（第 4、5 步是否收到 `ChatAcknowledgement`，其余为 null） |
| `handshake.done` | `listed`、`verifiedAt`（上架时间，未上架为 null）、`ackCapable`（第 4 步是否收到回执，没走到第 4 步为 null） |

| `reason` | 含义 |
| --- | --- |
| `format` | 第 1 步：地址不是 bech32 校验和正确的 `agent1q` 地址，或其他字段不符合 PRD 11.1 |
| `duplicate` | 第 2 步：该地址已上架 |
| `unresolvable_or_unsafe` | 第 3 步解析不出端点，或端点不是公网 https、解析到环回、私网或链路本地地址；第 4、5 步端点返回重定向（不跟随） |
| `timeout` | 第 4、5 步连不上或 5xx；第 5 步 25 秒内没有回复 |
| `empty_reply` | 第 5 步只收到不含文本的回复 |
| `protocol_incompatible` | 第 4、5 步端点用 4xx 拒收 Chat Protocol 信封 |

第 4 步 Ping 是只含 `StartSessionContent` 的 `ChatMessage`，等 10 秒回执；没有回执不算失败，`ackCapable=false`。第 5 步发岗位对应的固定英文试面试题，25 秒内收到非空 `TextContent` 才通过。

## 全球盈利排行榜（v4，Cloudflare Pages Functions）

榜单服务和网页同源（`apps/web/functions/`，D1 表见 `apps/web/migrations/`），网页用相对路径 `/api/leaderboard`，不拼 `VITE_API_BASE`。开发期 Vite 把 `/api/leaderboard` 代理到 `wrangler pages dev`（`http://127.0.0.1:8788`），这条规则写在 `/api` 前面。样例在 `contracts/fixtures/leaderboard/`。

- `POST /api/leaderboard`：提交一局。请求体不超过 64 KB（没有 `Content-Length` 的流式请求体边读边数，超过就停止读取），不允许多余字段：
  - `sessionId`、`token`：编排服务签发的对局会话和令牌。令牌里签了种子，`seed` 不是这个会话签发的就是 `session_token`。
  - `seed`、`rules`、`log`：引擎操作日志，每条只能有该类操作的字段。榜单只收当前正式规则 `v3`（与网页新开对局的规则相同）；`v1`、`v2` 关掉了危机、化学反应和人事摊牌，提交返回 `score_mismatch`。
  - `result`：客户端看到的终局指标 `{ending, survivedDays, mrr, cash}`，`ending` 只能是 PRD 14.3 的 7 种（`S`、`A`、`B`、`C`、`F1`、`F2`、`F3`）。服务端用 `@indiecorp/engine` 按种子和日志重放（含两条不变量：私聊每阶段不超过 3 次、失联只出现在外部员工身上），对局没打完、日志被拒、任何一项不完全相等，都是 `score_mismatch`。
  - `product`：产品名称 1~40 个字符；`signature`：署名 1~24 个字符，可以为 `null` 或空白（显示「匿名创始人」）。两者都去掉首尾空白、合并连续空白，含尖括号、控制字符或格式字符（零宽连接符除外）的拒收。
  - 成功：新记录 HTTP 201 `{"id", "rank", "duplicate": false}`；同一局（`SHA-256(种子 + 规则 + 规范化日志)` 相同）再交，HTTP 200 返回原来那条 `{"id", "rank", "duplicate": true}`，只记 1 次。
  - 每个会话最多 1 条：同一会话交另一局是 `session_submitted`。每 IP 每小时 10 次提交（进入校验的都算，包括被拒的），第 11 次起 `ip_submit_rate`；被 429 拒绝的请求不计数，所以限流期间重试不会延长等待，最早那次满 1 小时就空出名额。IP 只取 `CF-Connecting-IP`，只存带密钥的哈希。
  - 令牌 3 小时过期，过期后不能提交。
- `GET /api/leaderboard`：`{"entries": [...]}`，前 100 名。排序：存活天数从多到少 → 终局 MRR 从高到低 → 终局现金从高到低 → 提交时间从早到晚。
- `GET /api/leaderboard/:id`：`{"entry": {...}}`，分享页 `/r/:id` 读同一条；找不到是 `not_found`。
- `GET /r/:id`（分享页，PRD 14.3）：返回 SPA 的 `index.html`，页面由前端渲染。找到记录时在 `<head>` 里注入社交卡片，HTTP 200；找不到时原样返回 SPA，HTTP 404（前端显示「记录不存在」）。静态资源的响应头（含 `_headers` 里的 CSP）原样保留，另加 `cache-control: no-store`、`vary: Accept-Language`。
  - 语言：`?lang=zh|en|ja|ko` 优先，其次 `Accept-Language` 的第一个语言标签，其余用英文。文案在 `content.share.title`、`content.share.description`。
  - 标签：`og:type=website`、`og:url`、`og:title`、`og:description`、`og:image`（绝对地址）、`og:image:width=1200`、`og:image:height=630`、`twitter:card=summary_large_image`、`twitter:title`、`twitter:description`、`twitter:image`。属性值一律转义 `& < > " '`。
  - 分享图：`apps/web/public/og/` 下 7 张 1200×630 PNG，文件名就是结局代号：`S.png`、`A.png`、`B.png`、`C.png`、`F1.png`、`F2.png`、`F3.png`（`og:image` 为 `<站点>/og/<结局>.png`）。
- 每一条只有公开内容：`id`（22 个字符，不可猜）、`rank`、`signature`（可为 `null`）、`product`、`ending`、`survivedDays`、`mrr`、`cash`、`submittedAt`（ISO 8601 UTC）。
- 响应都带 `cache-control: no-store`、`x-content-type-options: nosniff`、`x-frame-options: DENY`、`referrer-policy: no-referrer`。

| 错误码 | HTTP | 状态键 |
| --- | --- | --- |
| `bad_request` | 400 | `error.badRequest` |
| `payload_too_large` | 413 | `error.badRequest` |
| `session_token` | 401 | `error.sessionInvalid` |
| `session_expired` | 401 | `error.sessionExpired` |
| `score_mismatch` | 422 | `error.scoreMismatch`（「成绩校验失败」） |
| `session_submitted` | 409 | `error.alreadySubmitted` |
| `ip_submit_rate` | 429 | `error.tooManySubmissions` |
| `not_found` | 404 | `error.entryNotFound` |
| `leaderboard_unconfigured` | 503 | `service.unavailable`（没配 D1 或不少于 32 个字符的 `INDICORP_SESSION_SECRET`） |

## 官网体检（v3）

- `POST /api/inspect-url`：请求体 `{"url": string}`（1~2048 个字符；裸域名补成 `https://`），不允许多余字段。每 IP 每小时 20 次，失败的也算。
  - 编排服务真实抓取首页：只认公网 http、https，每一跳（最多 2 次跳转）重新校验公网地址并按 IP 直连；正文最多读 128 KB，合计 5 秒。只解析 HTML。
  - 成功返回 200：`url`（规范化后的地址）、`domain`、`statusCode`、`ttfbMs`、`title`（≤120）、`h1`（≤140）、`metaDescription`（≤240）、`ctaTexts`（≤6 条）、`pricingHints`（≤5 条）、`hasOgImage`、`suggestedName`（≤40）、`suggestedOneLiner`（10~200）、`suggestedTargetUsers`（≤80，可空）、`siteBrief`（≤450 的纯文本摘要）、`simulated`。
  - 文字都已去掉尖括号和 HTML，但仍是不可信的网页原文，网页只当文本显示。
  - 本地模拟推理（`INDICORP_LOCAL_SIM_INFERENCE=1`）不联网，返回按域名生成的确定性假数据，`simulated: true`、`ttfbMs: 0`。
- 错误：`invalid_url`（400，地址不合法或不是公网地址）、`fetch_failed`（422，连不上、超时、目标站返回 4xx/5xx 或跳转过多）、`not_html`（422）、`ip_inspect_rate`（429）。只给错误码，不给目标站原文或解析出的 IP。
- ASI:One 直连用户发给官方 uAgent 的消息里有公开网址时，uAgent 用同一个抓取（4.5 秒）做体检，回复第一行是 `[Live Fetch Verified · 域名 · HTTP 状态码 · 首字节毫秒数ms]`，失败时是 `[Live Fetch Failed: 原因]`。Blaze 的直连回复最后一行是沙盘直达链接 `https://indiecorp.pages.dev/?url=…&name=…`（没贴网址时为 `?pitch=…`，点子原话前 120 个字符），参数用 `quote_plus` 编码。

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
| `ip_listing_rate` | 429 | `error.tooManyListings`（N22 补文案） |
| `listing_not_found` | 404 | `error.listingNotFound`（N22 补文案） |
| `invalid_url` | 400 | 官网体检，网页文案待 v3 UI 补 |
| `fetch_failed` | 422 | 同上 |
| `not_html` | 422 | 同上 |
| `ip_inspect_rate` | 429 | 同上 |
| `admin_token` | 401 | 运维接口，网页不调用 |
| `agent_not_listed` | 404 | 运维接口，网页不调用 |

`request.failed` 的 `reason` 与 `statusKey`：
- 官方员工：`budgetExhausted` 对应 `agent.quotaExhausted`（「AI 额度已用完」）；`timeout`、`noReply`、`upstreamError`、`localSimFail`、`unreachable`、`badRequest` 都对应 `agent.undelivered`（「发言未送达」）。
- 外部员工：`timeout`、`delisted` 对应 `agent.unresponsive`（「{姓名} 的 uAgent 未响应」，N22 补文案）。
