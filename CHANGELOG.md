# Changelog

## v8 · Talent card preview, a real passed listing & bring your own app

Thanks to Merry Shipmas testers `@abdul282808` and `@ilgassq`. `@abdul282808` builds on the Fetch.ai track and asked two things of `/list-agent`: "show a preview of the finished talent card before the handshake starts", and "add one sample listed agent or a short success state example, so a first-time builder knows what a passed handshake looks like before waiting up to 45 seconds." `@ilgassq` liked the instant preset but wrote: "all demo numbers, no add-my-app form seen. Let me enter own revenue."

### A preview that matches the talent market card

The preview on `/list-agent` updates as you type and now follows the external talent card in the lineup: name, a `Community` tag and the `Verified Live uAgent` badge, role, short address, the 4 stats as bars, daily rate, persona and author. The daily rate and the stats come from the official employee for the chosen role in the engine's `OFFICIAL_STAFF`, so switching roles updates them with the numbers players will see. The badge stays grey until all 5 steps pass, then turns verified green as the stamp lands. Before the address is valid, the card shows `agent1q…` in its place. The tag row sits above the name, and the persona keeps 2 lines of room, so typing does not move the card or the handshake table below it.

### What a pass looks like

A new block under the form (at the end of the page on phones) shows what passing gets you:

- **A real listed agent.** `/list-agent` reads the talent market (`GET /api/market`, loaded once, with no retry loop). When it lists at least one hireable community agent, the first one is shown as it is: name, role and daily rate, persona, author and domain, short Agentverse address, and a `5/5 passed · Hireable` stamp. Every field comes from the API.
- **An honest fallback.** When the market has no community agent, or cannot be reached, the block becomes a dashed card labelled `Example` with all 5 steps checked. It names no agent and shows no counts.
- **No layout shift.** The block renders after the market answers and sits last in its column, so nothing above it moves when it appears.

### Bring your own app or URL

- **A clearer second button.** The home page's second button next to "Play now" now reads `Bring your own app / URL` in all four languages. It scrolls to the custom idea form, focuses the site URL field and draws a brief accent outline around the form. With reduced motion, the scroll jumps and the outline shows without a fade. The outline takes no layout space, and the form now stops 96px below the top so the heading and outline clear the iframe's Notes toolbar.
- **Why you cannot enter your own revenue.** A line under the form heading explains that every run starts from $4,000 seed cash and $0 MRR, so the global D30 leaderboard can replay each submitted game fairly on the server. Pasting a product URL or a one-liner still puts a real Fetch.ai team to work on your product for 30 days. Both numbers are read from the engine's opening state, not typed into the copy.

### Changes

- `apps/web/src/screens/list-agent`: `PreviewCard` follows the lineup's external card and exports `CommunityTag`. The new `PassedSample` shows a listed community agent or the labelled example. `ListAgentScreen` places it in a two-row grid (the preview column spans both rows) and passes address validity to the preview.
- `apps/web/src/screens/home/HomeScreen.tsx`: the jump button adds a short outline highlight, and the form section gets the cold-start note with numbers from `createGame()`.
- `apps/web/src/i18n/ui`: new `home.ownNote` and `listAgent` sample strings and a new `home.ownJump` label, in English, Chinese, Japanese and Korean.
- No engine, orchestrator, `core` or Pages Functions changes. The starting cash and the leaderboard's replay rules are unchanged.

## v7 · Clearer decision receipts, Enter-to-confirm & iframe boot

Merry Shipmas tester `@era` reported three snags. After confirming D4 they still saw a D4 card under the next days and thought the click had failed. Pressing Enter after clicking an option did nothing, although the card says "Enter confirms". And after picking Reputation ▲ on D4, the D7 bar showed `55 (−2)`, so the pick looked like it had backfired. Tester `@plucky-koala` noted that the receipt only said "Generating asset…" with no sign of progress, and that the game showed a blank panel inside the review iframe.

### Decision receipts that read as results

- **A result slip, not a second card.** The receipt that replaces a confirmed card now has its own look: a compact tinted slip with no panel border, a `✓ Decided · D4` tag (the same words as the stamp on the card), the chosen option as its title and the event name as secondary text. The calendar line ("Next key decision: D7, Pricing call.") now sits above it, so the current state comes first and dismissing the receipt moves nothing.
- **Cause and effect on one line per metric.** Each metric the decision touched reads `Reputation +6 → −7` under the column headers `Now → By end of D6`. The first number is what the pick did on the spot. The second is the change over the day-ends since then: reputation drifts 25% a day toward the level the team supports, so a one-off boost fades. Together they add up to the change from before the decision to the latest day-end, which is what the metric bar shows. Choices that only add an ongoing effect show the metric it targets (reputation target → Reputation, acquisition or churn → MRR). Before the first day-end the second column reads `After D4 ends`, so the slip keeps the same height when the numbers arrive.
- **The next card recaps the last call.** When the next decision card opens, a band at its top reads, for example, `Last call D4 · B · Reputation +6 → −7 · Now → By end of D6`. Like the crisis and branch bands, it is there from the card's first frame and does not appear or vanish while the card is stamped.

