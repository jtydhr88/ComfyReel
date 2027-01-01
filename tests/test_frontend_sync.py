from __future__ import annotations

from pathlib import Path

from ComfyReel.api.mcp_tools import canvas

COMMANDS = Path(__file__).resolve().parent.parent / "src" / "agent" / "commands"
FILM_COMMANDS = {"film_values", "place_film"}


def test_every_relayed_tool_has_a_page_command():
    pages = {p.stem for p in COMMANDS.glob("*.ts") if not p.name.endswith(".test.ts")}
    assert pages == set(canvas.TOOLS) | FILM_COMMANDS
