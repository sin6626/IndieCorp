"""组装同一事件循环里的 11 个身份和 Bureau（TS 3.2 第 1~5 条）。必须在运行中的事件循环里调用。

mailbox 模式下构造每个身份都会同步查询链上合约约 2 秒，11 个约 20~25 秒；这一步要在 uvicorn 开始服务之前做完。
设了 INDICORP_MAILBOX_IDENTITIES 时只有列出的身份开 Mailbox，其余官方身份不开，仍在同一个 Bureau 里和编排身份收发（Transport 同进程分发）。
"""

import asyncio
from dataclasses import dataclass

from uagents import Agent, Bureau
from uagents.registration import DefaultBatchRegistrationPolicy
from uagents.resolver import GlobalResolver, Resolver, RulesBasedResolver
from uagents_core.identity import Identity

from indiecorp import IDENTITIES, OFFICIAL_AGENTS, ORCHESTRATOR, seed_env_key
from indiecorp import config
from indiecorp.config import ConfigError, Settings
from indiecorp.inference import CounterStore, InferenceClient
from indiecorp.official_agent import OfficialResponder, build_official_agent
from indiecorp.orchestrator import Orchestrator
from indiecorp.personas import PERSONAS
from indiecorp.site_inspect import site_inspector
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


class _ReachableOnly(DefaultBatchRegistrationPolicy):
    """Almanac API 批量注册只登记有端点的身份。只在本进程收发的身份没有端点，登记了也没人连得上，还可能让整批注册被拒。"""

    def add_agent(self, agent_info, identity) -> None:
        if agent_info.endpoints:
            super().add_agent(agent_info, identity)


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
        'resolve': resolver,
        'shutdown_timeout': SHUTDOWN_TIMEOUT_SECONDS,
        'enable_agent_inspector': False,
        'loop': asyncio.get_running_loop(),
    }
    partial = not local and settings.mailbox_identities is not None

    def inbound(identity: str) -> dict:
        if not partial or identity in settings.mailbox_identities:
            return {'mailbox': not local}
        # 只在本进程里收发：不开 Mailbox；它从没在 Almanac 登记过，关停时也不去报下线（报不上会重试约 30 秒，挤占关停时限）。
        return {'mailbox': False, 'mark_inactive_on_shutdown': False}

    transport = Transport(
        Identity.from_seed(settings.seeds[ORCHESTRATOR], 0),
        official_addresses(settings).values(),
        resolver,
        allow_private=settings.allow_private_endpoints,
    )
    orchestrator = Orchestrator(transport, **(orchestrator_kwargs or {}))
    orchestrator_agent = orchestrator.build_agent(settings.seeds[ORCHESTRATOR], **common, **inbound(ORCHESTRATOR))

    inference = InferenceClient(settings, store=store)
    officials = {}
    # ASI:One 直连用户贴网址时的真实抓取；本地模拟推理不联网。
    inspect = site_inspector(settings.local_sim.enabled, timeout=config.DIRECT_AUDIT_FETCH_SECONDS)
    if settings.official_agents:
        for identity in OFFICIAL_AGENTS:
            responder = OfficialResponder(PERSONAS[identity], inference, orchestrator.address, inspect=inspect)
            officials[identity] = build_official_agent(responder, settings.seeds[identity], **common, **inbound(identity))

    bureau = Bureau(
        agents=[orchestrator_agent, *officials.values()],
        port=settings.bureau_port,
        loop=asyncio.get_running_loop(),
        shutdown_timeout=SHUTDOWN_TIMEOUT_SECONDS,
        registration_policy=_ReachableOnly(None) if partial else None,
    )
    return Services(bureau, orchestrator, officials, inference)
