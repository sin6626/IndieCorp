"""PRD 第 21 章全部待实测数字的唯一定义处（R1），以及从环境变量读取的运行配置。

回填 spike 实测结果只改本文件。
"""

import os
import secrets
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path

from indiecorp import IDENTITIES, ORCHESTRATOR, seed_env_key

# --- PRD 第 21 章：待 spike 实测回填的数字（括号内为 PRD 正文位置） ---

AGENT_SLA_SECONDS = 15.0  # 官方 uAgent 回复时限（8.1、17.3），赛道硬要求 20 秒内，只能调低
LLM_TIMEOUT_SECONDS = 12.0  # 推理调用超时（8.1、8.4），排队时间计入
OFFICIAL_WAIT_SECONDS = 20.0  # 编排服务等待官方 uAgent（8.3）
EXTERNAL_WAIT_SECONDS = 25.0  # 编排服务等待外部 uAgent（8.3、11.4）
HANDSHAKE_ACK_SECONDS = 10.0  # 握手回执等待（11.2、11.3、11.4）
FIRST_STANCE_P50_SECONDS = 8.0  # 第 1 条立场延迟目标（16）
FIRST_STANCE_P90_SECONDS = 15.0
MAX_OUTPUT_TOKENS = {  # 最大输出 token（8.3）
    'stance': 200,
    'chat': 300,
    'interview': 300,
    'resignation': 200,
    'asset': 600,
    'roast': 800,
    'audit': 500,  # ASI:One 直连用户贴网址时的转化率体检：3 个漏洞加 3 个实验（v3-M1）
}
SESSION_REQUEST_LIMIT = 120  # 单局请求上限（8.2）
IP_REQUESTS_PER_HOUR = 300  # 每 IP uAgent 请求速率（8.2）
ASI1_DAILY_LIMIT = 4000  # ASI:One 全局每日请求上限（8.2）
CLOUDFLARE_DAILY_LIMIT = 2000  # Cloudflare 全局每日请求上限（8.2）
INFERENCE_CONCURRENCY = 8  # 全局推理并发（8.2）
DIRECT_USER_MESSAGES_PER_HOUR = 20  # 每个 ASI:One 直连用户的请求速率（8.1）
INBOUND_MAX_BYTES = 16 * 1024  # 入站消息字节上限（8.5）
OUTBOUND_TOTAL_SECONDS = 10.0  # 投递一个外部端点的总时限：DNS 解析、连接、发送、等响应头合计；响应体不读
API_BODY_MAX_BYTES = 64 * 1024  # 公网 HTTP 请求体上限；最大的合法请求是复盘摘要，不到 16 KB
EXTERNAL_DISTINGUISHES_CONCURRENT: bool | None = None  # 外部 Agent 能否区分并发请求（8.5），待测；不能区分时编排服务串行排队
# 第 21 章另两项不是数字：多个 uAgent 共用进程时的 Mailbox 注册方式记在 services/agents/README.md，
# asi1-mini 的日韩质量由 Sin 抽看后记进 PRD 第 13 章。

# --- 对局会话与限额（PRD 8.2、14.4，TS 3.6） ---

IP_SESSIONS_PER_HOUR = 6  # 每个 IP 每小时最多签发的对局会话数
IP_LISTINGS_PER_HOUR = 3  # 每个 IP 每小时最多提交的外部 Agent 挂牌数（TS 3.6）
IP_INSPECTS_PER_HOUR = 20  # 每个 IP 每小时最多调用的 POST /api/inspect-url 次数（v3-M1）

# --- 网站抓取（v3-M1，site_inspect.py） ---

