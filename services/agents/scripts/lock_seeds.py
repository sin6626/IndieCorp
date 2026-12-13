"""为 11 个身份生成 AGENT_SEED，写入被 git 忽略的 services/agents/.env。

已有种子时拒绝覆盖：种子决定 agent1q 地址，换种子等于换地址，ASI:One 要重新索引 8~24 小时。
"""

import secrets
import sys
from pathlib import Path

from uagents_core.identity import Identity

from indiecorp import IDENTITIES, seed_env_key

ENV_PATH = Path(__file__).resolve().parents[1] / ".env"


def main() -> int:
    existing = ENV_PATH.read_text() if ENV_PATH.exists() else ""
    if any(line.startswith("AGENT_SEED_") for line in existing.splitlines()):
        print(f"拒绝覆盖：{ENV_PATH} 里已有 AGENT_SEED_*。", file=sys.stderr)
        return 1

    seeds = {identity: secrets.token_hex(24) for identity in IDENTITIES}
    if existing and not existing.endswith("\n"):
        existing += "\n"
    ENV_PATH.write_text(existing + "".join(f"{seed_env_key(i)}={s}\n" for i, s in seeds.items()))
    ENV_PATH.chmod(0o600)

    for identity, seed in seeds.items():
        address = Identity.from_seed(seed, 0).address
        print(f"{identity:<13} {address}  https://agentverse.ai/agents/details/{address}/profile")
    return 0


if __name__ == "__main__":
    sys.exit(main())
