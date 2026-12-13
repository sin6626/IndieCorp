"""真实链路 spike：Sin 放行 G1 后运行，输出直接回填 PRD 第 21 章（TASKS 0.7）。

    uv run python scripts/spike_real.py --dry-run          只打印测量计划，不联网
    uv run python scripts/spike_real.py                    第 1、2 段：ASI:One 与 Cloudflare 推理实测
    uv run python scripts/spike_real.py --register         加第 3 段：用 AGENTVERSE_API_KEY 无头注册 11 个身份（G2 动作）
    uv run python scripts/spike_real.py --mailbox          加第 4 段：11 路 Mailbox 往返与限流观察

第 4 段用 .env 里的正式种子开 Mailbox。线上服务运行期间不要跑它，否则两个进程会抢同一个信箱。
"""

import argparse
import asyncio
import json
import logging
import math
import os
import signal
import statistics
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

import httpx
from uagents import Agent, Bureau, Context, Protocol
from uagents.mailbox import AgentverseConnectRequest, register_in_agentverse
from uagents_core.contrib.protocols.chat import ChatAcknowledgement, ChatMessage, TextContent, chat_protocol_spec
from uagents_core.identity import Identity
from uagents_core.registration import RegistrationRequest

from indiecorp import IDENTITIES, OFFICIAL_AGENTS, ORCHESTRATOR, seed_env_key

ENV_PATH = Path(__file__).resolve().parents[1] / ".env"
ASI1_URL = "https://api.asi1.ai/v1/chat/completions"
CF_URL = "https://api.cloudflare.com/client/v4/accounts/{account}/ai/v1/chat/completions"
CF_MODEL = "@cf/google/gemma-4-26b-a4b-it"
ASSET_TOKEN_CAPS = (200, 300, 600, 800)
RUNS_PER_CAP = 5
LANGS = {"zh": "中文", "en": "English", "ja": "日本語", "ko": "한국어"}
STANCES_PER_LANG = 5
MAILBOX_PINGS = 10
REQUIRED = {
    "inference": ("ASI1_API_KEY", "CF_ACCOUNT_ID", "CF_API_TOKEN"),
    "register": ("AGENTVERSE_API_KEY", *[seed_env_key(i) for i in IDENTITIES]),
    "mailbox": tuple(seed_env_key(i) for i in IDENTITIES),
}

ASSET_PROMPT = (
    "Write a complete landing page for an indie SaaS that rewrites one product update into posts "
    "for X, LinkedIn, Reddit and Xiaohongshu. Return JSON with title, subtitle, three selling points, "
    "a call to action, a pricing table with three tiers and five features each, and an FAQ with eight entries."
)
STANCE_PROMPT = (
    "You are Blaze, a growth hacker at a two-person indie studio. The product is RelayPost, a tool that rewrites "
    "one product update for several social networks. Argue in at most 80 words for launching on Product Hunt "
    "and against a private beta. Answer in {lang}."
)


def load_env() -> dict[str, str]:
    values = dict(os.environ)
    if ENV_PATH.exists():
        for line in ENV_PATH.read_text().splitlines():
            key, sep, value = line.partition("=")
            if sep and not line.lstrip().startswith("#"):
                values.setdefault(key.strip(), value.strip())
    return values


def percentile(values: list[float], q: float) -> float:
    ordered = sorted(values)
    return round(ordered[max(0, math.ceil(q * len(ordered)) - 1)], 2)


def summarize(latencies: list[float]) -> dict:
    return {"n": len(latencies), "p50": percentile(latencies, 0.5), "p90": percentile(latencies, 0.9), "max": round(max(latencies), 2)}


