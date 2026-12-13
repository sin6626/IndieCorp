"""运维接口（PRD 8.7「下架」，TS 3.6）。只认 INDICORP_ADMIN_TOKEN；令牌只在请求头里，访问日志只记路径。

    curl -X POST -H "Authorization: Bearer $INDICORP_ADMIN_TOKEN" https://<编排服务>/api/admin/agents/<agent1q...>/delist
"""

import hmac
import logging

from fastapi import APIRouter, Header
from fastapi.responses import JSONResponse

from indiecorp.http import AppContext

LOGGER = logging.getLogger('indiecorp.admin')


def authorized(configured: str, header: str) -> bool:
    """开发环境不设令牌时下架接口一律拒绝；比较用 hmac.compare_digest，不按字符提前返回。"""
    scheme, _, presented = header.partition(' ')
    return bool(configured) and scheme == 'Bearer' and hmac.compare_digest(presented.strip().encode(), configured.encode())


def router(ctx: AppContext) -> APIRouter:
    routes = APIRouter()

    @routes.post('/api/admin/agents/{address}/delist', response_model=None)
    async def delist(address: str, authorization: str = Header(default='')) -> dict | JSONResponse:
        if not authorized(ctx.settings.admin_token, authorization):
            return JSONResponse({'error': 'admin_token'}, status_code=401)
        if not ctx.externals.delist(address):
            return JSONResponse({'error': 'agent_not_listed'}, status_code=404)
        LOGGER.info('已下架外部 Agent %s', address)
        return {'address': address, 'delisted': True}

    return routes
