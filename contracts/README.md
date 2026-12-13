# contracts

编排服务（`services/agents`，Python）和网页（`apps/web`，TypeScript）共用的接口约定。`contracts/fixtures/*.json` 里的样例由 pytest 和 `node --test` 两端解析，两边的类型定义都必须能读进全部样例。

## 接口基址

- 编排服务的接口都在 `/api/*` 下。网页用 `VITE_API_BASE` 指定编排服务地址：开发期留空，Vite 把 `/api` 代理到 `http://127.0.0.1:8000`；生产指向编排服务的公网地址。
- 榜单接口在 Cloudflare Pages 的相对路径 `/api/leaderboard`，不拼 `VITE_API_BASE`。