### Enter confirms after a mouse click

Clicking an option row selected it but left keyboard focus on the page body, so the card never saw the Enter key (or the arrow keys). A row click now moves focus to that option's radio, so Enter confirms the selection right away. Inline buttons and links in the row (Expand, Retry, Skip, the agent address) still handle their own clicks.

### Live asset progress

The receipt's last row shows the asset's real progress, taken from the request events: the executor's name, then `Sending`, `Waiting for uAgent` (accepted by the orchestrator, before the uAgent acknowledges), `Writing` (acknowledged) with the seconds waited, and finally `Saved`, `Structure incomplete` or `Generation failed`. A small dot pulses while it waits (static when the system asks for reduced motion). The row is a single fixed line, so the slip never changes height. Seconds and day-end numbers are kept out of screen-reader announcements; stage changes are announced.

### No blank panel in the iframe

- **Storage blocked in third-party iframes.** Browsers that block third-party storage made the first `localStorage` read throw, so React never mounted and the panel stayed empty. Storage access now goes through one guarded helper that falls back to memory: the game plays normally in that iframe, and progress is kept for the page session only.
- **A boot shell before JavaScript runs.** `index.html` now paints the paper background and a small "Indie Corp" indicator while the bundle downloads, using inline CSS only (the CSP allows no inline scripts). React replaces it on mount.
- **Analytics no longer delays start-up.** The Merry Shipmas `u.js` tag is now `async`. As a `defer` script placed before the entry module, it made the game wait for it to download and run.

### Changes

- `apps/web/src/core/game`: `DecisionOutcome` gains `afterChoice`, `betweenDays` and `betweenDaysDeltas`, and the controller updates them after each day-end. The receipt now stays until the next decision replaces it or the player dismisses it. All of this lives in memory only: saves, the action log and replays are unchanged. `safeStorage()` in `save.ts` is the shared storage helper.
- `apps/web/src/screens/play/decision`: the `OutcomeReceipt` redesign and the new `RecapBand`; `DecisionCard` focuses the radio on row click and shows the recap band; `Stance` exports the `useSeconds` timer.
- `apps/web/src/screens/play/assetStatus.ts`: new `assetStage()`, with a test.
- `apps/web/src/screens/play/shell/TodayPanel.tsx`: the calendar line now comes before the receipt.
- `apps/web/index.html`: boot shell and `async` analytics tag.
- `apps/web/src/i18n/ui`: new `outcome` strings in English, Chinese, Japanese and Korean.

## v6 · Stance-label alignment & transparent metric formulas

Merry Shipmas tester `@ph506988859` played RelayPost with Mira and Blaze and reported: "On D4, Blaze's message argued against option C, but the desk label said 'supports B, opposes A' — the label didn't match the text." The desk label's *Against* side comes from the other speakers on the same decision card. The stance request never carried them, though. The prompt only asked the agent to "name at least one other option you oppose", so Blaze attacked C, which nobody on the team argued for.

### Stance-label alignment (backend and frontend core)

- **One source for the label and the stance.** A new core helper, `rivalsOf()`, lists the other speakers on a decision card and the options they argue for. The studio's `For X · Against Y` label and the stance request are both built from it, for stances sent on the day and for prefetched stances.
- **Stances name their rival.** Stance requests now carry an optional `against` field: at most 2 entries of `{option, name}`, using the same names as `team`. The prompt says which option to back and which one to rebut. On the reported D4 card that is: *support B; your direct rival is option A, argued by "Mira": rebut option A specifically*. It also tells the agent not to aim its main attack at option C, which nobody on the team argues for.
- **Strict validation.** The orchestrator accepts only options that are on the decision card, differ from the speaker's own option and appear once. Names follow the `team` rule (letters, digits and `…`). Anything else is a 400 `bad_request`.
- **Backward compatible.** Older web builds that omit `against`, or send an empty list, get the earlier wording and still receive a 202.

### Transparent metric formulas

The same tester also wrote: "I couldn't tell how the revenue multipliers and MRR/user growth were calculated, so I couldn't judge why choosing B produced that result." The game showed `gain ×1.14` and the MRR curve but never said where those numbers came from.

- **A Formulas button above the decision card and on the ledger.** On a decision day it sits at the right end of the **Today** heading, directly above the card; the ledger heading has the same button, so players can also check the rules while reviewing the curves on any other day. It opens one short popover with four entries, each a formula and a line of notes, written from the engine's actual rules:
  - **Gain ×**: the advocate's skill in the option's direction ÷ 7, kept within 0.50 to 1.30, or ×0.60 with no supporter. Only positive effects grow; cash costs, mood and setbacks stay as listed.
  - **Paid users and MRR**: each day MRR adds new users × new-user price and loses churned users × average price. D7 pricing converts part of the waitlist. Sign-ups follow team growth (mood helps), reputation, price, stage and decisions, with ±15% noise, and churn rises while reputation is under 55.
  - **Daily cash**: MRR ÷ 30 − daily burn (daily rates of staff on duty + $20 base overhead), leaving out prepaid annual revenue. MRR ≥ daily burn × 30 counts as profitable; that is the break-even line on the MRR chart.
  - **D30 ending**: profitable with MRR ≥ $3,000 is B and ≥ $10,000 is A; S also needs MRR ≥ $13,000, reputation ≥ 55 and 6 staff on duty. Older saves on the original rules show their own A-or-survived grading instead.
