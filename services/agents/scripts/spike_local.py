"""本地 spike：零密钥验证 TechStack 3.2 的进程模型，结果写进 services/agents/README.md。

    uv run python scripts/spike_local.py [--api-port 8000] [--bureau-port 8011] [--probe-port 8102]

逐项实测：
1. 11 个 Agent 加 FastAPI 在同一事件循环冷启动的耗时和常驻内存（RSS）。
2. 同进程往返：编排身份经同进程分发给 Blaze 发 ChatMessage，收回执和回复。
3. 跨进程 HTTP 往返：第二个进程里的普通 uAgent 用 RulesBasedResolver 指向 Bureau 的 /submit 给 Blaze 发消息。
4. 发 SIGTERM 后 10 秒内干净退出。

全部用一次性种子，不读 .env。子进程按本地模式启动（INDICORP_ENV=development、
INDICORP_AGENT_INBOUND=none），由 indiecorp.local_isolation 保证不连 Fetch.ai 链和 Agentverse。
"""

import argparse
import asyncio
import json
import os
import secrets
import signal
import socket
import subprocess
import sys
import time
from datetime import datetime, timezone
from uuid import uuid4

import httpx
import uvicorn
from fastapi import FastAPI
from uagents import Agent, Bureau, Context, Protocol
from uagents.resolver import RulesBasedResolver
from uagents_core.contrib.protocols.chat import (
    ChatAcknowledgement,
    ChatMessage,
    MetadataContent,
    TextContent,
    chat_protocol_spec,
)
from uagents_core.identity import Identity

from indiecorp import OFFICIAL_AGENTS, ORCHESTRATOR
from indiecorp.local_isolation import isolate_if_local, make_agent as build_agent

SIGTERM_BUDGET_SECONDS = 10
PROBE_TIMEOUT_SECONDS = 30
LOCAL_ENV = {"INDICORP_ENV": "development", "INDICORP_AGENT_INBOUND": "none"}


def now() -> datetime:
    return datetime.now(timezone.utc)


def make_agent(name: str, seed: str, *, port: int | None = None, resolve=None) -> Agent:
    return build_agent(
        name=name,
        seed=seed,
        port=port,
        resolve=resolve,
        handle_messages_concurrently=True,
        publish_agent_details=False,
        enable_agent_inspector=False,
        shutdown_timeout=5,
        log_level="WARNING",
    )


def official_protocol() -> Protocol:
    proto = Protocol(spec=chat_protocol_spec)

    @proto.on_message(ChatMessage)
    async def on_chat(ctx: Context, sender: str, msg: ChatMessage):
        await ctx.send(sender, ChatAcknowledgement(timestamp=now(), acknowledged_msg_id=msg.msg_id))
        await ctx.send(
            sender,
            ChatMessage(
                timestamp=now(),
                msg_id=uuid4(),
                content=[
                    TextContent(type="text", text=f"pong from {ctx.agent.name}"),
                    MetadataContent(type="metadata", metadata={"status": "ok"}),
                ],
            ),
        )

    @proto.on_message(ChatAcknowledgement)
    async def on_ack(_ctx: Context, _sender: str, _msg: ChatAcknowledgement):
        pass

    return proto


def waiting_protocol(acks: dict, replies: dict) -> Protocol:
    """发起方的协议：回执按 msg_id 对上，回复按发送方地址对上（spike 里每个目标只有 1 个在途请求）。"""
    proto = Protocol(spec=chat_protocol_spec)

    @proto.on_message(ChatAcknowledgement)
    async def on_ack(_ctx: Context, _sender: str, msg: ChatAcknowledgement):
        future = acks.pop(msg.acknowledged_msg_id, None)
        if future and not future.done():
            future.set_result(time.perf_counter())

    @proto.on_message(ChatMessage)
    async def on_reply(_ctx: Context, sender: str, msg: ChatMessage):
        future = replies.pop(sender, None)
        if future and not future.done():
            text = next((c.text for c in msg.content if isinstance(c, TextContent)), "")
            future.set_result((time.perf_counter(), text))

    return proto


async def ping(ctx: Context, destination: str, acks: dict, replies: dict) -> dict:
    loop = asyncio.get_running_loop()
    msg = ChatMessage(timestamp=now(), msg_id=uuid4(), content=[TextContent(type="text", text="ping")])
    acks[msg.msg_id] = ack = loop.create_future()
    replies[destination] = reply = loop.create_future()
    sent_at = time.perf_counter()
    await ctx.send(destination, msg)
    acked_at = await asyncio.wait_for(ack, 5)
    replied_at, text = await asyncio.wait_for(reply, 5)
    return {
        "ackMs": round((acked_at - sent_at) * 1000, 1),
        "replyMs": round((replied_at - sent_at) * 1000, 1),
        "text": text,
    }


