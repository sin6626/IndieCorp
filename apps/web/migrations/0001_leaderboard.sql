-- 全球盈利排行榜（PRD 14.1、14.4）。只存公开内容、去重哈希和 IP 的带密钥哈希，不存原始 IP 和操作日志。
CREATE TABLE submissions (
  -- 不可猜的随机 id，也是分享链接 /r/<id>
  id TEXT PRIMARY KEY,
  -- 每个对局会话最多 1 条
  session_id TEXT NOT NULL UNIQUE,
  -- SHA-256(种子 + 规范化操作日志)，同一局重复提交只记 1 次
  game_hash TEXT NOT NULL UNIQUE,
  ip_hash TEXT NOT NULL,
  -- 署名，留空为 NULL，界面显示「匿名创始人」
  signature TEXT,
  product TEXT NOT NULL,
  rules TEXT NOT NULL,
  ending TEXT NOT NULL,
  survived_days INTEGER NOT NULL,
  mrr REAL NOT NULL,
  cash REAL NOT NULL,
  submitted_ms INTEGER NOT NULL
);

-- 排序：存活天数从多到少 → 终局 MRR 从高到低 → 终局现金从高到低 → 提交时间从早到晚（id 兜底，保证顺序确定）
CREATE INDEX submissions_rank ON submissions (survived_days DESC, mrr DESC, cash DESC, submitted_ms ASC, id ASC);

-- 每 IP 每小时 10 次提交：放行的 POST 记 1 条（被 429 拒绝的不记），一小时前的随写随删
CREATE TABLE submit_attempts (
  ip_hash TEXT NOT NULL,
  at_ms INTEGER NOT NULL
);
-- 限流计数：WHERE ip_hash = ? AND at_ms > ?
CREATE INDEX submit_attempts_ip ON submit_attempts (ip_hash, at_ms);
-- 过期清理：WHERE at_ms <= ?
CREATE INDEX submit_attempts_at ON submit_attempts (at_ms);
