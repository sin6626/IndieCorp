# services/agents

Indie Corp 的编排服务和 10 个官方 uAgent。当前是 N02 的状态，只有脚手架、锁定的种子和两个 spike 脚本。服务入口 `main.py` 由 N07 交付。

## 安装

本机需要 `uv` 和 Python 3.12：

```bash
brew install uv
uv python install 3.12
cd services/agents
uv sync
```

`uv.lock` 锁定的主要版本：Python 3.12.16、`uagents` 0.26.1、`uagents-core` 0.4.12、`fastapi` 0.168.0、`uvicorn` 0.56.0、`httpx` 0.28.1。

## 种子与地址

种子决定 `agent1q...` 地址。换种子就是换地址，ASI:One 要重新索引 8~24 小时，所以种子在 2026-12-13 锁定，截稿前不更换。

```bash
uv run python scripts/lock_seeds.py
```

脚本为 11 个身份各生成一个 `secrets.token_hex(24)` 种子，追加到 `services/agents/.env`，并把文件权限设为 `0600`。`.env` 被 git 忽略。`.env` 里已有 `AGENT_SEED_*` 时，脚本拒绝覆盖并以 1 退出。

`.env` 只存在于本机。按 [G2.md](G2.md) 第 2 步把 11 个种子同时存进 Sin 的密码管理器和部署平台的环境变量（R20）。

已锁定的地址（公开信息，资料页为 `https://agentverse.ai/agents/details/<地址>/profile`）：

| 身份 | 地址 |
| --- | --- |
| `atlas` | `agent1qv0ewy2xc7y096p6f2d7e8ymduwk8v29gvkrfagv8z9jj4xa82u2kwrxv95` |
| `mira` | `agent1qv2cxfl3r772kxh64javs4t3vgc4dcx2kdf9am0ry05c8f7y35m7zqp0qzf` |
| `blaze` | `agent1q26uuhpagehpw52nvu5wjalhlapewu9tfpmrrh3qeumly8nd90ppkcna55p` |
| `juno` | `agent1qwt5cyltxv8rx8lkedhdw3qa3c8umetrs4sesw4pxr0eyec04j34v6wc6sd` |
| `lex` | `agent1qgza8d5w50c65su3j9luk89dq63ppn43g4vn3e4ndm900pq6ntzev9e288e` |
| `pip` | `agent1q0skqkuhsajpxzyn6wexv5glzg9rdd8gg22gjj9q8nu3mpn2h9vqxxp4ydp` |
| `rex` | `agent1qdh904f2dc0jasp8dm98u8zslpqxgragccql83jj0enzs3kpkjvg2fv902f` |
| `nova` | `agent1q03hafv69m8c0n939vmatg6w8qh22a0w0sgafxf20xqp2cgv64kjke6jyf3` |
| `forge` | `agent1qve92yt8ldqu2sylqse5kng5c7ndtgcjykeyh8z4899tc9yd803x2eulcux` |
| `roast` | `agent1qgxyw9qu03fhs53jwcrsh5wmec9drh5y5udec5jeahph7zsczfcqufhktts` |
| `orchestrator` | `agent1qfa3gvrdk8rep0qclrlj6lctak4ttdkt5tk9k4pea437v7z7cn9z250ryc5` |

## 运行模式与端口

| 变量 | 本地默认 | 生产 | 作用 |
| --- | --- | --- | --- |
| `INDICORP_ENV` | `development` | `production` | 只有 `development` 允许本地隔离和开发变量 |
| `INDICORP_AGENT_INBOUND` | `none` | `mailbox` | `none` 时不连 Fetch.ai 链和 Agentverse |
| `INDICORP_BUREAU_PORT` | `8011` | `8011` | `Bureau` 的 ASGI 端口 |

- 本地隔离：同时满足 `INDICORP_ENV=development` 和 `INDICORP_AGENT_INBOUND=none` 时，`indiecorp.local_isolation` 替换 `uagents` 的 4 处联网行为，原因见下文「架构发现」第 1、2 条；第 4 处是 `include(protocol, publish_manifest=True)` 当场向 Almanac API 发布协议清单。替换前逐项检查这 4 处接口是否存在，任何一处不存在就抛出 `RuntimeError`，不会静默失效。`mailbox` 模式不做任何替换。
- FastAPI：本地 `8000`，生产用平台注入的 `$PORT`，这是唯一的公网端口。
- `Bureau`：本地默认 `8011`。本机的 `8001` 被另一个参赛项目 ShipRoast 的常驻进程占用，所以不用 `8001`。生产容器内 `Bureau` 同样监听 `8011`，平台不为它配置路由。容器内没有端口冲突，需要时可以用 `INDICORP_BUREAU_PORT` 改回 `8001`。
- 待同步：`TechStack.md` 3.2、3.5 和 `TASKS.md` 0.4 仍写 `8001`，由总控在 N02 审查通过后统一改。

