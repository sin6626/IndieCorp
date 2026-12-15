"""POST /api/inspect-url：抓取玩家贴的官网首页，返回可以直接填进首页表单的建议字段和不超过 450 字的 siteBrief（v3-M1）。

每 IP 每小时 20 次（失败的也算）。本地模拟推理模式不联网，返回 `simulated: true` 的确定性假数据。
错误码：400 invalid_url、422 fetch_failed / not_html、429 ip_inspect_rate；只给错误码，不给堆栈、内部地址或目标站原文。
"""

from typing import Annotated

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict, Field

from indiecorp.http import AppContext, client_ip, hash_ip


class InspectRequest(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    url: Annotated[str, Field(min_length=1, max_length=2048)]


def router(ctx: AppContext) -> APIRouter:
    routes = APIRouter()

    @routes.post('/api/inspect-url')
    async def inspect(body: InspectRequest, request: Request) -> dict:
        ctx.limits.take_inspect(hash_ip(ctx.settings.session_secret, client_ip(request, ctx.settings.client_ip_header)))
        return (await ctx.site_inspector(body.url)).to_api()

    return routes