- **Nothing moves.** Both headings are fixed 40px rows with free space on the right, and the button is 24px tall with an invisible 40px touch target, so the decision card, its options and stance areas, the confirm bar, the ledger and the studio keep their exact positions. The card's own title row was the other candidate, but giving up the button's width there made several event titles wrap onto a second line in some languages and screen widths, which pushed the options down. Opening the popover shifts nothing. Enter opens it; Esc closes it and returns focus to the button without touching the selected option.
- **Clear of the iframe toolbar.** The popover opens down and to the left of the button and never comes within 80px of the top of the viewport, so it stays out of the Notes toolbar in the top-right corner of the Merry Shipmas review page. It fits in the viewport without inner scrolling at 1440×900, 1100×720 and 390×844 in all four languages.

### Deploy order

`against` is a new request field. Deploy the VPS orchestrator first and Cloudflare Pages second: an older orchestrator rejects the extra field with a 400.

### Changes

- `services/agents`:
  - new `Rival` model and optional `StanceRequest.against` with validation;
  - the shared `StaffName` type now also covers `TeamMember.name`;
  - `prompts._stance_rules()` writes the rival and unargued-option rules;
  - new `tests/test_stance_rivals.py` with 11 tests.
- `apps/web/src/core`:
  - `rivalsOf()` in `game/decisions.ts`;
  - `studio.ts` builds the label from it;
  - `agentFlows.stanceRequest()` builds every stance request, direct and prefetched, from it;
  - the `StanceRival` type and the exact request guard gain `against`;
  - new tests in `prefetch.test.ts` and `types.test.ts`.
- `contracts`:
  - `README.md` documents `against`;
  - `request.stance.json` now carries Blaze's rival, Mira on option A.
- `apps/web/src/screens/play`: new `Formulas` popover, placed in the `TodayPanel` heading (while a decision card is shown) and the `LedgerPanel` heading.
- `apps/web/src/ui`: `Popover` accepts optional `align`, `collisionPadding` and `collisionAvoidance` settings.
- `apps/web/src/i18n/ui`: new `formulas` strings in English, Chinese, Japanese and Korean.

## v5 · One-click "Play first" landing

Merry Shipmas tester `@cheyenne` found that the presets and `/play` got them into a run fast. The landing page, though, led with the custom-company form, so the real play entry was easy to miss before filling in fields. They suggested a clear "Play first" button above the form, with custom setup after it.

- **One-click play in the hero.** A primary **Play now with RelayPost** button now sits under the subtitle, above the presets and the form. It starts the same run as the RelayPost preset row: a fresh session, then straight to `/play` to pick the founding team. The button stays above the fold at 1440×900, at 390×844 and in the ~900×700 Merry Shipmas iframe, in all four languages.
- **Custom setup second.** A **Bring your own idea** button beside it scrolls smoothly to the custom form (it jumps when the system asks for reduced motion), keeps the heading clear of the sticky top bar, and focuses the site import field. The presets, the custom form and the live site Inspect are unchanged. "Chat with Blaze on ASI:One" stays on the live-stats line below the buttons.
- **One primary action at a time.** When there is a saved game to continue or an ending to view, the hero button switches to the secondary style, so **Continue** or **View ending** stays the only primary button. The style is chosen from the save on first render, so nothing shifts when the page loads.

### Changes

- `apps/web/src/screens/home/HomeScreen.tsx`: the hero button row; one helper builds preset ideas for both the hero button and the preset list; `scroll-mt` on the custom form section.
- `apps/web/src/i18n/ui`: new `home.playNow` and `home.ownJump` strings in English, Chinese, Japanese and Korean.

## v4 · Roster-aware agent speech & iframe-safe modal UX

A player (`cheenfan`) reported that with only Mira and Blaze hired, Blaze's D7 pricing stance talked about Nova and Atlas, two people who were never on the team. The cause was the persona system prompt. It named every official's chemistry partners in every request: Blaze always clashed with Atlas and Lex and always worked well with Nova, hired or not. The game never told the agents who was actually on the team.

### Roster-aware agent speech (backend and frontend core)

