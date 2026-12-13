OFFICIAL_AGENTS = ("atlas", "mira", "blaze", "juno", "lex", "pip", "rex", "nova", "forge", "roast")
ORCHESTRATOR = "orchestrator"
IDENTITIES = (*OFFICIAL_AGENTS, ORCHESTRATOR)


def seed_env_key(identity: str) -> str:
    return f"AGENT_SEED_{identity.upper()}"