## 本地 spike

零密钥，不读 `.env`，全部用一次性种子：

```bash
uv run python scripts/spike_local.py
```

脚本先检查 `8000`、`8011`、`8102` 是否空闲，被占用时以 1 退出。端口可以用 `--api-port`、`--bureau-port`、`--probe-port` 改。

2026-12-13 在本机（macOS、Apple Silicon）的实测结果，4 项全部通过：

| 项 | 结果 |
| --- | --- |
| 1. 11 个 Agent 加 FastAPI 在同一事件循环冷启动 | 子进程启动到就绪 243 ms，其中 `main()` 之后 38 ms；RSS 88.5 MB；没有非本机 TCP 连接 |
| 2. 同进程往返 3 次（编排身份到 Blaze） | 回执和回复都在 0.2~0.7 ms |
| 3. 跨进程 HTTP 往返（`RulesBasedResolver` 指向 `127.0.0.1:8011/submit`） | 回执 11.2 ms，回复 13.3 ms |
| 4. `SIGTERM` 后退出 | 0.26 s，退出码 0；3 个端口全部释放 |

这些数字只代表本地隔离模式。没有隔离时，同一台机器的冷启动是 56.8 秒，原因见下一节。

## 架构发现（N07、N17 必须照做）

1. **构造 Agent 会阻塞事件循环约 2 秒。** `uagents` 0.26.1 的 `Agent.__init__` 无条件调用 `get_almanac_contract`，默认注册策略还会查注册费。两者都同步走 gRPC 访问 Fetch.ai 主网，每个 Agent 1.7~2.3 秒，`Bureau.__init__` 也会查一次。生产的 11 个身份要串行构造约 20~25 秒。
   - 构造必须在 uvicorn 开始服务之前完成。构造期间事件循环被占住，先起 uvicorn 也响应不了请求。
   - 部署平台的健康检查要为首次探测留足余量：Railway 的 `healthcheckTimeout`、Fly.io 的 `grace_period` 都设为不低于 60 秒。
2. **启动和关停都会报在线状态。** `run_startup_tasks` 先 `await _update_agent_status(active=True)`，再执行 `on_event("startup")`。Almanac API 连不上时，它指数退避约 32.7 秒才放弃。关停时 `Bureau` 逐个调用 `_update_agent_status(active=False)`，整个关停受 `Bureau(shutdown_timeout=...)` 约束，默认 60 秒。生产要把 `shutdown_timeout` 设到 8 秒以内，否则网络慢时会超过 10 秒的 `SIGTERM` 预算。生产的关停耗时要在 G2 之后实测。
3. **两个 uvicorn 共用 `SIGTERM`。** `Bureau` 内部的 ASGI 服务也是 `uvicorn.Server`。`uvicorn` 0.56 在 `serve()` 返回后会对捕获的信号调用 `signal.raise_signal`。进程启动时要先给 `SIGTERM` 和 `SIGINT` 装空处理器，否则默认处理器会在 `Bureau` 收尾前直接杀掉进程。
4. **`Bureau.run_async()` 收尾时会取消循环里的其他全部任务。** 所以 `Bureau` 跑在主任务里，FastAPI 作为子任务，FastAPI 设 `lifespan="off"`。不要再给主任务加取消回调，那会让关停抛 `CancelledError` 并以 1 退出。
5. **`Bureau` 的 ASGI 服务固定绑定 `0.0.0.0`。** 不能改成只绑 `127.0.0.1`，所以生产只能靠平台不配路由来保证它不对外。
6. **`handle_messages_concurrently` 默认是 `False`。** 11 个身份都要显式设为 `True`，否则同一个 Agent 的第二条消息连同回执一起排在第一条推理之后。

## 真实链路 spike

需要 G1 的密钥。先填好 `.env`，再按 [G2.md](G2.md) 的顺序运行：

```bash
uv run python scripts/spike_real.py --dry-run              # 打印测量计划和缺少的变量，不联网，以 0 退出
uv run python scripts/spike_real.py                        # ASI:One 与 Cloudflare 推理实测
uv run python scripts/spike_real.py --register --mailbox   # 加上 11 个身份的无头注册和 Mailbox 往返
```

结果写到仓库根的 `.workflow/sweep/spike-real/report.json`（被 git 忽略），用来回填 `PRD.md` 第 21 章。缺少变量时脚本列出缺少的变量并以 1 退出。

`--mailbox` 用正式种子开 Mailbox。线上已有服务用这组种子运行时不要跑它（R20）。