SITE_INSPECT_TIMEOUT_SECONDS = 5.0  # 一次抓取的总时限：DNS、连接、跳转和读取合计
SITE_INSPECT_MAX_BYTES = 128 * 1024  # 正文最多读这么多就断开
SITE_INSPECT_MAX_REDIRECTS = 2
DIRECT_AUDIT_FETCH_SECONDS = 4.5  # ASI:One 直连回复里的抓取时限：15 秒 SLA 里给 asi1-mini 留 10 秒以上
SANDBOX_URL = 'https://indiecorp.pages.dev/'  # Blaze 直连回复末尾的一键沙盘入口
HANDSHAKE_RESOLVE_SECONDS = 10.0  # 挂牌握手第 3 步解析地址的时限
EXTERNAL_STATUS_TTL_SECONDS = 10 * 60  # 人才市场里外部 Agent 在线状态的全服缓存时长（11.3）
MARKET_CACHE_SECONDS = 5.0  # 人才市场响应缓存，下架后不超过这么久就看不到（8.7）
EXTERNAL_TEXT_LIMIT = 1200  # 外部 Agent 单条回复截断长度（8.5）
SESSION_TOKEN_TTL_SECONDS = 3 * 3600  # 会话令牌签发后 3 小时过期

# --- 推理接口（TS 3.4） ---

DEGRADE_SECONDS = 10 * 60  # ASI:One 出错后按 API key 全局走 Cloudflare 的时长（8.4）
ASI1_URL = 'https://api.asi1.ai/v1/chat/completions'
ASI1_STAFF_MODEL = 'asi1-mini'
# 复盘官也用 asi1-mini：生产上 asi1 写 800 token 的复盘会超过 12 秒推理时限，超时还会让全站降级到 Cloudflare 10 分钟。
# asi1-mini 实测 165~347 tok/s，整篇复盘 2~5 秒。
ASI1_ROAST_MODEL = 'asi1-mini'
CLOUDFLARE_URL = 'https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1/chat/completions'
CLOUDFLARE_MODEL = '@cf/google/gemma-4-26b-a4b-it'

# --- 运行配置（TS 3.2、3.5） ---

#: 只在 INDICORP_ENV=development 生效的开发变量；生产设置任何一个都拒绝启动。
DEV_ONLY_VARIABLES = (
    'INDICORP_LOCAL_SIM_INFERENCE',
    'INDICORP_LOCAL_SIM_DELAY_MS',
    'INDICORP_LOCAL_SIM_FAIL',
    'INDICORP_LOCAL_SIM_BAD_JSON',
    'INDICORP_OFFICIAL_AGENTS',
    'INDICORP_ALLOW_PRIVATE_ENDPOINTS',
    'INDICORP_LOCAL_ENDPOINTS',
)


class ConfigError(ValueError):
    """配置不允许启动服务；消息直接打印给运维看。"""


@dataclass(frozen=True)
class LocalSim:
    """本地模拟推理（TS 3.5）。设置任一故障注入变量也会打开本地模拟。"""

    enabled: bool = False
    delay_ms: tuple[int, int] = (0, 0)
    #: 请求类型 -> 第几次请求返回失败说明，同一类型可以写多次
    fail: Mapping[str, frozenset[int]] = field(default_factory=dict)
    bad_json: bool = False


