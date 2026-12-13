"""N06 验收 2~4：生产拒绝启动、回执先于正文、本地故障注入、回程元数据类型、统计上报与直连限流。"""

import asyncio
import contextlib
import os
import secrets
import socket
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

import pytest
from uagents import Bureau, Context, Protocol
from uagents_core.contrib.protocols.chat import (
    ChatAcknowledgement,
    ChatMessage,
    MetadataContent,
    StartSessionContent,
    TextContent,
    chat_protocol_spec,
)

from indiecorp import config
from indiecorp.config import DEV_ONLY_VARIABLES, load_settings
from indiecorp.inference import InferenceClient
from indiecorp.local_isolation import isolate_if_local, make_agent
from indiecorp.official_agent import DirectUsers, OfficialResponder, build_official_agent
from indiecorp.personas import CONFLICTS, PERSONAS, SYNERGIES, system_prompt

ORCHESTRATOR = 'agent1qorchestrator'
USER = 'agent1qasi1user'
SERVICE_ROOT = Path(__file__).resolve().parents[1]


def request(text: str, **metadata: str) -> ChatMessage:
    content = [TextContent(type='text', text=text)]
    if metadata:
        content.append(MetadataContent(type='metadata', metadata=metadata))
    return ChatMessage(timestamp=datetime.now(timezone.utc), msg_id=uuid4(), content=content)


def reply_metadata(message: ChatMessage) -> dict[str, str]:
    return next(item.metadata for item in message.content if isinstance(item, MetadataContent))


def reply_text(message: ChatMessage) -> str:
    return next(item.text for item in message.content if isinstance(item, TextContent))


class FakeContext:
    """只记录 ctx.send：发了什么、什么时候发的。"""

    def __init__(self):
        self.sent: list[tuple[float, str, object]] = []

    async def send(self, destination: str, message: object) -> None:
        self.sent.append((time.perf_counter(), destination, message))


def responder(env: dict[str, str] | None = None, *, persona: str = 'blaze', **kwargs) -> OfficialResponder:
    inference = InferenceClient(load_settings({'INDICORP_LOCAL_SIM_INFERENCE': '1', **(env or {})}))
    return OfficialResponder(PERSONAS[persona], inference, ORCHESTRATOR, **kwargs)


@pytest.mark.parametrize('variable', [*DEV_ONLY_VARIABLES, 'INDICORP_AGENT_INBOUND'])
def test_production_refuses_to_start_with_any_dev_variable(variable):
    value = 'none' if variable == 'INDICORP_AGENT_INBOUND' else '1'
    env = {key: val for key, val in os.environ.items() if not key.startswith('INDICORP_')}
    result = subprocess.run(
        [sys.executable, '-m', 'indiecorp.main'],
        cwd=SERVICE_ROOT,
        env={**env, 'INDICORP_ENV': 'production', variable: value},
        capture_output=True,
        text=True,
    )
    assert result.returncode != 0
    assert variable in result.stderr and '拒绝启动' in result.stderr


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    assert port != 8001
    return port


def test_ack_within_one_second_and_reply_after_local_delay():
    """真实 uAgents 往返：编排身份与 Blaze 在同一个 Bureau，INDICORP_LOCAL_SIM_DELAY_MS=3000,3000。"""
    isolate_if_local()
    timings: dict[str, float] = {}
    received: list[ChatMessage] = []

    async def scenario():
        loop = asyncio.get_running_loop()
        acked, replied = loop.create_future(), loop.create_future()
        quiet = {'enable_agent_inspector': False, 'log_level': 'WARNING'}
        orchestrator = make_agent(name='orchestrator', seed=secrets.token_hex(24), handle_messages_concurrently=True, **quiet)
        inference = InferenceClient(load_settings({'INDICORP_LOCAL_SIM_DELAY_MS': '3000,3000'}))
        blaze = build_official_agent(OfficialResponder(PERSONAS['blaze'], inference, orchestrator.address), secrets.token_hex(24), **quiet)

        listen = Protocol(spec=chat_protocol_spec)

        @listen.on_message(ChatAcknowledgement)
        async def on_ack(_ctx: Context, _sender: str, _msg: ChatAcknowledgement):
            if not acked.done():
                acked.set_result(time.perf_counter())

        @listen.on_message(ChatMessage)
        async def on_reply(_ctx: Context, _sender: str, msg: ChatMessage):
            if not replied.done():
                replied.set_result(time.perf_counter())
                received.append(msg)

        orchestrator.include(listen)
        main = asyncio.current_task()

        @orchestrator.on_event('startup')
        async def send(ctx: Context):
            try:
                timings['sent'] = time.perf_counter()
                await ctx.send(blaze.address, request('Argue for option B.', kind='stance', lang='en', requestId='r-1'))
                timings['ack'], timings['reply'] = await asyncio.wait_for(asyncio.gather(acked, replied), 10)
            finally:
                main.cancel()

        bureau = Bureau(agents=[orchestrator, blaze], port=free_port(), loop=loop, log_level='WARNING')
        with contextlib.suppress(asyncio.CancelledError):
            await bureau.run_async()
        await inference.aclose()

    asyncio.run(scenario())
    assert timings['ack'] - timings['sent'] < 1, f"回执用了 {timings['ack'] - timings['sent']:.2f} 秒"
    assert timings['reply'] - timings['sent'] >= 3, f"回复用了 {timings['reply'] - timings['sent']:.2f} 秒"
    metadata = reply_metadata(received[0])
    assert metadata['status'] == 'ok' and metadata['inferenceSource'] == 'local-sim'
    assert all(isinstance(value, str) for value in metadata.values())