def install_noop_signal_handlers() -> None:
    """uvicorn 0.56 在 serve() 返回后会对捕获到的信号调用 signal.raise_signal。

    若原处理器是系统默认，SIGTERM 会在 Bureau 收尾前直接杀死进程。先装一个空处理器，
    uvicorn 恢复它之后再抛出的信号就不会终止进程，由下面的代码完成 Bureau 的有序关停。
    """
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: None)


async def serve(api_port: int, bureau_port: int, probe_address: str, probe_port: int) -> None:
    main_started = time.perf_counter()
    install_noop_signal_handlers()

    acks: dict = {}
    replies: dict = {}
    officials = {}
    for name in OFFICIAL_AGENTS:
        resolve = None
        if name == "blaze":
            resolve = RulesBasedResolver({probe_address: f"http://127.0.0.1:{probe_port}/submit"})
        agent = make_agent(name, secrets.token_hex(24), resolve=resolve)
        agent.include(official_protocol())
        officials[name] = agent

    orchestrator = make_agent(ORCHESTRATOR, secrets.token_hex(24))
    orchestrator.include(waiting_protocol(acks, replies))
    orchestrator_ctx: asyncio.Future = asyncio.get_running_loop().create_future()

    @orchestrator.on_event("startup")
    async def keep_context(ctx: Context):
        orchestrator_ctx.set_result(ctx)

    bureau = Bureau(
        agents=[*officials.values(), orchestrator],
        port=bureau_port,
        loop=asyncio.get_running_loop(),
        shutdown_timeout=5,
        log_level="WARNING",
    )

    app = FastAPI()

    @app.get("/spike/roundtrip")
    async def roundtrip():
        return await ping(await orchestrator_ctx, officials["blaze"].address, acks, replies)

    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=api_port, log_level="warning", lifespan="off"))

    async def report_ready():
        while not server.started:
            await asyncio.sleep(0.01)
        while True:
            try:
                _, writer = await asyncio.open_connection("127.0.0.1", bureau_port)
                writer.close()
                break
            except OSError:
                await asyncio.sleep(0.01)
        await orchestrator_ctx
        ready_at = time.perf_counter()
        print(
            "READY "
            + json.dumps(
                {
                    "agents": len(officials) + 1,
                    "blaze": officials["blaze"].address,
                    "sinceMainMs": round((ready_at - main_started) * 1000),
                }
            ),
            flush=True,
        )

    # Bureau 内部的 ASGIServer 也是一个 uvicorn.Server，两个 server 都会接管 SIGTERM，
    # 收到后依次退出并把信号传给上一个处理器，最后落到上面装的空处理器上。
    # Bureau 的 server 一停，run_async 就进入 finally 关停全部 Agent，并取消包括 FastAPI 在内的其余任务，
    # 所以 Bureau 必须跑在主任务里；FastAPI 关掉 lifespan，被取消时没有残留的 lifespan 任务。
    serve_task = asyncio.create_task(server.serve())
    asyncio.create_task(report_ready())
    await bureau.run_async()
    await asyncio.gather(serve_task, return_exceptions=True)


async def probe(bureau_port: int, probe_port: int, seed: str, blaze_address: str) -> None:
    acks: dict = {}
    replies: dict = {}
    agent = make_agent(
        "probe",
        seed,
        port=probe_port,
        resolve=RulesBasedResolver({blaze_address: f"http://127.0.0.1:{bureau_port}/submit"}),
    )
    agent.include(waiting_protocol(acks, replies))
    main_task = asyncio.current_task()
    result: dict = {}

    @agent.on_event("startup")
    async def send_ping(ctx: Context):
        try:
            result.update(await ping(ctx, blaze_address, acks, replies))
        except Exception as ex:
            result["error"] = repr(ex)
        main_task.cancel()

    await agent.run_async()
    print("PROBE " + json.dumps(result), flush=True)


def port_in_use(port: int) -> bool:
    with socket.socket() as sock:
        return sock.connect_ex(("127.0.0.1", port)) == 0


def read_tagged_line(proc: subprocess.Popen, tag: str, timeout: float) -> dict:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        line = proc.stdout.readline()
        if not line:
            break
        if line.startswith(tag + " "):
            return json.loads(line[len(tag) + 1 :])
    raise RuntimeError(f"{timeout}s 内没等到 {tag} 输出，子进程退出码 {proc.poll()}")


def external_connections(pid: int) -> list[str]:
    """列出进程的非本机 TCP 连接，用来证明本地隔离没有联网。"""
    out = subprocess.run(["lsof", "-nP", "-a", "-p", str(pid), "-iTCP"], capture_output=True, text=True).stdout
    local = ("127.0.0.1", "[::1]", "localhost", "*:")
    return [line for line in out.splitlines()[1:] if not any(tag in line.split()[8] for tag in local)]