@dataclass(frozen=True)
class Settings:
    env: str = 'development'
    agent_inbound: str = 'none'
    asi1_api_key: str = ''
    cf_account_id: str = ''
    cf_api_token: str = ''
    local_sim: LocalSim = field(default_factory=LocalSim)
    #: FastAPI 是唯一的公网端口：平台注入 $PORT，本机默认 8000
    api_host: str = '127.0.0.1'
    api_port: int = 8000
    #: Bureau 只在容器内或本机监听：容器默认 8001，本机默认 8011（避开同机 ShipRoast 的 8001）
    bureau_port: int = 8011
    #: INDICORP_OFFICIAL_AGENTS=off 时只起编排身份（PRD 8.8）
    official_agents: bool = True
    allow_private_endpoints: bool = False
    #: 本地模式下 uAgent 地址到 /submit 端点的映射，只用来接本机测试 Agent，不查 Almanac
    local_endpoints: Mapping[str, str] = field(default_factory=dict)
    #: 身份 -> AGENT_SEED_*，缺哪个由 bureau.build_services 在启动时报出
    seeds: Mapping[str, str] = field(default_factory=dict)
    #: mailbox 模式下只给这些身份开 Mailbox（INDICORP_MAILBOX_IDENTITIES，逗号分隔）：Agentverse 免费账号最多 8 个 Agent。
    #: 其余身份只在本进程里和编排身份收发。None 表示全部开。
    mailbox_identities: frozenset[str] | None = None
    #: 允许跨域访问的网页来源（INDICORP_WEB_ORIGINS，逗号分隔）
    web_origins: tuple[str, ...] = ()
    #: 部署平台写入真实客户端 IP 的请求头；逗号分隔的多跳取最右一个（平台代理追加的那一个）
    client_ip_header: str = 'x-forwarded-for'
    #: 会话令牌和 IP 哈希的 HMAC 密钥；生产必填，开发缺省时每次启动随机生成
    session_secret: str = field(default_factory=lambda: secrets.token_hex(32))
    #: 下架接口的管理令牌（INDICORP_ADMIN_TOKEN）；生产必填，开发不设时下架接口一律拒绝
    admin_token: str = ''
    db_path: Path = Path(__file__).resolve().parents[1] / 'data' / 'indiecorp.sqlite3'


def _delay(raw: str) -> tuple[int, int]:
    try:
        low, high = (int(part) for part in raw.split(','))
    except ValueError:
        raise ConfigError(f'INDICORP_LOCAL_SIM_DELAY_MS 应写成「最小毫秒,最大毫秒」，收到 {raw!r}') from None
    if not 0 <= low <= high:
        raise ConfigError(f'INDICORP_LOCAL_SIM_DELAY_MS 的区间无效：{raw!r}')
    return low, high


def _fail(raw: str) -> dict[str, frozenset[int]]:
    rules: dict[str, frozenset[int]] = {}
    for item in raw.split(','):
        kind, _, nth = item.strip().partition(':')
        if kind not in MAX_OUTPUT_TOKENS or not nth.isdigit() or int(nth) < 1:
            raise ConfigError(f'INDICORP_LOCAL_SIM_FAIL 应写成「请求类型:第几次」，收到 {item!r}')
        rules[kind] = rules.get(kind, frozenset()) | {int(nth)}
    return rules


def _endpoints(raw: str) -> dict[str, str]:
    endpoints = {}
    for item in filter(None, (part.strip() for part in raw.split(','))):
        address, _, url = item.partition('=')
        if not address.startswith('agent1q') or not url.startswith('http'):
            raise ConfigError(f'INDICORP_LOCAL_ENDPOINTS 应写成「agent1q...=http://127.0.0.1:端口/submit」，收到 {item!r}')
        endpoints[address] = url
    return endpoints


def _mailbox_identities(raw: str) -> frozenset[str] | None:
    names = frozenset(filter(None, (part.strip() for part in raw.split(','))))
    if not names:
        return None
    unknown = sorted(names - set(IDENTITIES))
    if unknown:
        raise ConfigError(f'INDICORP_MAILBOX_IDENTITIES 里有未知身份：{", ".join(unknown)}。可选：{", ".join(IDENTITIES)}')
    if ORCHESTRATOR not in names:
        raise ConfigError('INDICORP_MAILBOX_IDENTITIES 必须包含 orchestrator：外部 uAgent 要通过它的 Mailbox 回复握手和对局请求')
    return names


def _port(environ: Mapping[str, str], name: str, default: int) -> int:
    raw = environ.get(name, '')
    if not raw:
        return default
    if not raw.isdigit() or not 0 < int(raw) < 65536:
        raise ConfigError(f'{name} 不是有效端口：{raw!r}')
    return int(raw)


