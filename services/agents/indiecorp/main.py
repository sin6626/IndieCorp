"""编排服务入口：`uv run python -m indiecorp.main`。

单一事件循环（TS 3.2 第 4 条）：循环启动后先构造 11 个身份和 Bureau，再起 FastAPI；Bureau 跑在主任务里。
配置不允许启动时打印原因并以 2 退出；收到 SIGTERM 后有序关停并以 0 退出。
"""

import asyncio
import os
import signal
import sys
from pathlib import Path

import uvicorn
from fastapi import FastAPI

from indiecorp.bureau import Services, build_services
from indiecorp.config import ConfigError, Settings, load_settings
from indiecorp.local_isolation import isolate_if_local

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


def create_app(services: Services) -> FastAPI:
    """公网唯一端口。接口从 N08 起挂在这里。"""
    app = FastAPI()
    app.state.services = services
    return app


async def serve(settings: Settings) -> None:
    install_noop_signal_handlers()
    services = build_services(settings)
    server = uvicorn.Server(uvicorn.Config(create_app(services), host=settings.api_host, port=settings.api_port, log_level='warning', lifespan='off'))
    api = asyncio.create_task(server.serve())
    try:
        # Bureau 的 run_async 收尾时会取消循环里的其他任务，所以它跑在主任务里（N02 架构发现第 4 条）。
        await services.bureau.run_async()
        await asyncio.gather(api, return_exceptions=True)
    finally:
        await services.aclose()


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