- **Every in-game request carries the real roster.** Interview, stance, chat, asset, resignation and roast requests can now send an optional `team`: the staff on payroll at that moment, at most 10 entries of `{name, role}`. External hires appear by their short `agent1q…` address and their role, as in the roast summary, so the names that external authors write never reach an official uAgent's prompt. The orchestrator only accepts letters, digits and `…` in `team` names.
- **Prompts list the team and forbid everyone else.** The task text now names the current team (for example `"Mira" (Visual & Front-end Designer), "Blaze" (Growth Hacker)`) and explicitly forbids mentioning, quoting or assigning work to the officials who are not on it (`Atlas, Juno, Lex, Pip, Rex, Nova, Forge`). The speaker is never on its own forbidden list, so a candidate can still talk about themselves in an interview.
- **Chemistry only between colleagues who are actually hired.** The clash and synergy lines (PRD 7.3) moved from the persona system prompt into the task text. They are computed by role from the roster, so an external data engineer counts as Blaze's synergy partner, and nobody absent is ever mentioned. The persona system prompt no longer names any colleague.
- **Roast can still mention people who left.** The post-mortem may name anyone in the team changes, such as a sales hire fired on D15, but nobody who never joined.
- **ASI:One direct chat and the Live URL Audit run solo.** One-on-one chats on ASI:One are outside the game. The system prompt now says so and forbids mentioning or assigning work to other Indie Corp staff. The audit task also says that the audit is Blaze's own work.
- **Backward compatible.** `team` is optional. The `v3` web build keeps working without a 400 or 422. Without a roster, agents are told not to name any colleague. Roast still has its team changes.

### Iframe-safe modal UX

The same player also reported that the Notes button of the Merry Shipmas review page covered the interview drawer's close button. The review page shows Indie Corp in an iframe and keeps that button in the iframe's top-right corner, which is exactly where every side drawer put its close button.

- **The drawer close button now sits left of the title.** One shared component draws all five drawers: the interview drawer (on the lineup and in the talent market), the employee, chat, talent market and knowledge base drawers. On wide screens the close button is now 367px from the right edge, so a floating toolbar covering the top-right 180×72px cannot hide it. It also gets a hover tooltip. Esc, a click on the backdrop and a swipe still close the drawer.
- **Centered dialogs did not need a change.** They stay clear of the corner at the tested sizes, and each dialog that can be dismissed also has a Cancel button in its footer.

### Changes

- `services/agents`:
  - new `TeamMember` model and optional `Base.team`;
  - `prompts.roster_rules()` writes the roster, the forbidden officials and the chemistry for present colleagues into every task, including external employees' tasks;
  - `personas.system_prompt()` drops the hard-coded relations and gains the roster and direct-chat rules;
  - the Live URL Audit task gains the no-colleagues rule;
  - new `tests/test_roster.py` with 14 tests.
- `apps/web/src/core`:
  - `AgentFlows` sends `team` with every request, built from the current game state when the request is sent (empty before the game starts);
  - `TeamMember` type and the `team` field are added to the exact request guard.
- `contracts`: documents `team` in `README.md`; `request.stance.json` now carries a Mira + Blaze roster.
- `apps/web/src/ui`: `Drawer` puts the close button before the title and gives it a `title` tooltip.

## v3 · Dynamic branching events & Live URL Audit

Every run used to face the same 10 decision days. Rules `v4` (now the default for new games) keeps D1 positioning and D7 pricing as fixed anchors and draws the other 8 decision days from a pool of 24 event cards, so a different team or a different strategy tells a different story. Blaze also became a real tool agent: paste a website into ASI:One and it fetches the live page before it answers.

### Highlights

