"""编排服务入口：`uv run python -m indiecorp.main`。

单一事件循环（TS 3.2 第 4 条）：循环启动后先构造 11 个身份和 Bureau，再起 FastAPI；Bureau 跑在主任务里。
配置不允许启动时打印原因并以 2 退出；收到 SIGTERM 后有序关停并以 0 退出。
"""

import asyncio
import logging
import os
import signal
import sys
from pathlib import Path

import uvicorn
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from indiecorp import api_admin, api_health, api_inspect, api_listings, api_market, api_requests, api_session
from indiecorp.api_requests import BadRequest
from indiecorp.api_session import SessionError
from indiecorp.bureau import build_services, official_addresses
from indiecorp.config import ConfigError, Settings, load_settings
from indiecorp.db import AuditHandler, Database, SqliteCounterStore
from indiecorp.http import AccessLog, AppContext, BodyLimit
from indiecorp.limits import LimitExceeded, Limits
from indiecorp.local_isolation import isolate_if_local
from indiecorp.site_inspect import InspectError

ENV_PATH = Path(__file__).resolve().parents[1] / '.env'


def load_dotenv(path: Path = ENV_PATH) -> None:
    """把 .env 里的变量补进环境变量；已经设置的变量不覆盖。"""
    if not path.exists():
        return
    for line in path.read_text().splitlines():
        key, sep, value = line.partition('=')
        if sep and not line.lstrip().startswith('#'):
            os.environ.setdefault(key.strip(), value.strip())


def install_noop_signal_handlers() -> None:
    """Bureau 和 FastAPI 各有一个 uvicorn.Server，退出后都会对捕获的信号调用 signal.raise_signal。

    先装空处理器，信号最后落到这里而不是默认处理器，Bureau 才能走完有序关停（N02 架构发现第 3 条）。
    """
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: None)


def create_app(ctx: AppContext) -> FastAPI:
    """公网唯一端口：CORS 白名单、请求体上限、稳定错误码和全部 /api 路由。"""
    app = FastAPI(title='Indie Corp orchestrator', docs_url=None, redoc_url=None, openapi_url=None)
    # 后加的在外层：访问日志 → CORS → 请求体上限 → 路由。413 也带 CORS 头、也记访问日志。
    app.add_middleware(BodyLimit)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(ctx.settings.web_origins),
        allow_methods=['GET', 'POST'],
        allow_headers=['content-type', 'last-event-id'],
    )
    app.add_middleware(AccessLog)

    @app.exception_handler(LimitExceeded)
    async def limit_exceeded(_request: Request, error: LimitExceeded) -> JSONResponse:
        return JSONResponse({'error': error.code}, status_code=429)

    @app.exception_handler(SessionError)
    async def session_error(_request: Request, error: SessionError) -> JSONResponse:
        return JSONResponse({'error': error.code}, status_code=401)

    @app.exception_handler(BadRequest)
    async def bad_request(_request: Request, error: BadRequest) -> JSONResponse:
        return JSONResponse({'error': error.code}, status_code=400)

    @app.exception_handler(InspectError)
    async def inspect_failed(_request: Request, error: InspectError) -> JSONResponse:
        return JSONResponse({'error': error.code}, status_code=400 if error.code == 'invalid_url' else 422)

    @app.exception_handler(RequestValidationError)
    async def invalid_body(_request: Request, _error: RequestValidationError) -> JSONResponse:
        return JSONResponse({'error': 'bad_request'}, status_code=400)

    for module in (api_session, api_requests, api_listings, api_health, api_market, api_admin, api_inspect):
        app.include_router(module.router(ctx))
    return app


async def serve(settings: Settings) -> None:
    install_noop_signal_handlers()
    db = Database(settings.db_path)
    audit = AuditHandler(db)
    logging.getLogger('indiecorp.audit').addHandler(audit)
    services = build_services(settings, store=SqliteCounterStore(db))
    ctx = AppContext(settings, db, Limits(db), services.inference, official_addresses(settings), services.orchestrator)
    server = uvicorn.Server(uvicorn.Config(create_app(ctx), host=settings.api_host, port=settings.api_port, log_level='warning', access_log=False, lifespan='off'))
    api = asyncio.create_task(server.serve())
    try:
        # Bureau 的 run_async 收尾时会取消循环里的其他任务，所以它跑在主任务里（N02 架构发现第 4 条）。
        await services.bureau.run_async()
        await asyncio.gather(api, return_exceptions=True)
    finally:
        await services.aclose()
        logging.getLogger('indiecorp.audit').removeHandler(audit)
        db.close()


def main() -> int:
    load_dotenv()
    try:
        settings = load_settings()
        isolate_if_local()
        asyncio.run(serve(settings))
    except ConfigError as error:
        print(f'拒绝启动：{error}', file=sys.stderr)
        return 2
    return 0


if __name__ == '__main__':
    sys.exit(main())
