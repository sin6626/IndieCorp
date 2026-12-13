"""GET /api/health：恒定返回 200，给部署平台健康检查和外部监控（PRD 16）。"""

from datetime import datetime, timezone

from fastapi import APIRouter

from indiecorp.db import last_reply_at
from indiecorp.http import AppContext


def _iso(timestamp: float | None) -> str | None:
    return None if timestamp is None else datetime.fromtimestamp(timestamp, timezone.utc).isoformat()


def router(ctx: AppContext) -> APIRouter:
    routes = APIRouter()

    @routes.get('/api/health')
    async def health() -> dict:
        settings, inference = ctx.settings, ctx.inference
        budget = {
            provider: {'used': ctx.db.budget_used(inference.budget_key(provider)), 'limit': limit}
            for provider, limit in (('asi1', inference.limits.asi1_daily), ('cloudflare', inference.limits.cloudflare_daily))
        }
        return {
            'status': 'ok',
            'env': settings.env,
            'agentInbound': settings.agent_inbound,
            'officialAgents': 'on' if settings.official_agents else 'off',
            'agents': [
                {'id': identity, 'address': address, 'lastReplyAt': _iso(last_reply_at(ctx.db, address))}
                for identity, address in ctx.official_addresses.items()
            ],
            'inference': {'degraded': inference.degraded(), 'localSim': inference.local is not None, 'budget': budget},
        }

    return routes
