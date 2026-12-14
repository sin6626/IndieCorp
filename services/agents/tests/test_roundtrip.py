"""N07 验收 1、2、4、6：同一 Bureau 里编排身份与 10 个官方 uAgent 的真实往返，以及消息关联、入站字节闸和外部出站校验。

INDICORP_LOCAL_SIM_INFERENCE=1 uv run pytest -q tests/test_roundtrip.py
"""

import asyncio
import contextlib
import logging
import os
import secrets
import socket
from uuid import uuid4

import httpx
import pytest
from uagents.resolver import RulesBasedResolver
from uagents_core.contrib.protocols.chat import ChatMessage, MetadataContent, TextContent
from uagents_core.envelope import Envelope
from uagents_core.identity import Identity

from indiecorp import IDENTITIES, OFFICIAL_AGENTS, config, seed_env_key
from indiecorp.bureau import Services, build_services
from indiecorp.config import ConfigError, load_settings
from indiecorp.local_isolation import isolate_if_local
from indiecorp.orchestrator import Orchestrator
from indiecorp.outbound import Outcome, UnsafeEndpoint, pinned
from indiecorp.transport import SCHEMA_DIGEST, Transport

isolate_if_local()


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    assert port not in (8000, 8001, 8011)
    return port


def settings(**env: str):
    seeds = {seed_env_key(identity): secrets.token_hex(24) for identity in IDENTITIES}
    base = {key: value for key, value in os.environ.items() if not key.startswith('AGENT_SEED_')}
    return load_settings({**base, **seeds, 'INDICORP_LOCAL_SIM_INFERENCE': '1', 'INDICORP_BUREAU_PORT': str(free_port()), **env})


def run(config_env: dict[str, str], scenario, **orchestrator_kwargs):
    """在同一个事件循环里起 11 个身份和 Bureau，Bureau 端口可连后执行 scenario，结束后有序关停。"""
    result = {}

    async def main():
        current = settings(**config_env)
        services = build_services(current, orchestrator_kwargs=orchestrator_kwargs)
        task = asyncio.current_task()

        async def drive():
            try:
                while True:
                    with contextlib.suppress(OSError):
                        _, writer = await asyncio.open_connection('127.0.0.1', current.bureau_port)
                        writer.close()
                        break
                    await asyncio.sleep(0.02)
                result['value'] = await scenario(services)
            finally:
                task.cancel()

        driver = asyncio.create_task(drive())
        with contextlib.suppress(asyncio.CancelledError):
            await services.bureau.run_async()
        await services.aclose()
        driver.result()

    asyncio.run(main())
    return result['value']


def test_orchestrator_round_trips_with_all_ten_official_agents():
    async def scenario(services: Services):
        asks = [
            services.orchestrator.ask(agent.address, 'Say hello.', kind='roast' if identity == 'roast' else 'stance', lang='en', request_id=identity)
            for identity, agent in services.officials.items()
        ]
        return await asyncio.gather(*asks)

    replies = run({}, scenario)
    assert len(replies) == len(OFFICIAL_AGENTS) == 10
    for reply in replies:
        assert reply.ok and reply.attempts == 1
        assert reply.ack_ms is not None and reply.reply_ms is not None and reply.ack_ms <= reply.reply_ms
        assert reply.inference_source == 'local-sim'
        assert all(type(value) is str for value in reply.metadata.values())


MAILBOX_SUBSET = ('orchestrator', 'blaze', 'mira', 'atlas', 'juno', 'lex', 'pip')


def test_mailbox_identities_parse_and_validate():
    assert settings().mailbox_identities is None, '不设时全部身份开 Mailbox'
    assert settings(INDICORP_MAILBOX_IDENTITIES=' , ').mailbox_identities is None
    assert settings(INDICORP_MAILBOX_IDENTITIES=' orchestrator, blaze,mira ,atlas,juno,lex,pip,blaze').mailbox_identities == frozenset(MAILBOX_SUBSET)
    with pytest.raises(ConfigError, match='未知身份：Blaze, ghost'):
        settings(INDICORP_MAILBOX_IDENTITIES='orchestrator,Blaze,ghost')
    with pytest.raises(ConfigError, match='必须包含 orchestrator'):
        settings(INDICORP_MAILBOX_IDENTITIES='blaze,mira')


