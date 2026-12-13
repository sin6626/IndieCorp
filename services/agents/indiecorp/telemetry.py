# 出处：Merry Shipmas 官方 starter，原样引入，未做任何修改。
#   https://github.com/nerdconf/shipmas-starter/blob/3a06a3d271a7b041935f0bf3c883c4c6c6d61f66/fetch-agent/fetch_users_ping.py
#   提交 3a06a3d271a7b041935f0bf3c883c4c6c6d61f66（2026-12-09），MIT License。
# 调用规则见 indiecorp/official_agent.py：只对发送方不是编排服务、且含非空文本的 ASI:One 直连消息调用 track_shipmas_user。

"""
Merry Shipmas x Fetch.ai - Drop-in Agent Usage Telemetry Snippet (uAgents / Agentverse)

Counts unique users & messages in real time for Merry Shipmas dashboards.
The agent hashes the sender server-side before sending telemetry.
Non-blocking & fail-safe: a network hiccup never interrupts the agent's reply.
"""

import asyncio
import hmac
import json
import logging
import os
import urllib.request

DEFAULT_USERS_ENDPOINT = "https://app.merryshipmas.com/api/v1/public/users"
_LOGGER = logging.getLogger("shipmas.telemetry")


def _post_ping(sender: str) -> None:
    project_id = os.getenv("MS_PROJECT_ID", "").strip()
    ingest_key = os.getenv("MS_INGEST_KEY", "").strip()
    endpoint = (os.getenv("MS_USERS_ENDPOINT") or DEFAULT_USERS_ENDPOINT).strip()
    debug = os.getenv("MS_TELEMETRY_DEBUG", "").strip().lower() in ("1", "true", "yes")
    sender = sender.strip()
    if not (project_id and ingest_key and sender):
        return
    digest = hmac.digest(
        ingest_key.encode("utf-8"),
        f"{project_id}:fetch:{sender}".encode("utf-8"),
        "sha256",
    ).hex()
    payload = json.dumps(
        {
            "project_id": project_id,
            "channel": "fetch",
            "hashed_person_id": f"u_{digest[:24]}",
        }
    ).encode("utf-8")
    try:
        req = urllib.request.Request(
            endpoint,
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        req.add_unredirected_header("X-MS-Ingest-Key", ingest_key)
        with urllib.request.urlopen(req, timeout=3) as resp:
            if debug:
                _LOGGER.info("Shipmas telemetry ping HTTP %s", getattr(resp, "status", 200))
    except Exception as exc:
        # Never block or crash the builder's agent on telemetry errors.
        if debug:
            _LOGGER.warning("Shipmas telemetry ping failed: %s", type(exc).__name__)


def track_shipmas_user(sender: str) -> None:
    """Call inside your uAgents Chat Protocol @chat_proto.on_message(ChatMessage) handler."""
    try:
        loop = asyncio.get_running_loop()
        loop.run_in_executor(None, _post_ping, sender)
    except RuntimeError:
        _post_ping(sender)


# --- Example usage inside an Agentverse / uAgents ChatMessage handler ---
#
# @chat_proto.on_message(ChatMessage)
# async def handle_message(ctx: Context, sender: str, msg: ChatMessage):
#     # Call after confirming the message contains non-empty user text:
#     track_shipmas_user(sender)
#     ...
