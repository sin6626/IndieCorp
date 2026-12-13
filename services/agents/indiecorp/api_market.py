"""GET /api/market：人才市场唯一读接口。v1 只有 10 个官方 uAgent；v2 合并外部 Agent，v4 加 hireCount。"""

from fastapi import APIRouter

from indiecorp.http import AppContext
from indiecorp.personas import ROAST


def router(ctx: AppContext) -> APIRouter:
    routes = APIRouter()
    agents = [
        {'id': identity, 'address': address, 'official': True, 'hireable': identity != ROAST.id}
        for identity, address in ctx.official_addresses.items()
    ]

    @routes.get('/api/market')
    async def market() -> dict:
        return {'agents': agents}

    return routes