def test_local_fail_injection_fails_the_second_stance_request():
    agent = responder({'INDICORP_LOCAL_SIM_FAIL': 'stance:2'})

    async def run():
        ctx = FakeContext()
        for _ in range(3):
            await agent.on_chat(ctx, ORCHESTRATOR, request('stance please', kind='stance', lang='zh', requestId='r'))
        replies = [message for _, _, message in ctx.sent if isinstance(message, ChatMessage)]
        assert [reply_metadata(reply)['status'] for reply in replies] == ['ok', 'failed', 'ok']
        failed = reply_metadata(replies[1])
        assert failed == {'status': 'failed', 'reason': 'localSimFail', 'inferenceSource': '', 'latencyMs': failed['latencyMs']}
        assert 'Blaze 这次没能完成回复' in reply_text(replies[1])

    asyncio.run(run())


def test_every_reply_metadata_value_is_a_string():
    agent = responder({'INDICORP_LOCAL_SIM_FAIL': 'asset:1'})

    async def run():
        ctx = FakeContext()
        await agent.on_chat(ctx, ORCHESTRATOR, request('pricing asset', kind='asset', lang='ja', requestId='a'))
        await agent.on_chat(ctx, ORCHESTRATOR, request('pricing asset', kind='asset', lang='ja', requestId='b'))
        await agent.on_chat(ctx, ORCHESTRATOR, request('what?', kind='unknown', lang='ko', requestId='c'))
        replies = [message for _, _, message in ctx.sent if isinstance(message, ChatMessage)]
        assert [reply_metadata(reply)['status'] for reply in replies] == ['failed', 'ok', 'failed']
        assert reply_metadata(replies[2])['reason'] == 'badRequest'
        for reply in replies:
            metadata = reply_metadata(reply)
            assert set(metadata) == {'status', 'reason', 'inferenceSource', 'latencyMs'}
            assert all(type(value) is str for value in metadata.values())

    asyncio.run(run())


def test_ack_is_sent_before_inference_and_sla_guard_returns_a_failure():
    agent = responder({'INDICORP_LOCAL_SIM_DELAY_MS': '500,500'}, sla_seconds=0.1)

    async def run():
        ctx = FakeContext()
        started = time.perf_counter()
        await agent.on_chat(ctx, ORCHESTRATOR, request('stance', kind='stance', lang='en', requestId='r'))
        (ack_at, _, ack), (reply_at, _, reply) = ctx.sent
        assert isinstance(ack, ChatAcknowledgement) and ack_at - started < 0.05
        assert reply_metadata(reply)['reason'] == 'timeout' and reply_at - started < 0.3

    asyncio.run(run())


def test_only_direct_user_text_is_reported_to_shipmas():
    reported: list[str] = []
    agent = responder(track=reported.append)

    async def run():
        ctx = FakeContext()
        await agent.on_chat(ctx, ORCHESTRATOR, request('stance', kind='stance', lang='en', requestId='r'))
        empty = ChatMessage(timestamp=datetime.now(timezone.utc), msg_id=uuid4(), content=[StartSessionContent(type='start-session')])
        await agent.on_chat(ctx, USER, empty)
        assert reported == []
        await agent.on_chat(ctx, USER, request('Give me 3 growth experiments.'))
        assert reported == [USER]
        assert sum(isinstance(message, ChatAcknowledgement) for _, _, message in ctx.sent) == 3, '每条消息都立即回执'

    asyncio.run(run())


def test_direct_user_is_limited_to_20_messages_per_hour():
    clock = [0.0]
    agent = responder(direct=DirectUsers(clock=lambda: clock[0]))

    async def run():
        ctx = FakeContext()
        for _ in range(config.DIRECT_USER_MESSAGES_PER_HOUR + 1):
            await agent.on_chat(ctx, USER, request('hello'))
        replies = [reply_text(message) for _, _, message in ctx.sent if isinstance(message, ChatMessage)]
        assert all('Local simulation' in text for text in replies[:20])
        assert 'answered 20 messages' in replies[20]
        assert agent.inference.local.counts['chat'] == 20, '第 21 条不调用推理'
        assert len(agent.direct.history(USER)) == 2 * DirectUsers.MAX_TURNS, '只保留最近 4 轮上下文'

        await agent.on_chat(ctx, 'agent1qsomeoneelse', request('hello'))
        assert 'Local simulation' in reply_text(ctx.sent[-1][2]), '限流按发送方计算'
        clock[0] += 3600
        await agent.on_chat(ctx, USER, request('hello again'))
        assert 'Local simulation' in reply_text(ctx.sent[-1][2]), '一小时后恢复'

    asyncio.run(run())


def test_personas_profiles_and_agent_wiring():
    assert len(PERSONAS) == 10
    for persona in PERSONAS.values():
        readme = persona.readme_path.read_text()
        assert persona.name in readme and persona.role in readme
        assert all(heading in readme for heading in ('## 中文', '## 日本語', '## 한국어'))
    prompt = system_prompt(PERSONAS['blaze'], 'ko')
    assert 'Atlas the Full-stack Architect' in prompt and 'Nova the AI & Data Engineer' in prompt and prompt.endswith('Answer in Korean.')
    assert len(CONFLICTS) == 5 and len(SYNERGIES) == 4
    isolate_if_local()

    async def run():
        agent = build_official_agent(responder(), secrets.token_hex(24), enable_agent_inspector=False)
        assert agent._handle_messages_concurrently is True
        assert chat_protocol_spec.name in [protocol.name for protocol in agent.protocols.values()]
        assert agent._readme.startswith('# Blaze · Growth Hacker')

    asyncio.run(run())
