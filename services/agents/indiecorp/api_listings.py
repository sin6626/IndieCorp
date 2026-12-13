"""外部 Agent 挂牌接口（TS 3.6）。

- `POST /api/listings`：每 IP 每小时 3 次；返回 192 位随机的 listingId，握手在后台跑。
- `GET /api/listings/:id/events`：握手事件流，listingId 本身就是读取凭据（访问日志里抹掉）；支持 Last-Event-ID 补发。
"""

import asyncio
import secrets

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, StreamingResponse

from indiecorp.http import AppContext, client_ip, hash_ip
from indiecorp.listings import Handshake, ListingForm


def router(ctx: AppContext) -> APIRouter:
    routes = APIRouter()
    running: set[asyncio.Task] = set()

    @routes.post('/api/listings', status_code=202)
    async def submit(form: ListingForm, request: Request) -> dict:
        if ctx.orchestrator is None:
            raise RuntimeError('挂牌握手需要编排身份')
        ip_hash = hash_ip(ctx.settings.session_secret, client_ip(request, ctx.settings.client_ip_header))
        ctx.limits.take_listing(ip_hash)
        listing_id = secrets.token_urlsafe(24)
        ctx.db.conn.execute(
            "INSERT INTO external_listings (listing_id, address, name, role, persona, author, author_link, ip_hash, status, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'verifying', ?)",
            (listing_id, form.address, form.name, form.role, form.persona, form.author, form.authorLink, ip_hash, ctx.limits.clock()),
        )
        handshake = Handshake(ctx.db, ctx.listing_events, ctx.orchestrator, on_listed=ctx.externals.invalidate_market)
        task = asyncio.create_task(handshake.run(listing_id, form))
        running.add(task)
        task.add_done_callback(running.discard)
        return {'listingId': listing_id}

    @routes.get('/api/listings/{listing_id}/events', response_model=None)
    async def events(listing_id: str, request: Request) -> StreamingResponse | JSONResponse:
        if not ctx.db.conn.execute('SELECT 1 FROM external_listings WHERE listing_id = ?', (listing_id,)).fetchone():
            return JSONResponse({'error': 'listing_not_found'}, status_code=404)
        last = request.headers.get('last-event-id', '')
        stream = ctx.listing_events.stream(listing_id, int(last) if last.isdigit() else None)
        return StreamingResponse(stream, media_type='text/event-stream', headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'})

    return routes