async def chat(client: httpx.AsyncClient, url: str, key: str, model: str, prompt: str, max_tokens: int) -> dict:
    started = time.perf_counter()
    resp = await client.post(
        url,
        headers={"Authorization": f"Bearer {key}"},
        json={"model": model, "messages": [{"role": "user", "content": prompt}], "max_tokens": max_tokens},
    )
    seconds = time.perf_counter() - started
    body = resp.json() if resp.headers.get("content-type", "").startswith("application/json") else {}
    choices = body.get("choices") or [{}]
    return {
        "status": resp.status_code,
        "seconds": seconds,
        "completionTokens": (body.get("usage") or {}).get("completion_tokens"),
        "text": (choices[0].get("message") or {}).get("content", ""),
        "rateLimit": {k: v for k, v in resp.headers.items() if "ratelimit" in k.lower()},
    }


async def stage_inference(env: dict[str, str], out_dir: Path) -> dict:
    result: dict = {"asi1": {}, "cloudflare": {}}
    async with httpx.AsyncClient(timeout=60) as client:
        for cap in ASSET_TOKEN_CAPS:
            runs = [await chat(client, ASI1_URL, env["ASI1_API_KEY"], "asi1-mini", ASSET_PROMPT, cap) for _ in range(RUNS_PER_CAP)]
            ok = [r for r in runs if r["status"] == 200]
            tokens_per_second = [r["completionTokens"] / r["seconds"] for r in ok if r["completionTokens"]]
            result["asi1"][f"maxTokens{cap}"] = {
                "statuses": [r["status"] for r in runs],
                "seconds": summarize([r["seconds"] for r in ok]) if ok else None,
                "tokensPerSecond": round(statistics.mean(tokens_per_second), 1) if tokens_per_second else None,
                "rateLimitHeaders": runs[-1]["rateLimit"],
            }

        cf_url = CF_URL.format(account=env["CF_ACCOUNT_ID"])
        samples: dict[str, list[str]] = {}
        for code, name in LANGS.items():
            runs = [
                await chat(client, cf_url, env["CF_API_TOKEN"], CF_MODEL, STANCE_PROMPT.format(lang=name), 200)
                for _ in range(STANCES_PER_LANG)
            ]
            ok = [r for r in runs if r["status"] == 200]
            samples[code] = [r["text"] for r in ok]
            result["cloudflare"][code] = {
                "statuses": [r["status"] for r in runs],
                "seconds": summarize([r["seconds"] for r in ok]) if ok else None,
            }

    out_dir.mkdir(parents=True, exist_ok=True)
    sample_path = out_dir / "cloudflare-stance-samples.json"
    sample_path.write_text(json.dumps(samples, ensure_ascii=False, indent=2))
    result["cloudflare"]["samplesFile"] = str(sample_path)
    return result


async def stage_register(env: dict[str, str]) -> dict:
    outcome = {}
    for identity in IDENTITIES:
        agent = Agent(name=identity, seed=env[seed_env_key(identity)], mailbox=True)
        # 与 Agent Inspector 的 /connect 处理器构造的注册内容相同。
        details = RegistrationRequest(
            address=agent.address,
            name=agent.name,
            handle=agent._handle,
            url=None,
            profile=agent._build_registration_profile(),
            endpoints=agent._endpoints,
            protocols=list(agent.protocols.keys()),
            metadata=agent.metadata,
        )
        response = await register_in_agentverse(
            request=AgentverseConnectRequest(user_token=env["AGENTVERSE_API_KEY"], agent_type="mailbox"),
            identity=agent._identity,
            prefix=agent._prefix,
            agentverse=agent._agentverse,
            agent_details=details,
        )
        outcome[identity] = {"address": agent.address, "success": response.success, "detail": response.detail}
    return outcome


