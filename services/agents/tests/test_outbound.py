"""出站投递对不可信端点的保护（Advisor (d) A1 方向一）：响应体不读，整次投递有总时限。

假端点是本机 asyncio 服务器，allow_private=True 只为连本机；客户端用 Transport 自己的 httpx 配置。
"""

import asyncio
import time
import tracemalloc

import pytest
from uagents.resolver import RulesBasedResolver
from uagents_core.identity import Identity

from indiecorp import config, outbound
from indiecorp.outbound import Outcome, post
from indiecorp.transport import Transport

#: 测试自己的兜底：修复前 post() 会一直挂着，这里打断并判失败，不让测试卡死
GUARD_SECONDS = 5.0


async def deliver(url: str) -> tuple[Outcome, float]:
    transport = Transport(Identity.generate(), [], RulesBasedResolver({}))
    started = time.monotonic()
    try:
        outcome = await asyncio.wait_for(post(transport.http, url, '{}', allow_private=True), GUARD_SECONDS)
    finally:
        await transport.aclose()
    return outcome, time.monotonic() - started


async def serve(handler) -> tuple[asyncio.Server, str]:
    server = await asyncio.start_server(handler, '127.0.0.1', 0)
    return server, f'http://127.0.0.1:{server.sockets[0].getsockname()[1]}/submit'


def test_endless_response_body_is_never_read_and_the_connection_is_dropped():
    chunk = b'x' * 65536
    sent = 0

    async def scenario():
        dropped = asyncio.Event()

        async def endless(reader, writer):
            nonlocal sent
            await reader.readuntil(b'\r\n\r\n')
            writer.write(b'HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ntransfer-encoding: chunked\r\n\r\n')
            try:
                while True:
                    writer.write(b'%x\r\n%s\r\n' % (len(chunk), chunk))
                    await writer.drain()
                    sent += len(chunk)
            except OSError:
                dropped.set()

        server, url = await serve(endless)
        tracemalloc.start()
        try:
            outcome, elapsed = await deliver(url)
            _, peak = tracemalloc.get_traced_memory()
        finally:
            tracemalloc.stop()
        await asyncio.wait_for(dropped.wait(), 2)
        server.close()
        return outcome, elapsed, peak

    outcome, elapsed, peak = asyncio.run(scenario())
    assert outcome is Outcome.DELIVERED, '只看状态码 200'
    assert elapsed < 2, f'拿到响应头就返回，用了 {elapsed:.1f}s'
    assert peak < 2 * 2**20, f'响应体没读进内存，峰值 {peak / 2**20:.1f} MB'
    assert sent < 16 * 2**20, f'连接已断开，对端只送出了 {sent / 2**20:.1f} MB'


def test_a_peer_dripping_its_headers_hits_the_total_timeout(monkeypatch):
    monkeypatch.setattr(config, 'OUTBOUND_TOTAL_SECONDS', 0.5)

    async def scenario():
        async def drip(reader, writer):
            await reader.readuntil(b'\r\n\r\n')
            writer.write(b'HTTP/1.1 200 OK\r\nx-drip: ')
            try:
                while True:  # 每次间隔远小于 httpx 的 10 秒读超时，只有总时限能截住
                    writer.write(b'x')
                    await writer.drain()
                    await asyncio.sleep(0.05)
            except OSError:
                pass

        server, url = await serve(drip)
        outcome, elapsed = await deliver(url)
        server.close()
        return outcome, elapsed

    outcome, elapsed = asyncio.run(scenario())
    assert outcome is Outcome.UNREACHABLE
    assert elapsed < 1.5, f'总时限 0.5s，用了 {elapsed:.1f}s'


def test_dns_resolution_counts_toward_the_total_timeout(monkeypatch):
    monkeypatch.setattr(config, 'OUTBOUND_TOTAL_SECONDS', 0.5)

    async def stuck(*_args, **_kwargs):
        await asyncio.sleep(3600)

    monkeypatch.setattr(outbound, 'pinned', stuck)
    outcome, elapsed = asyncio.run(deliver('https://agent.example/submit'))
    assert outcome is Outcome.UNREACHABLE
    assert elapsed < 1.5


@pytest.mark.parametrize(('status', 'expected'), [(200, Outcome.DELIVERED), (302, Outcome.UNSAFE), (404, Outcome.REJECTED), (503, Outcome.UNREACHABLE)])
def test_status_codes_map_to_outcomes_without_reading_the_body(status, expected):
    async def scenario():
        async def reply(reader, writer):
            await reader.readuntil(b'\r\n\r\n')
            writer.write(b'HTTP/1.1 %d X\r\ncontent-length: 5\r\n\r\nhello' % status)
            await writer.drain()
            writer.close()

        server, url = await serve(reply)
        outcome, _ = await deliver(url)
        server.close()
        return outcome

    assert asyncio.run(scenario()) is expected
