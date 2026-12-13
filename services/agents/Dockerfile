# Indie Corp 编排服务与 10 个官方 uAgent（TS 3.2、3.7）。在 services/agents 目录构建。
# 本机磁盘紧张，不在本机构建镜像；镜像构建在 G2 部署时由平台验证。
FROM python:3.12-slim

COPY --from=ghcr.io/astral-sh/uv:0.13.13 /uv /bin/uv

WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    PYTHONUNBUFFERED=1 \
    PATH=/app/.venv/bin:$PATH

# 先装依赖再拷代码，改代码不重装依赖。只拷需要的文件：.env、数据库和测试不进镜像。
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY indiecorp ./indiecorp
RUN uv sync --frozen --no-dev

# 生产配置。密钥、种子、INDICORP_SESSION_SECRET、INDICORP_WEB_ORIGINS 在平台变量里填（见 .env.example）。
# 公网只有平台注入的 $PORT（FastAPI）；Bureau 只在容器内监听 8001，平台不配路由，所以不写 EXPOSE。
# SQLite 放在挂载到 /data 的持久卷上。
ENV INDICORP_ENV=production \
    INDICORP_AGENT_INBOUND=mailbox \
    INDICORP_BUREAU_PORT=8001 \
    INDICORP_DB_PATH=/data/indiecorp.sqlite3

# 同一个进程、同一个事件循环里起 FastAPI 和 Bureau（N07）；本机验收用同一条命令：python -m indiecorp.main
CMD ["python", "-m", "indiecorp.main"]