def chat_protocol(replier: bool, acks: dict | None = None, replies: dict | None = None):
    proto = Protocol(spec=chat_protocol_spec)

    @proto.on_message(ChatMessage)
    async def on_chat(ctx: Context, sender: str, msg: ChatMessage):
        if replier:
            await ctx.send(sender, ChatAcknowledgement(timestamp=datetime.now(timezone.utc), acknowledged_msg_id=msg.msg_id))
            await ctx.send(
                sender,
                ChatMessage(timestamp=datetime.now(timezone.utc), msg_id=uuid4(), content=[TextContent(type="text", text="pong")]),
            )
        elif (future := replies.pop(sender, None)) and not future.done():
            future.set_result(time.perf_counter())

    @proto.on_message(ChatAcknowledgement)
    async def on_ack(_ctx: Context, _sender: str, msg: ChatAcknowledgement):
        if acks is not None and (future := acks.pop(msg.acknowledged_msg_id, None)) and not future.done():
            future.set_result(time.perf_counter())

    return proto


def install_noop_signal_handlers() -> None:
    """Bureau 内部的 uvicorn 退出后会对 SIGTERM 调用 raise_signal，空处理器让进程走完有序关停。"""
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: None)


async def mailbox_serve(env: dict[str, str], seconds: int) -> None:
    """子进程：10 个官方身份以 Mailbox 方式跑在一个 Bureau 里，统计轮询警告。"""
    install_noop_signal_handlers()
    warnings: list[str] = []

    class Collect(logging.Handler):
        def emit(self, record):
            if record.levelno >= logging.WARNING:
                warnings.append(record.getMessage()[:200])

    logging.getLogger().addHandler(Collect())
    agents = []
    for name in OFFICIAL_AGENTS:
        agent = Agent(name=name, seed=env[seed_env_key(name)], mailbox=True, handle_messages_concurrently=True)
        agent.include(chat_protocol(replier=True))
        agents.append(agent)
    bureau = Bureau(agents=agents, port=int(env.get("INDICORP_BUREAU_PORT", "8011")), loop=asyncio.get_running_loop())

    async def report_and_stop():
        print("READY", flush=True)
        await asyncio.sleep(seconds)
        throttled = [w for w in warnings if "429" in w or "Too Many" in w]
        print("MAILBOX " + json.dumps({"warnings": len(warnings), "throttled": len(throttled), "examples": warnings[:5]}), flush=True)
        os.kill(os.getpid(), signal.SIGTERM)

    asyncio.create_task(report_and_stop())
    await bureau.run_async()


async def mailbox_ping(env: dict[str, str]) -> None:
    """子进程：编排身份以 Mailbox 方式经 Agentverse 给 Blaze 发消息，记录往返。"""
    acks: dict = {}
    replies: dict = {}
    pings: list[dict] = []
    agent = Agent(
        name=ORCHESTRATOR,
        seed=env[seed_env_key(ORCHESTRATOR)],
        mailbox=True,
        handle_messages_concurrently=True,
        enable_agent_inspector=False,
    )
    agent.include(chat_protocol(replier=False, acks=acks, replies=replies))
    blaze = Identity.from_seed(env[seed_env_key("blaze")], 0).address
    main_task = asyncio.current_task()

    @agent.on_event("startup")
    async def send_pings(ctx):
        loop = asyncio.get_running_loop()
        for _ in range(MAILBOX_PINGS):
            msg = ChatMessage(timestamp=datetime.now(timezone.utc), msg_id=uuid4(), content=[TextContent(type="text", text="ping")])
            acks[msg.msg_id] = ack = loop.create_future()
            replies[blaze] = reply = loop.create_future()
            sent = time.perf_counter()
            await ctx.send(blaze, msg)
            try:
                acked = await asyncio.wait_for(ack, 20)
                replied = await asyncio.wait_for(reply, 20)
                pings.append({"ackSeconds": round(acked - sent, 2), "replySeconds": round(replied - sent, 2)})
            except asyncio.TimeoutError:
                pings.append({"error": "20 秒内未收到回执或回复"})
        main_task.cancel()

    await agent.run_async()
    print("PINGS " + json.dumps(pings), flush=True)