def test_partial_mailbox_keeps_every_official_agent_reachable_in_process(monkeypatch):
    """7 个身份开 Mailbox，另外 4 个官方身份不开：10 个官方 uAgent 仍和编排身份同进程往返；Almanac 批量注册只登记开了 Mailbox 的 7 个，不轮询任何 Mailbox。"""
    batches = []

    async def almanac_api_post(url, data, **_kwargs):
        batches.append((url, data))
        return True

    async def no_mailbox_polling(_client):
        return None

    network: list[str] = []

    async def no_network(_session, method, url, **_kwargs):
        network.append(f'{method} {url}')
        raise AssertionError(f'测试里不该联网：{method} {url}')

    monkeypatch.setattr('uagents.registration.almanac_api_post', almanac_api_post)
    monkeypatch.setattr('uagents.mailbox.MailboxClient.run', no_mailbox_polling)
    monkeypatch.setattr('aiohttp.ClientSession._request', no_network)

    async def scenario(services: Services):
        asks = [
            services.orchestrator.ask(agent.address, 'Say hello.', kind='roast' if identity == 'roast' else 'stance', lang='en', request_id=identity)
            for identity, agent in services.officials.items()
        ]
        replies = await asyncio.gather(*asks)
        for _ in range(100):  # Bureau 一启动就跑第 1 次批量注册
            if batches:
                break
            await asyncio.sleep(0.02)
        return replies, services

    replies, services = run({'INDICORP_AGENT_INBOUND': 'mailbox', 'INDICORP_MAILBOX_IDENTITIES': ','.join(MAILBOX_SUBSET)}, scenario)
    assert len(replies) == 10 and all(reply.ok and reply.attempts == 1 and reply.ack_ms is not None for reply in replies), '全部 10 个官方 uAgent 同进程往返'

    agents = {agent.name: agent for agent in services.bureau._agents}
    assert sorted(agents) == sorted(IDENTITIES)
    for identity, agent in agents.items():
        on_mailbox = identity in MAILBOX_SUBSET
        assert (agent.mailbox_client is not None, bool(agent._endpoints)) == (on_mailbox, on_mailbox), identity
        assert agent._mark_inactive_on_shutdown is on_mailbox, f'{identity} 没在 Almanac 登记过，关停时不报下线'

    assert len(batches) >= 1 and batches[0][0].endswith('/agents/batch')
    registered = {attestation.agent_identifier.rsplit('://', 1)[-1] for attestation in batches[0][1].attestations}
    assert registered == {agents[identity].address for identity in MAILBOX_SUBSET}, '没有端点的身份不进 Almanac 批量注册'
    assert network == [], '没有任何 Mailbox 轮询或 Almanac 请求真的发出去'


def test_two_concurrent_requests_get_acks_before_either_reply():
    async def scenario(services: Services):
        blaze = services.officials['blaze'].address
        return await asyncio.gather(
            services.orchestrator.ask(blaze, 'stance', kind='stance', lang='en', request_id='a'),
            services.orchestrator.ask(blaze, 'chat', kind='chat', lang='en', request_id='b'),
        )

    stance, chat = run({'INDICORP_LOCAL_SIM_DELAY_MS': '3000,3000'}, scenario)
    assert max(stance.ack_ms, chat.ack_ms) < 1000 <= 3000 <= min(stance.reply_ms, chat.reply_ms)
    assert 'Blaze stance:' in stance.text and 'Blaze private reply:' in chat.text, '两条回复各自对上'
    assert stance.message_id != chat.message_id


def test_local_sim_failure_is_retried_once_then_reported():
    async def ask_blaze(services: Services):
        return await services.orchestrator.ask(services.officials['blaze'].address, 'stance', kind='stance', lang='en', request_id='r')

    recovered = run({'INDICORP_LOCAL_SIM_FAIL': 'stance:1'}, ask_blaze)
    assert recovered.ok and recovered.attempts == 2

    failed = run({'INDICORP_LOCAL_SIM_FAIL': 'stance:1,stance:2'}, ask_blaze)
    assert (failed.ok, failed.attempts, failed.reason) == (False, 2, 'localSimFail')
    assert failed.metadata['status'] == 'failed'


def test_official_agents_off_fails_after_wait_and_one_retry():
    default = Orchestrator(Transport(Identity.generate(), [], RulesBasedResolver({})))
    assert config.OFFICIAL_WAIT_SECONDS == default.official_wait == 20.0

    async def scenario(services: Services):
        assert services.officials == {}
        blaze = next(iter(services.orchestrator.transport.official_addresses))
        started = asyncio.get_running_loop().time()
        reply = await services.orchestrator.ask(blaze, 'stance', kind='stance', lang='en', request_id='r')
        return reply, asyncio.get_running_loop().time() - started

    reply, elapsed = run({'INDICORP_OFFICIAL_AGENTS': 'off'}, scenario, official_wait=0.3)
    assert (reply.ok, reply.attempts, reply.reason, reply.ack_ms) == (False, 2, 'noReply', None)
    assert 0.6 <= elapsed < 1.5


class EchoTransport:
    """不走网络：每次 send 后由测试决定往编排身份塞什么回复。"""

    def __init__(self, orchestrator_ref: dict, replies):
        self.address = Identity.generate().address
        self.official_addresses = frozenset()
        self.ref = orchestrator_ref
        self.replies = replies

    def is_official(self, target: str) -> bool:
        return True

    async def send(self, target, message, session) -> bool:
        for text in self.replies:
            content = [TextContent(type='text', text=text)] if text else [MetadataContent(type='metadata', metadata={'status': 'ok'})]
            self.ref['orchestrator'].on_message(target, session, ChatMessage(msg_id=uuid4(), content=content))
        return True


