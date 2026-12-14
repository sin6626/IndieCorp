"""GET /api/market：人才市场唯一读接口。官方 10 个 uAgent 在前，已上架的外部 Agent 在后（含在线状态）；v4 起每一条带累计雇佣次数
hireCount（PRD 14.2，见 stats.py），明星 Agent 雇佣榜读同一个接口。"""

from fastapi import APIRouter

from indiecorp.http import AppContext
from indiecorp.personas import ROAST
from indiecorp.stats import hire_counts


def router(ctx: AppContext) -> APIRouter:
    routes = APIRouter()
    officials = [
        {'id': identity, 'address': address, 'official': True, 'hireable': identity != ROAST.id}
        for identity, address in ctx.official_addresses.items()
    ]

    @routes.get('/api/market')
    async def market() -> dict:
        counts = hire_counts(ctx.db)
        return {'agents': [{**agent, 'hireCount': counts.get(agent['address'], 0)} for agent in (*officials, *ctx.externals.market())]}

    return routes