def tagged(output: str, tag: str):
    line = next((l for l in output.splitlines() if l.startswith(tag + " ")), None)
    return json.loads(line[len(tag) + 1 :]) if line else None


def stage_mailbox(seconds: int) -> dict:
    env = {**os.environ, "INDICORP_ENV": "development", "INDICORP_AGENT_INBOUND": "mailbox"}
    server = subprocess.Popen(
        [sys.executable, __file__, "--role", "mailbox-serve", "--mailbox-seconds", str(seconds)],
        stdout=subprocess.PIPE,
        text=True,
        env=env,
    )
    if server.stdout.readline().strip() != "READY":
        server.kill()
        return {"error": "Mailbox Bureau 没有启动"}
    pinger = subprocess.run(
        [sys.executable, __file__, "--role", "mailbox-ping"], capture_output=True, text=True, env=env, timeout=MAILBOX_PINGS * 45
    )
    pings = tagged(pinger.stdout, "PINGS") or [{"error": pinger.stderr[-2000:]}]
    polling = tagged(server.communicate(timeout=seconds + 60)[0], "MAILBOX")
    ok = [p for p in pings if "replySeconds" in p]
    return {
        "pings": pings,
        "replySeconds": summarize([p["replySeconds"] for p in ok]) if ok else None,
        "pollingWarnings": polling,
    }


def print_plan(args: argparse.Namespace, stages: list[str], env: dict[str, str]) -> None:
    print("真实链路 spike 测量计划")
    print(f"1. ASI:One asi1-mini：最大输出 token {ASSET_TOKEN_CAPS} 各 {RUNS_PER_CAP} 次，记录耗时、token 每秒、限额响应头。")
    print(f"2. Cloudflare {CF_MODEL}：{'、'.join(LANGS.values())} 立场各 {STANCES_PER_LANG} 条，记录耗时，样本存文件供 Sin 抽看。")
    print("3. --register：用 AGENTVERSE_API_KEY 无头注册 11 个身份为 Mailbox Agent。")
    print(f"4. --mailbox：10 个官方身份以 Mailbox 跑 {args.mailbox_seconds} 秒，编排身份经 Agentverse 给 Blaze 发 {MAILBOX_PINGS} 次，记录往返和轮询错误。")
    print(f"本次会运行：{', '.join(stages)}")
    for stage in stages:
        missing = [key for key in REQUIRED[stage] if not env.get(key)]
        print(f"  {stage} 缺少的变量：{missing or '无'}")


async def run(args: argparse.Namespace, env: dict[str, str]) -> dict:
    report: dict = {"inference": await stage_inference(env, args.out)}
    if args.register:
        report["register"] = await stage_register(env)
    return report


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--register", action="store_true")
    parser.add_argument("--mailbox", action="store_true")
    parser.add_argument("--mailbox-seconds", type=int, default=120)
    parser.add_argument("--role", choices=["mailbox-serve", "mailbox-ping"], help=argparse.SUPPRESS)
    parser.add_argument("--out", type=Path, default=Path(__file__).resolve().parents[3] / ".workflow/sweep/spike-real")
    args = parser.parse_args()
    env = load_env()

    if args.role == "mailbox-serve":
        asyncio.run(mailbox_serve(env, args.mailbox_seconds))
        return 0
    if args.role == "mailbox-ping":
        asyncio.run(mailbox_ping(env))
        return 0
    stages = ["inference"] + (["register"] if args.register else []) + (["mailbox"] if args.mailbox else [])
    if args.dry_run:
        print_plan(args, stages, env)
        return 0

    missing = sorted({key for stage in stages for key in REQUIRED[stage] if not env.get(key)})
    if missing:
        print(f"缺少变量：{missing}。先按 G2.md 填好 services/agents/.env。", file=sys.stderr)
        return 1
    report = asyncio.run(run(args, env))
    if args.mailbox:
        report["mailbox"] = stage_mailbox(args.mailbox_seconds)
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
