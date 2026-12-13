"""GET /api/market：人才市场唯一读接口。官方 10 个 uAgent 在前，已上架的外部 Agent 在后（含在线状态）；v4 加 hireCount。"""

from fastapi import APIRouter

from indiecorp.http import AppContext
from indiecorp.personas import ROAST


def router(ctx: AppContext) -> APIRouter:
    routes = APIRouter()
    officials = [
        {'id': identity, 'address': address, 'official': True, 'hireable': identity != ROAST.id}
        for identity, address in ctx.official_addresses.items()
    ]

    @routes.get('/api/market')
    async def market() -> dict:
        return {'agents': [*officials, *ctx.externals.market()]}

    return routes
