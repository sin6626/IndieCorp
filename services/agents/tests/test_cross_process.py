"""N07 验收 3、5：ASI:One 直连的本地替身，以及真实入口的 SIGTERM 退出。

编排服务用 `python -m indiecorp.main` 跑在子进程里；本测试进程里的普通 uAgent 用 RulesBasedResolver
指向 Bureau 的 /submit 给 Blaze 发 ChatMessage。官方统计上报指向本机假服务。
"""

import asyncio
import json
import os
import secrets
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from uuid import uuid4

import pytest
from uagents import Context, Protocol
from uagents.resolver import RulesBasedResolver
from uagents_core.contrib.protocols.chat import ChatAcknowledgement, ChatMessage, TextContent, chat_protocol_spec
from uagents_core.identity import Identity

from indiecorp import IDENTITIES, seed_env_key
from indiecorp.local_isolation import isolate_if_local, make_agent

SERVICE_ROOT = Path(__file__).resolve().parents[1]
MESSAGES = 21


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    assert port not in (8000, 8001, 8011)
    return port


def listening(port: int) -> bool:
    with socket.socket() as sock:
        return sock.connect_ex(('127.0.0.1', port)) == 0


class FakeShipmas(BaseHTTPRequestHandler):
    pings: list[dict] = []

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        self.pings.append({**body, 'ingestKey': self.headers['X-MS-Ingest-Key']})
        self.send_response(200)
        self.end_headers()

    def log_message(self, *_args):
        pass


@pytest.fixture(scope='module')
def services(tmp_path_factory):
    telemetry = ThreadingHTTPServer(('127.0.0.1', free_port()), FakeShipmas)
    threading.Thread(target=telemetry.serve_forever, daemon=True).start()
    api_port, bureau_port, probe_port = free_port(), free_port(), free_port()
    seeds = {identity: secrets.token_hex(24) for identity in IDENTITIES}
    probe_seed = secrets.token_hex(24)
    probe_address = Identity.from_seed(probe_seed, 0).address
    env = {key: value for key, value in os.environ.items() if not key.startswith(('INDICORP_', 'AGENT_SEED_', 'MS_'))}
    env.update({seed_env_key(identity): seed for identity, seed in seeds.items()})
    env.update(
        INDICORP_LOCAL_SIM_INFERENCE='1',
        PORT=str(api_port),
        INDICORP_BUREAU_PORT=str(bureau_port),
        INDICORP_LOCAL_ENDPOINTS=f'{probe_address}=http://127.0.0.1:{probe_port}/submit',
        MS_PROJECT_ID='indiecorp-test',
        MS_INGEST_KEY='test-ingest-key',
        MS_USERS_ENDPOINT=f'http://127.0.0.1:{telemetry.server_port}/api/v1/public/users',
        INDICORP_DB_PATH=str(tmp_path_factory.mktemp('db') / 'indiecorp.sqlite3'),
    )
    # 日志写临时文件而不是管道：管道写满会卡住子进程。
    log = tempfile.TemporaryFile('w+')
    process = subprocess.Popen([sys.executable, '-m', 'indiecorp.main'], cwd=SERVICE_ROOT, env=env, stdout=log, stderr=subprocess.STDOUT, text=True)
    deadline = time.monotonic() + 30
    while not (listening(api_port) and listening(bureau_port)):
        assert process.poll() is None and time.monotonic() < deadline, '编排服务没有在 30 秒内就绪'
        time.sleep(0.05)
    yield {
        'process': process,
        'ports': (api_port, bureau_port),
        'blaze': Identity.from_seed(seeds['blaze'], 0).address,
        'probe': (probe_seed, probe_port),
        'bureau_port': bureau_port,
        'log': log,
    }
    if process.poll() is None:
        process.kill()
        process.wait()
    telemetry.shutdown()
    telemetry.server_close()
    log.close()


def test_direct_user_round_trip_rate_limit_and_telemetry(services):
    isolate_if_local()
    probe_seed, probe_port = services['probe']
    blaze = services['blaze']
    acks: list[float] = []
    replies: list[str] = []

    async def scenario():
        probe = make_agent(
            name='asi1-user',
            seed=probe_seed,
            port=probe_port,
            resolve=RulesBasedResolver({blaze: f"http://127.0.0.1:{services['bureau_port']}/submit"}),
            handle_messages_concurrently=True,
            enable_agent_inspector=False,
            log_level='WARNING',
        )
        inbox: asyncio.Queue[str] = asyncio.Queue()
        chat = Protocol(spec=chat_protocol_spec)

        @chat.on_message(ChatAcknowledgement)
        async def on_ack(_ctx: Context, _sender: str, _msg: ChatAcknowledgement):
            acks.append(time.monotonic())

        @chat.on_message(ChatMessage)
        async def on_reply(_ctx: Context, _sender: str, msg: ChatMessage):
            await inbox.put(next(item.text for item in msg.content if isinstance(item, TextContent)))

        probe.include(chat)
        main = asyncio.current_task()

        @probe.on_event('startup')
        async def talk(ctx: Context):
            try:
                for n in range(1, MESSAGES + 1):
                    message = ChatMessage(timestamp=datetime.now(timezone.utc), msg_id=uuid4(), content=[TextContent(type='text', text=f'question {n}')])
                    await ctx.send(blaze, message)
                    replies.append(await asyncio.wait_for(inbox.get(), 10))
            finally:
                main.cancel()

        try:
            await probe.run_async()
        except asyncio.CancelledError:
            pass

    asyncio.run(scenario())
    assert len(acks) == MESSAGES and len(replies) == MESSAGES
    assert all('Local simulation' in reply for reply in replies[:20])
    assert 'answered 20 messages' in replies[20], replies[20]

    deadline = time.monotonic() + 5
    while len(FakeShipmas.pings) < MESSAGES and time.monotonic() < deadline:
        time.sleep(0.05)
    assert len(FakeShipmas.pings) == MESSAGES, '每条含非空文本的直连消息都走上报分支'
    ping = FakeShipmas.pings[0]
    assert ping['channel'] == 'fetch' and ping['project_id'] == 'indiecorp-test' and ping['ingestKey'] == 'test-ingest-key'
    assert ping['hashed_person_id'].startswith('u_') and services['probe'][0] not in json.dumps(FakeShipmas.pings)


def test_sigterm_exits_cleanly_within_ten_seconds(services):
    process = services['process']
    started = time.monotonic()
    process.send_signal(signal.SIGTERM)
    process.wait(timeout=10)
    elapsed = time.monotonic() - started
    services['log'].seek(0)
    output = services['log'].read()
    assert process.returncode == 0, output[-3000:]
    assert elapsed < 10 and 'Traceback' not in output
    assert not any(listening(port) for port in services['ports'])