- **24-card event pool.** The 8 classic events stay as the baseline. 9 staff-specific events (for example *Ad account banned* for the growth hire, *DDoS at 3 a.m.* for the SRE, *The intern's weekend hit* on Hacker News) can only appear while that role is on the team. 7 business-state events (for example *Micro VC knocks* at $1,500 MRR, *Rush freelance gig* when cash runs low, *Team burnout* when morale sags) unlock from live metrics.
- **Fair, deterministic draws.** Each dynamic day draws from cards that have not appeared this run, fit the stage window (no acquisition offers on D4) and meet their conditions. Staff-specific and business-state cards weigh more than classic ones. The draw uses its own seed-and-day stream, so the same seed and action log replay identically in the browser, in tests and in the leaderboard's Cloudflare Pages Functions. The daily market noise is unchanged from `v3`.
- **Decision cards know where they came from.** The decision view now carries `category` (`core`, `role` or `state`) and `triggerRole`, so the UI can badge a card as a staff-specific event or a business-state branch.
- **Live URL audit.** `POST /api/inspect-url` fetches a public homepage behind strict SSRF guards and returns the title, H1, CTAs, pricing hints and a 450-character site brief. On ASI:One, Blaze quotes the real page in a conversion audit, opens with a `[Live Fetch Verified · domain · HTTP status · ms]` receipt, and ends every reply with a link into an Indie Corp sandbox run.
- **Your real website in the game.** The idea can carry an optional `siteBrief`, so staff can roast the player's actual headline, CTA and pricing in interviews, stances, assets and chats. The frontend core exposes `inspectUrl()` for the UI to call.

### Balance

The `v4` batch simulation passes the same acceptance gates as `v3` for the default Mira + Blaze team: random play reaches A or better in 11.4% of games, sensible play in 71.7%, and an expert player in 100%, with bankruptcy at 1% or less. Teams without a growth hire already fail those gates under `v3`. Under `v4` their median final MRR for sensible play ranges from on par with `v3` (Atlas + Juno) to about 25% lower (Forge + Mira).

### Changes

- `packages/engine`:
  - new `Rules = 'v4'` with the 16 new event cards, stage windows, conditions and weights;
  - event shocks now follow the competitor raid and scaling crisis cards;
  - new `previewDecision()`;
  - new `test/v4.test.ts` covering diversity, no repeats, windows, determinism, balance and the unchanged `v1`–`v3` behavior.
- `apps/web/src/i18n/content`: all 16 new events in Chinese, English, Japanese and Korean, plus the site audit error messages.
- `apps/web/src/core`:
  - new games default to `v4`;
  - the prefetch now uses the engine's preview and discards a prefetch when the event that is actually drawn differs;
  - `Idea.siteBrief` and `Idea.siteUrl` are new optional fields, and only `siteBrief` is sent to the orchestrator;
  - new `inspectUrl()` with typed error codes.
- `apps/web/functions`: the leaderboard accepts and replays both `v3` and `v4` runs.

## v2 · Merry Shipmas feedback release (2026-12-15)

Merry Shipmas release numbering: `v1` was the first public launch, and this `v2` ships both suggestions from fellow builder `@duc-108`. The sections after this one are the internal build milestones v1–v5.1.

Feedback from `@duc-108`:

1. The game showed *refused to connect* inside the Merry Shipmas feedback frame and had to be opened in a new tab.
2. After a call, the impact only became clear once the asset was generated, so decisions felt disconnected. Show a one-line consequence right away.

### Highlights

- **Playable inside the Merry Shipmas feedback frame.** The production CSP now sends `frame-ancestors 'self' https://app.merryshipmas.com https://merryshipmas.com` instead of `'none'`, and `X-Frame-Options: DENY` is gone, so reviewers can play without leaving the feedback page. Every other site still cannot frame the game.
- **Instant decision receipt.** The moment a call is made, on a decision day or a crisis day (negotiated layoffs once the employee is picked), the core layer exposes `lastDecisionOutcome` with the real engine deltas:
  - cash, MRR, reputation and morale;
  - per-employee mood changes;
  - the lasting effects the choice just started (acquisition, churn, reputation target) with the last day they apply;
  - who was laid off;
  - whether an asset is being generated.

  It is the difference between the engine state before and after the same action, so nothing is estimated. It never enters the save file or the action log, and it does not affect replays or leaderboard verification. The UI layer reads it to show the receipt line.

### Changes

- `apps/web/public/_headers`: `frame-ancestors` allows the page itself and the Merry Shipmas feedback frame only; `X-Frame-Options` removed. Every other security header and the `/assets/*` cache rule are unchanged.
- `apps/web/src/core/game/outcome.ts`, `apps/web/src/core/game/controller.ts`: new `DecisionOutcome` type and `GameSnapshot.lastDecisionOutcome`. It stays until the UI calls `dismissDecisionOutcome()` or the next decision card opens, and it is `null` after loading a save or starting a new game. New tests cover a fixed decision, a crisis decision with a negotiated layoff, and clearing.

## v5.1

面向黑客松评审与公网上线的临门冲奖打磨与基础设施预置：完成 Merry Shipmas 平台 `indie-corp` 槽位与 `fetch-hired` 赛道登记、远端 Cloudflare D1 建库建表与真实 `database_id` 写入、首页前 60 秒实时在线活数据条、可选 `VITE_BLAZE_ASI1_HANDLE` 三处 ASI:One 直达入口，以及英文评委版双语 README。

### 可演示亮点

- **首页前 60 秒实时活数据行**：副标题下方挂载即拉取 `/api/market`，以黑字账本风格单行展示在线 uAgent 数、累计雇佣次数与外部开发者 Agent 数（为 0 时自动精简两段），固定预留高度零位移，390px 窄屏新访客 4 个预设全部保持首屏可见。
- **ASI:One 赛道导流预置**：支持构建期可选环境变量 `VITE_BLAZE_ASI1_HANDLE`（严格正则防注入），配置后自动在首页、Blaze 员工详情抽屉与结局页展示直达 `https://asi1.ai/ai/<handle>` 聊天入口，未配置时零节点渲染。
- **双语评委文档与远端 D1 就绪**：根 `README.md` 升级为英文为主的双语架构文档（含 Mermaid 架构图与 10 个官方 uAgent 真实确定性 Agentverse 地址表）；`apps/web/wrangler.toml` 绑定真实远端 Cloudflare D1 `indiecorp-leaderboard` 数据库（`8a042c84-75e6-4e4d-b3db-04129bd84a1c`）。

## v5

性能基准、PRD 8.2 决策预取、四语日韩全站润色、纯键盘无障碍打磨与独立双轮 Sweep 扫雷全量清零（0 P0 / 0 P1 / 0 P2）；本地离线全栈已封箱，公网实测与正式参赛提交等待 G1~G4 人工放行。

### 可演示亮点

- **PRD 8.2 下一固定决策日立场预取**：固定决策日拍板关闭后后台静默预取下一固定决策日的官方倡议者立场，命中后秒出且零重复请求；中途发生雇佣、解雇、离职、失联、语言切换或读档时自动作废重发，绝不写入操作日志或污染 `hireCount`。
- **首屏与立场延迟实测就绪**：新增 `services/agents/scripts/bench_stances.py` 30 轮并发立场压测脚本（本地框架开销 P50 2ms / P90 3ms；仿真延迟 150~450ms 实测 264/385ms、75/75 零串流零失败），并补充 `services/agents/G2.md` §10 公网回填流程；桌面 1440×900 禁用缓存冷加载实测 LCP 中位数 128ms（10Mbps/40ms 节流 476ms），大幅优于 2.5s 目标。
- **日韩双语深度润色与四语 404**：界面与游戏内容双命名空间统一日文（`日給` / `採用` / `エージェント` / `ゲーム`）与韩文（`일급` / `인재 마켓` / `에이전트` / `게임` 及固定敬称 `님` 助词）全站术语，新增四语 `NotFoundScreen` 并落锁 `v1~v5` 版本号防泄漏守卫测试。
- **纯键盘通关与无障碍达标**：25 页面/弹层 × 双视口 × 四语（200/200 格）DOM 无障碍与 CDP AXTree 审计 0 违规；1440 与 390 全程纯键盘通关（决策卡首次方向键即选中并自动滚入视口、两步协商裁员自动滚出全员名单、行内按钮 Enter 不误拍板、失联位操作回焦、离线外部卡改高对比灰底虚线框）。
- **独立双轮 Sweep 扫雷 15/15 清零**：Round 1 检出 9 P1 + 5 P2（外部私聊入库丢 `external`、战报卡印章字母贴顶、决策卡键盘首次空按与滚出视口、挂牌页错写 5 项必填、Rex 文案带 `v3`、390 榜单名次竖排、账本漏判 `structureIncomplete`、榜单切换缺 `scrollbar-gutter` 横跳 15px、暂停主舞台文案矛盾等）外加 1 项续玩非决策日外部地址防溢出补修，全部过审后经全新 Sweep Round 2 实机录屏拆帧 15/15 复验清零（0 P0 / 0 P1 / 0 P2，0 白屏帧、0 console/pageerror、0 横向溢出）。
- **Advisor (d) 终审安全加固**：修复编排服务出站响应体与入站 POST 请求体无限字节/慢滴流 DoS 风险（`outbound.py` 流式仅取状态码加 10 秒总时限 + 纯 ASGI 64KB 请求体上限），补齐 `.dockerignore` 与首页静态 OG 卡片（`/r/:id` 自动剥离去重，12 项标签零重复）。

### 内容

- 性能、预取与内容对齐（`services/agents/scripts/bench_stances.py`、`services/agents/G2.md`、`apps/web/src/core/game/{prefetch,agentFlows}.ts`、`apps/web/src/core/{vault,export}`、`apps/web/src/i18n/content/{zh,en,ja,ko}.ts`）：落地 30 轮立场基准脚本、PRD 8.2 预取状态机与 7 条隔离单测、外部私聊与旧存档外部声明全链路兜底及四语版本号防泄漏守卫。
- 安全加固与部署准备（`services/agents/indiecorp/{outbound,config,http,main}.py`、`services/agents/.dockerignore`、`apps/web/index.html`、`apps/web/functions/_lib/share.ts`）：落地出站 `http.stream` + `asyncio.timeout(10)`、入站 `BodyLimit` 64KB 拦截、清理 HTML 内部注释与首页/分享页 OG 去重，补齐 14 条安全回归测试。
- 界面打磨与 Sweep 修复（`apps/web/src/screens/**`、`apps/web/src/ui/**`、`apps/web/src/styles/app.css`、`apps/web/src/i18n/ui/**`）：新增 `NotFoundScreen` 与 `assetStatus.ts`、修复 Canvas 战报卡 `textBaseline` 时序（印章竖直偏差 `dy = 0.0px`）、补齐 `scrollbar-gutter: stable`（切 Tab 横移 `0.0px`）、续玩非决策日自动拉取 `/api/market` 并统一前 10 后 4 短地址兜底，166 项 TS 测试与 179 项 pytest 全绿。

## v4

异步全球盈利榜、明星 Agent 雇佣榜、`/r/:id` 社交分享卡片与零依赖原生 Canvas 2D 1200×630 战报卡导出全部落地；Cloudflare Pages + D1 线上部署等待 G3 放行。

### 可演示亮点

- 开放 `/leaderboard` 双 Tab 排行榜：全球盈利榜（按存活天数、最终 MRR、最终现金、提交时间四级排序前 100 名，100 行满载数据数字列右对齐零偏差）与明星 Agent 雇佣榜（内嵌浅色比例条、外部 Verified 徽章与作者域名链接，直接复用 `/api/market` 真实雇佣计数）。
- 服务端防作弊闭环：Cloudflare Pages Functions 直接引入 `@indiecorp/engine` 对提交的种子与操作日志逐项重放，结合与编排服务共用的种子绑定 HMAC 令牌验签、64KB 逐块流式防 OOM、规范化日志去重与 429 不续期的每 IP 每小时 10 次限流，严防伪造与刷榜。
- 真实雇佣统计：编排服务仅在员工于 `stance`/`asset`/`chat`/`resignation` 四类在职请求成功回复后按 `(agent_address, session_id)` 幂等计入 `hireCount`（面试与复盘官不计），人才卡、人才市场抽屉与明星雇佣榜实时同源展示。
- 结局页与 `/r/:id` 分享闭环：可上榜局先在预览弹窗确认全部公开字段再提交并生成 `/r/:id` 分享页（Pages Function 服务端安全转义注入 4 语 `og:*`/`twitter:card` 元信息与对应结局静态图）；本地种子局清晰禁用上榜并说明原因。
- 零依赖原生 Canvas 2D 战报卡导出：结局页一键导出 1200×630 PNG 战报卡（动态读取黑字账本 CSS Token 与 4 语字体栈、复用页面 `toPath` 折线、等待字体就绪、触屏优先调用 `navigator.share`），并由同一渲染管线生成落盘 7 张静态 OG 分享图 `apps/web/public/og/{S,A,B,C,F1,F2,F3}.png`。

### 内容

- 异步榜单与分享后端（`apps/web/functions`、`apps/web/migrations`、`services/agents`）：锁定 `wrangler@4.173.1`，落地 D1 迁移与双索引、`api_session.py` 种子绑定 HMAC、Web Crypto 常量时间验签、`@indiecorp/engine` 锁定 v3 规则与 7 正式结局重放、`hires` 雇佣统计表与 `stats.py`、`/r/[id].ts` 四语 OG 注入及本地 `wrangler pages dev`（8788）与 `8000` 联调实测。
- 核心层与界面（`apps/web/src/core/leaderboard`、`apps/web/src/screens/{leaderboard,share,ending}`、`apps/web/public/og`）：新增 `starAgents` 与无裸令牌泄露的 `eligibility`/`preview`/`submitGame` 接口，落地 `/leaderboard`、`/r/:id`、人才卡 `hireCount`、结局页预览提交弹窗及原生 Canvas 2D 战报卡与 7 张静态 OG 图，155 项 TS 测试与 163 项 pytest 全绿。

## v3

2D 可视化工作室全套 9 种状态、化学反应系统、4 类突发危机、两步协商裁员与人事摊牌戏剧系统全部落地（含可选加分项 N29，零降级）。

### 可演示亮点

- 经营主界面顶部接入 2D 工作室：桌面端固定 280px 高度 2×4 工位地板（入职离职绝不重排），窄屏 390px 宽自动收拢为固定 64px 头像行加 16px 状态角标与上方警报横带位，全状态切换零位移。
- 完整落地全部 9 种工作室状态（5 种必做：工作中、思考中、争论含 SVG 沟道连线与一次性冲突抖动、全屏单呼吸警报、离职滑出；4 种加分：低落、庆祝上跳与里程碑横带、新员工走入上岗、外部失联虚线与实时秒数），均具颜色、图标与文字三重表达并完整支持减弱动效模式。
- 启用团队化学反应（协同加成 1.03 与每日心情 +0.5，冲突每日心情 -1.5 与对立立场拍板 -11），在团队栏、员工详情与人才市场清晰标注协同与冲突组合。
- 4 类突发危机（含每局最多 1 次的大客户来电与产出对应危机日资产）复用非模态决策卡并置顶危机原因条；现金告急选项 C 支持「选定裁员对象再盖章收起」的两步协商裁员流程。
- 人事摊牌系统上线：失败检查先于摊牌、D30 不触发摊牌、同日多人按心情从低到高逐个弹出摊牌对话框；摊牌员工实时写离职信（失败可重试且不阻塞决策），CEO 可选提价留人、调解（每名员工每局 1 次）或放手，全员放手真实触发 F2 结局并补齐全部 7 种结局夹具验证。

### 内容

- 确定性引擎（`packages/engine`）：导出 `currentUltimatum`、`chemistryPairs`、`MOOD` 与 `RULE_FEATURES`，修复负现金免遣散费解雇校验，新增 F2 结局夹具并通过 v1/v2/v3 3×300 局误差为 0 的全量对拍与 PRD 6.10 平衡验收门。
- 编排服务与核心层（`services/agents`、`apps/web/src/core`）：默认规则切至 `v3`，新增结构化防注入 `resignation` 离职信请求与 4 类危机日资产支持及 4 语 `local-sim` 顶格模板，落地 8 固定工位绑定与 9 状态选择器 `studio.ts`，通过 159 项 pytest、124 项 TS 测试与真实 v3 端到端对局验证。
- 界面层（`apps/web/src/screens`）：落地 2D 工作室桌面与窄屏双态组件、`UltimatumDialog` 人事摊牌弹窗、突发危机原因横带与两步协商裁员、`Chemistry` 化学反应与低心情 `< 35` 警告，双视口四语种全量实机核验 0 溢出 0 布局位移。

## v2

开放 Fetch.ai 外部 Agent 挂牌与实时握手验证、人才市场雇佣/解雇与失联降级、完整结局体系与毒舌复盘官。本地全链路已验证；公网外部官方 starter 挂牌复测等 G2 放行后执行。

### 可演示亮点

- 外部开发者可在 `/list-agent` 填入自己的 Agentverse `agent1q...` 地址与公开 HTTPS 端点，现场实时通过 5 步真协议握手（地址校验、去重与防官方冒挂、Chat Protocol 探针、回执与超时检测、正文校验），通过即刻盖上 `Verified Live uAgent` 印章并立即可见于人才市场。
- 开局阵容页与人才市场均支持雇佣外部 Agent，外部身份徽章贴在姓名旁，展示作者署名、仅显示域名的 `nofollow` 链接及三态在线状态；雇佣前弹出数据去向隐私确认框，且所有外部文本严格与官方提示词隔离。
- 外部 Agent 断线后 25 秒内自动判为失联而不卡死日历与数值；团队栏展示失联状态与等待秒数，决策卡失联位原地提供「重试一次」与「跳过」且高度零抖动；重连恢复自动写入操作日志，重放结果一致。
- 新增完整解雇机制（3 倍日费率遣散费、全员心情 -8）：最后 1 名在线员工禁止解雇并说明原因；最后 1 名失联外部员工可先选补招再一并免费解雇，确保团队永不为 0 人。
- 结局页支持 7 种等级章与 6 种 v2 结局复现（S / A / B / C / F1 / F3，F2 随 v3 人事摊牌启用），完整展示全部雇佣/解雇/离职变动与 7 章 Markdown 复盘包；独立毒舌复盘官 `Roast` 异步生成评价并原位填入，不阻挡任何按钮。

### 内容

- 确定性引擎（`packages/engine`）：`rules: 'v2'` 打开解雇遣散费与心情惩罚、失联数值隔离、最后 1 名失联外部员工免费原子补招、外部员工按岗位模板继承数值防日志伪造，补齐 6 份结局夹具并通过 3×300 局 v1→v2 重放误差为 0 的回归验证。
- 编排服务（`services/agents`）：5 步握手 SSE 事件流（契约 4）、`uagents_core` bech32 校验与防官方冒挂、公网 HTTPS 固定 IP 加 SNI 隔离且禁用重定向与系统代理、10 分钟全服共享在线缓存与后台去重 Ping、10 秒内令牌下架管理接口、外部请求按地址串行排队与 1,200 字符截断、独立 `RoastRequest` 结构化摘要隔离。
- 前端核心层与界面（`apps/web`）：默认规则切至 `v2`，补齐 `ListingFlow` 握手客户端、`Market.refresh()` 与上架自动刷新、`/list-agent` 挂牌页与定高 5 步握手表、外部人才卡与隐私确认框、解雇确认框与补招弹窗、决策卡失联位、7 级结局页与异步复盘官区，4 语种与 390px 窄屏全量实机核验。

## v1

核心循环、9 名官方员工与赛道合规链路。本地全链路已验证；公网部署和真实推理等 G1、G2 放行后做（N18）。

### 可演示亮点

- 输入任意点子，或点 4 个预设之一，2 次点击开局：默认阵容 Mira 加 Blaze，可以先面试候选人。
- 第 1 天 Mira 和 Blaze 就为产品定位争论。每条发言都带 uAgent 地址、推理来源和耗时，地址可点开 Agentverse 资料页验证来源；CEO 不用等发言就能拍板。
- 30 天 5 个阶段、10 个固定关键决策日，每个决策日由执行人写出 1 份针对这个点子的资产（定位、首发帖、定价、差评回复、Landing 首屏、竞品反击），收进公司知识库。
- 每阶段 3 次私聊，答复可以收入知识库；打完 30 天导出一份 6 章的 Markdown 创业复盘包。
- 同一种子加同一操作日志重放结果完全一致；刷新页面可以继续上局。
- 编排服务挂掉也能玩：本地种子开局，所有 AI 位置诚实显示「发言未送达」，结局页标明不可上榜，页面不出现任何非 uAgent 生成的员工文字。

### 内容

- 确定性引擎（`packages/engine`）：PRD 6.1~6.5、6.7、6.8 的数值模型和 v1 结局，与 Python 参考模拟器 300 局对拍一致；批量模拟脚本通过 6.10 的验收门。
- 编排服务（`services/agents`）：10 个官方 uAgent 与编排身份跑在同一个事件循环里，统一走 Agent Chat Protocol；
  对局会话、单局 120 次上限、每 IP 每小时 6 局；ASI:One 推理、Cloudflare Workers AI 兜底和每日预算；
  SSE 事件流支持 `Last-Event-ID` 补发；`/api/health`、`/api/market`。
- 网页（`apps/web`）：首页、开局阵容与面试、经营主界面（30 格日历账本条、指标条、30 天曲线）、决策卡、人才市场、私聊、知识库、员工详情、v1 结局页；
  中、英、日、韩 4 语种，390 像素宽的单列布局。
- 合规与运维：容器启动文件与 Railway 配置、全部环境变量说明、Pages 安全响应头、构建产物密钥扫描、`/u.js` 占位（等 G1 片段）。
- 本地自测：本地模拟推理与故障注入；`scripts/e2e-local.ts` 不开浏览器打完一局。
