"""本地开发隔离：只在 INDICORP_ENV=development 且 INDICORP_AGENT_INBOUND=none 时生效。

uagents 0.26.1 即使不连 Mailbox，也会做两件联网的事：
1. 构造 Agent 和 Bureau 时同步 gRPC 查询 Fetch.ai 主网的 Almanac 合约版本和注册费，每个约 1.7~2.3 秒并阻塞事件循环。
2. 启动和关停时向 Almanac API 报在线状态，连不上时指数退避约 32.7 秒才放弃。
3. `include(protocol, publish_manifest=True)` 当场创建任务，把协议清单 POST 到 Almanac API。

本地模式替换这 4 处，并关掉同样会联网查询的事件上报（report_events）。生产（mailbox）不做任何替换。
"""

import inspect
import os
from typing import Any

import uagents.agent
from uagents import Agent
from uagents_core.identity import Identity
from uagents_core.registration import AgentRegistrationPolicy
from uagents_core.types import AgentEndpoint

_isolated = False


class _NoRegistration(AgentRegistrationPolicy):
    async def register(
        self,
        agent_identifier: str,
        identity: Identity,
        protocols: list[str],
        endpoints: list[AgentEndpoint],
        metadata: dict[str, Any] | None = None,
    ):
        pass


class _LocalAgent(Agent):
    async def _update_agent_status(self, active: bool) -> None:
        pass

    async def publish_manifest(self, manifest: dict[str, Any]) -> None:
        pass


def _require(found: bool, what: str) -> None:
    if not found:
        raise RuntimeError(f"uagents 已不再提供 {what}，本地隔离会静默失效。先核对 uv.lock 里的 uagents 版本。")


def isolate_if_local() -> bool:
    """在构造任何 Agent 和 Bureau 之前调用一次。返回本地隔离是否生效。"""
    global _isolated
    local = (
        os.environ.get("INDICORP_ENV", "development") == "development"
        and os.environ.get("INDICORP_AGENT_INBOUND", "none") == "none"
    )
    if not local:
        return False
    _require(callable(getattr(uagents.agent, "get_almanac_contract", None)), "uagents.agent.get_almanac_contract")
    _require(callable(getattr(Agent, "_update_agent_status", None)), "Agent._update_agent_status")
    _require(callable(getattr(Agent, "publish_manifest", None)), "Agent.publish_manifest")
    _require("registration_policy" in inspect.signature(Agent.__init__).parameters, "Agent(registration_policy=...)")
    uagents.agent.get_almanac_contract = lambda network: None
    _isolated = True
    return True


def make_agent(**kwargs: Any) -> Agent:
    """构造 Agent。本地隔离生效时不建链上注册策略，也不报在线状态。"""
    if _isolated:
        return _LocalAgent(registration_policy=_NoRegistration(), report_events=False, **kwargs)
    return Agent(**kwargs)