def test_only_the_first_text_reply_counts_and_unmatched_messages_are_dropped(caplog):
    caplog.set_level(logging.INFO, logger='indiecorp.audit')
    ref: dict = {}
    orchestrator = ref['orchestrator'] = Orchestrator(EchoTransport(ref, ['', 'first', 'second']), official_wait=1)

    async def scenario():
        reply = await orchestrator.ask('agent1qtarget', 'hi', kind='stance', lang='en', request_id='r')
        orchestrator.on_message('agent1qtarget', uuid4(), ChatMessage(msg_id=uuid4(), content=[TextContent(type='text', text='stray')]))
        return reply

    reply = asyncio.run(scenario())
    assert reply.ok and reply.text == 'first'
    events = [record.getMessage() for record in caplog.records]
    assert sum('"ignored"' in event for event in events) == 2, '无文本的消息和第 2 条文本回复都被忽略'
    assert any('"dropped"' in event for event in events), '对不上在途请求的消息被丢弃'


def test_oversized_inbound_message_is_rejected_before_parsing(caplog):
    caplog.set_level(logging.INFO, logger='indiecorp.audit')
    seed = secrets.token_hex(24)
    orchestrator = Orchestrator(Transport(Identity.from_seed(seed, 0), [], RulesBasedResolver({})))

    async def scenario():
        agent = orchestrator.build_agent(seed, enable_agent_inspector=False)
        oversized = '{' + 'x' * config.INBOUND_MAX_BYTES  # 不是合法 JSON：一旦解析就会报错
        await agent.handle_message('agent1qsender', SCHEMA_DIGEST, oversized, uuid4())
        rejected_size = agent._message_queue.qsize()
        await agent.handle_message('agent1qsender', SCHEMA_DIGEST, '{"small": true}', uuid4())
        return rejected_size, agent._message_queue.qsize()

    assert asyncio.run(scenario()) == (0, 1)
    assert any('"rejected"' in record.getMessage() and f'"{config.INBOUND_MAX_BYTES + 1}"' in record.getMessage() for record in caplog.records)


@pytest.mark.parametrize(
    'url',
    ['http://8.8.8.8/submit', 'https://127.0.0.1/submit', 'https://localhost/submit', 'https://10.1.2.3/submit', 'https://169.254.169.254/latest', 'https://[::1]/submit'],
)
def test_external_endpoints_must_be_public_https(url):
    with pytest.raises(UnsafeEndpoint):
        asyncio.run(pinned(url, allow_private=False))


def test_public_ip_passes_and_private_is_allowed_only_when_enabled():
    assert asyncio.run(pinned('https://8.8.8.8/submit', allow_private=False)) == ('https://8.8.8.8/submit', {'host': '8.8.8.8', 'connection': 'close'}, {'sni_hostname': '8.8.8.8'})
    assert asyncio.run(pinned('http://127.0.0.1:8102/submit', allow_private=True)) == ('http://127.0.0.1:8102/submit', {}, {})


def test_external_send_signs_the_envelope_and_never_follows_redirects():
    identity = Identity.generate()
    target = Identity.generate().address
    seen: list[Envelope] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(Envelope.model_validate_json(request.content))
        return httpx.Response(302, headers={'location': 'http://169.254.169.254/'})

    async def scenario():
        transport = Transport(
            identity,
            [],
            RulesBasedResolver({target: 'http://127.0.0.1:9/submit'}),
            http=httpx.AsyncClient(transport=httpx.MockTransport(handler), follow_redirects=False),
            allow_private=True,
        )
        session = uuid4()
        delivered = await transport.send(target, ChatMessage(msg_id=uuid4(), content=[TextContent(type='text', text='hi')]), session)
        return delivered, session

    delivered, session = asyncio.run(scenario())
    assert delivered is Outcome.UNSAFE and len(seen) == 1, '302 不跟随，只发出 1 次请求，按不安全处理'
    envelope = seen[0]
    assert envelope.verify() and envelope.sender == identity.address and envelope.target == target and envelope.session == session


def test_unsafe_external_endpoint_is_never_contacted():
    calls: list[httpx.Request] = []
    target = Identity.generate().address

    async def scenario():
        transport = Transport(
            Identity.generate(),
            [],
            RulesBasedResolver({target: 'https://127.0.0.1/submit'}),
            http=httpx.AsyncClient(transport=httpx.MockTransport(lambda request: calls.append(request) or httpx.Response(200))),
        )
        return await transport.send(target, ChatMessage(msg_id=uuid4(), content=[TextContent(type='text', text='hi')]), uuid4())

    assert asyncio.run(scenario()) is Outcome.UNSAFE and calls == []