def load_settings(environ: Mapping[str, str] = os.environ) -> Settings:
    env = environ.get('INDICORP_ENV', 'development')
    if env not in ('development', 'production'):
        raise ConfigError(f'INDICORP_ENV 只能是 development 或 production，收到 {env!r}')
    inbound = environ.get('INDICORP_AGENT_INBOUND', 'none' if env == 'development' else 'mailbox')
    if inbound not in ('none', 'mailbox'):
        raise ConfigError(f'INDICORP_AGENT_INBOUND 只能是 none 或 mailbox，收到 {inbound!r}')

    if env == 'production':
        dev_set = [name for name in DEV_ONLY_VARIABLES if environ.get(name)]
        if dev_set:
            raise ConfigError(f'INDICORP_ENV=production 时不允许设置开发变量：{", ".join(dev_set)}')
        if inbound != 'mailbox':
            raise ConfigError('INDICORP_ENV=production 时 INDICORP_AGENT_INBOUND 必须是 mailbox')

    delay = environ.get('INDICORP_LOCAL_SIM_DELAY_MS', '')
    fail = environ.get('INDICORP_LOCAL_SIM_FAIL', '')
    bad_json = environ.get('INDICORP_LOCAL_SIM_BAD_JSON') == '1'
    official_agents = environ.get('INDICORP_OFFICIAL_AGENTS', 'on')
    if official_agents not in ('on', 'off'):
        raise ConfigError(f'INDICORP_OFFICIAL_AGENTS 只能是 on 或 off，收到 {official_agents!r}')
    production = env == 'production'
    secret = environ.get('INDICORP_SESSION_SECRET', '')
    if production and len(secret) < 32:
        raise ConfigError('INDICORP_ENV=production 时必须设置不少于 32 个字符的 INDICORP_SESSION_SECRET')
    admin_token = environ.get('INDICORP_ADMIN_TOKEN', '')
    if production and len(admin_token) < 32:
        raise ConfigError('INDICORP_ENV=production 时必须设置不少于 32 个字符的 INDICORP_ADMIN_TOKEN')
    return Settings(
        env=env,
        agent_inbound=inbound,
        api_host='0.0.0.0' if production else '127.0.0.1',
        api_port=_port(environ, 'PORT', 8000),
        bureau_port=_port(environ, 'INDICORP_BUREAU_PORT', 8001 if production else 8011),
        official_agents=official_agents == 'on',
        allow_private_endpoints=environ.get('INDICORP_ALLOW_PRIVATE_ENDPOINTS') == '1',
        local_endpoints=_endpoints(environ.get('INDICORP_LOCAL_ENDPOINTS', '')),
        seeds={identity: environ[seed_env_key(identity)] for identity in IDENTITIES if environ.get(seed_env_key(identity))},
        mailbox_identities=_mailbox_identities(environ.get('INDICORP_MAILBOX_IDENTITIES', '')),
        web_origins=tuple(origin.strip() for origin in environ.get('INDICORP_WEB_ORIGINS', '').split(',') if origin.strip()),
        client_ip_header=environ.get('INDICORP_CLIENT_IP_HEADER', 'x-forwarded-for').lower(),
        session_secret=secret or secrets.token_hex(32),
        admin_token=admin_token,
        db_path=Path(environ['INDICORP_DB_PATH']) if environ.get('INDICORP_DB_PATH') else Settings.db_path,
        asi1_api_key=environ.get('ASI1_API_KEY', ''),
        cf_account_id=environ.get('CF_ACCOUNT_ID', ''),
        cf_api_token=environ.get('CF_API_TOKEN', ''),
        local_sim=LocalSim(
            enabled=environ.get('INDICORP_LOCAL_SIM_INFERENCE') == '1' or bool(delay or fail or bad_json),
            delay_ms=_delay(delay) if delay else (0, 0),
            fail=_fail(fail) if fail else {},
            bad_json=bad_json,
        ),
    )