def run_harness(args: argparse.Namespace) -> int:
    busy = [p for p in (args.api_port, args.bureau_port, args.probe_port) if port_in_use(p)]
    if busy:
        print(f"端口被占用：{busy}。换用 --api-port、--bureau-port、--probe-port。", file=sys.stderr)
        return 1

    env = {**os.environ, **LOCAL_ENV}
    probe_seed = secrets.token_hex(24)
    probe_address = Identity.from_seed(probe_seed, 0).address
    ports = ["--api-port", str(args.api_port), "--bureau-port", str(args.bureau_port), "--probe-port", str(args.probe_port)]
    results: dict = {}

    spawned_at = time.perf_counter()
    server = subprocess.Popen(
        [sys.executable, __file__, "serve", *ports, "--probe-address", probe_address],
        stdout=subprocess.PIPE,
        text=True,
        env=env,
    )
    try:
        ready = read_tagged_line(server, "READY", 60)
        rss_kb = int(subprocess.run(["ps", "-o", "rss=", "-p", str(server.pid)], capture_output=True, text=True).stdout)
        results["1_cold_start"] = {
            **ready,
            "spawnToReadyMs": round((time.perf_counter() - spawned_at) * 1000),
            "rssMb": round(rss_kb / 1024, 1),
            "externalConnections": external_connections(server.pid),
        }
    except RuntimeError as ex:
        results["1_cold_start"] = {"error": str(ex)}

    if "error" not in results["1_cold_start"]:
        try:
            with httpx.Client(timeout=10) as client:
                url = f"http://127.0.0.1:{args.api_port}/spike/roundtrip"
                results["2_in_process"] = [client.get(url).json() for _ in range(3)]
        except httpx.HTTPError as ex:
            results["2_in_process"] = [{"error": repr(ex)}]

        try:
            prober = subprocess.run(
                [sys.executable, __file__, "probe", *ports, "--probe-seed", probe_seed, "--blaze-address", ready["blaze"]],
                capture_output=True,
                text=True,
                timeout=PROBE_TIMEOUT_SECONDS,
                env=env,
            )
            line = next((l for l in prober.stdout.splitlines() if l.startswith("PROBE ")), None)
            results["3_cross_process"] = json.loads(line[6:]) if line else {"error": prober.stderr[-2000:]}
        except subprocess.TimeoutExpired:
            results["3_cross_process"] = {"error": f"探针 {PROBE_TIMEOUT_SECONDS} 秒内没有完成往返"}

    signalled_at = time.perf_counter()
    server.send_signal(signal.SIGTERM)
    try:
        exit_code = server.wait(timeout=SIGTERM_BUDGET_SECONDS)
        results["4_sigterm"] = {"exitCode": exit_code, "exitSeconds": round(time.perf_counter() - signalled_at, 2)}
    except subprocess.TimeoutExpired:
        server.kill()
        server.wait()
        results["4_sigterm"] = {"error": f"SIGTERM 后 {SIGTERM_BUDGET_SECONDS} 秒未退出，已强制结束"}

    results["portsReleased"] = not any(port_in_use(p) for p in (args.api_port, args.bureau_port, args.probe_port))
    print(json.dumps(results, ensure_ascii=False, indent=2))

    cold = results["1_cold_start"]
    in_process = results.get("2_in_process", [])
    sigterm = results["4_sigterm"]
    passed = {
        "1_cold_start": cold.get("agents") == 11 and cold.get("externalConnections") == [],
        "2_in_process": len(in_process) == 3 and all(r.get("text") == "pong from blaze" for r in in_process),
        "3_cross_process": results.get("3_cross_process", {}).get("text") == "pong from blaze",
        "4_sigterm": sigterm.get("exitCode") == 0 and sigterm.get("exitSeconds", 99) <= SIGTERM_BUDGET_SECONDS,
        "portsReleased": results["portsReleased"],
    }
    print(json.dumps(passed, indent=2))
    return 0 if all(passed.values()) else 1


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("role", nargs="?", default="harness", choices=["harness", "serve", "probe"])
    parser.add_argument("--api-port", type=int, default=8000)
    parser.add_argument("--bureau-port", type=int, default=int(os.environ.get("INDICORP_BUREAU_PORT", "8011")))
    parser.add_argument("--probe-port", type=int, default=8102)
    parser.add_argument("--probe-address")
    parser.add_argument("--probe-seed")
    parser.add_argument("--blaze-address")
    args = parser.parse_args()

    if args.role == "harness":
        return run_harness(args)
    if not isolate_if_local():
        print("spike_local 只在 INDICORP_ENV=development 且 INDICORP_AGENT_INBOUND=none 时运行。", file=sys.stderr)
        return 1
    if args.role == "serve":
        asyncio.run(serve(args.api_port, args.bureau_port, args.probe_address, args.probe_port))
    else:
        asyncio.run(probe(args.bureau_port, args.probe_port, args.probe_seed, args.blaze_address))
    return 0


if __name__ == "__main__":
    sys.exit(main())
