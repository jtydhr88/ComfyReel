from __future__ import annotations

import json
from pathlib import Path

from ComfyReel.api.mcp_tools import TOOLS
from ComfyReel.bot.agent_host import COMFY_MCP_ALLOWED_TOOLS

LOCALES = Path(__file__).resolve().parent.parent / "src" / "locales"


def _labelled(labels: dict, name: str) -> bool:
    steps = all(labels.get(f"agent.tool.{name}.{state}") for state in ("run", "done", "fail"))
    return bool(labels.get(f"bot.tool.{name}")) or steps


def test_every_agent_tool_has_labels_in_both_languages():
    names = set(TOOLS) | set(COMFY_MCP_ALLOWED_TOOLS)
    for lang in ("zh", "en"):
        labels = {k: v for f in sorted(LOCALES.glob(f"*/{lang}.json")) for k, v in json.loads(f.read_text(encoding="utf-8")).items()}
        missing = sorted(n for n in names if not _labelled(labels, n))
        assert not missing, f"{lang}: {missing}"
