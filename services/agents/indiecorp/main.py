"""编排服务入口：`uv run python -m indiecorp.main`。

N06 先实现启动守卫：配置不允许启动时打印原因并以 2 退出。FastAPI 与 Bureau 在 N07 接到这里。
"""

import sys

from indiecorp.config import ConfigError, load_settings


def main() -> int:
    try:
        settings = load_settings()
    except ConfigError as error:
        print(f'拒绝启动：{error}', file=sys.stderr)
        return 2
    print(f'配置检查通过：INDICORP_ENV={settings.env}，INDICORP_AGENT_INBOUND={settings.agent_inbound}。服务本体在 N07 接入。')
    return 0


if __name__ == '__main__':
    sys.exit(main())
