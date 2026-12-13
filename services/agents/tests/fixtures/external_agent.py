"""本地测试外部 Agent（N20、N21）：结构照官方 shipmas-starter 的 fetch-agent——收到 ChatMessage 立即回执，再回 1 条 TextContent。

推理换成本地模拟文本，不联网。它和编排身份都用 RulesBasedResolver 写死对方的本机端点，不查 Almanac；
编排服务只在 INDICORP_ENV=development 且 INDICORP_ALLOW_PRIVATE_ENDPOINTS=1 时才会连 http://127.0.0.1 端点。

    uv run python tests/fixtures/external_agent.py --seed <种子> --orchestrator agent1q... \\
        --orchestrator-endpoint http://127.0.0.1:8011/submit [--port 8102] [--mode ok|no-ack|empty|silent]

`--mode` 用来复现挂牌握手的几种结果：不发回执、空回复、不回复。
"""

import argparse
from datetime import datetime, timezone
from uuid import uuid4

from uagents import Agent, Context, Protocol
from uagents.resolver import RulesBasedResolver
from uagents_core.contrib.protocols.chat import ChatAcknowledgement, ChatMessage, TextContent, chat_protocol_spec
from uagents_core.identity import Identity

from indiecorp.local_isolation import isolate_if_local, make_agent

MODES = ('ok', 'no-ack', 'empty', 'silent')
DEFAULT_PORT = 8102


def reply_text(question: str) -> str:
    return f'[Local simulation] Scout here, a growth scout who tests every channel before lunch. On "{question[:80]}": I would run one small paid test and one community post today, then keep whichever brings signups.'


def build(seed: str, port: int, orchestrator: str, orchestrator_endpoint: str, mode: str = 'ok') -> Agent:
    agent = make_agent(
        name='scout',
        seed=seed,
        port=port,
        endpoint=[f'http://127.0.0.1:{port}/submit'],
        resolve=RulesBasedResolver({orchestrator: orchestrator_endpoint}),
        handle_messages_concurrently=True,
    )
    chat = Protocol(spec=chat_protocol_spec)

    @chat.on_message(ChatMessage)
    async def on_chat(ctx: Context, sender: str, msg: ChatMessage):
        if mode != 'no-ack':
            await ctx.send(sender, ChatAcknowledgement(timestamp=datetime.now(timezone.utc), acknowledged_msg_id=msg.msg_id))
        question = ' '.join(item.text for item in msg.content if isinstance(item, TextContent)).strip()
        if not question or mode == 'silent':
            return
        text = '' if mode == 'empty' else reply_text(question)
        await ctx.send(sender, ChatMessage(timestamp=datetime.now(timezone.utc), msg_id=uuid4(), content=[TextContent(type='text', text=text)]))

    @chat.on_message(ChatAcknowledgement)
    async def on_ack(_ctx: Context, _sender: str, _msg: ChatAcknowledgement):
        pass

    agent.include(chat, publish_manifest=True)
    return agent


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split('\n', 1)[0])
    parser.add_argument('--seed', required=True)
    parser.add_argument('--orchestrator', required=True, help='编排身份的 agent1q 地址')
    parser.add_argument('--orchestrator-endpoint', required=True, help='编排服务 Bureau 的 /submit，例如 http://127.0.0.1:8011/submit')
    parser.add_argument('--port', type=int, default=DEFAULT_PORT)
    parser.add_argument('--mode', choices=MODES, default='ok')
    args = parser.parse_args()
    isolate_if_local()
    print(f'外部测试 Agent {Identity.from_seed(args.seed, 0).address} 监听 http://127.0.0.1:{args.port}/submit，模式 {args.mode}', flush=True)
    build(args.seed, args.port, args.orchestrator, args.orchestrator_endpoint, args.mode).run()


if __name__ == '__main__':
    main()
