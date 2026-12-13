"""组装同一事件循环里的 11 个身份和 Bureau（TS 3.2 第 1~5 条）。必须在运行中的事件循环里调用。

mailbox 模式下构造每个身份都会同步查询链上合约约 2 秒，11 个约 20~25 秒；这一步要在 uvicorn 开始服务之前做完。
"""

import asyncio
from dataclasses import dataclass

from uagents import Agent, Bureau
from uagents.resolver import GlobalResolver, Resolver, RulesBasedResolver
from uagents_core.identity import Identity

from indiecorp import IDENTITIES, OFFICIAL_AGENTS, ORCHESTRATOR, seed_env_key
from indiecorp.config import ConfigError, Settings
from indiecorp.inference import CounterStore, InferenceClient
from indiecorp.official_agent import OfficialResponder, build_official_agent
from indiecorp.orchestrator import Orchestrator
from indiecorp.personas import PERSONAS
from indiecorp.transport import Transport

#: SIGTERM 后 10 秒内退出：关停时逐个标记下线受此约束（N02 架构发现第 2 条）
SHUTDOWN_TIMEOUT_SECONDS = 5


@dataclass
class Services:
    bureau: Bureau
    orchestrator: Orchestrator
    officials: dict[str, Agent]
    inference: InferenceClient

    async def aclose(self) -> None:
        await self.inference.aclose()
        await self.orchestrator.transport.aclose()


def official_addresses(settings: Settings) -> dict[str, str]:
    """官方身份 id -> 由种子推出的 agent1q 地址，按 PRD 7.2 顺序，最后是复盘官。"""
    return {identity: Identity.from_seed(settings.seeds[identity], 0).address for identity in OFFICIAL_AGENTS}


def build_services(settings: Settings, *, store: CounterStore | None = None, orchestrator_kwargs: dict | None = None) -> Services:
    missing = [seed_env_key(identity) for identity in IDENTITIES if identity not in settings.seeds]
    if missing:
        raise ConfigError(f'缺少种子：{", ".join(missing)}。先运行 scripts/lock_seeds.py 或在部署平台填入。')

    local = settings.agent_inbound == 'none'
    # 本地模式不查 Almanac：只认 INDICORP_LOCAL_ENDPOINTS 列出的本机测试 Agent。
    resolver: Resolver = RulesBasedResolver(dict(settings.local_endpoints)) if local else GlobalResolver()
    common = {
        'mailbox': not local,
        'resolve': resolver,
        'shutdown_timeout': SHUTDOWN_TIMEOUT_SECONDS,
        'enable_agent_inspector': False,
        'loop': asyncio.get_running_loop(),
    }

    transport = Transport(
        Identity.from_seed(settings.seeds[ORCHESTRATOR], 0),
        official_addresses(settings).values(),
        resolver,
        allow_private=settings.allow_private_endpoints,
    )
    orchestrator = Orchestrator(transport, **(orchestrator_kwargs or {}))
    orchestrator_agent = orchestrator.build_agent(settings.seeds[ORCHESTRATOR], **common)

    inference = InferenceClient(settings, store=store)
    officials = {}
    if settings.official_agents:
        for identity in OFFICIAL_AGENTS:
            responder = OfficialResponder(PERSONAS[identity], inference, orchestrator.address)
            officials[identity] = build_official_agent(responder, settings.seeds[identity], **common)

    bureau = Bureau(
        agents=[orchestrator_agent, *officials.values()],
        port=settings.bureau_port,
        loop=asyncio.get_running_loop(),
        shutdown_timeout=SHUTDOWN_TIMEOUT_SECONDS,
    )
    return Services(bureau, orchestrator, officials, inference)
