from server import PromptServer

from .. import chat_store
from . import bot_tools, canvas, canvases, cards, director_tools, workspace
from ._context import BOT_CHAT_ID, PROJECT
from .validate import validated


async def _server_info(_args: dict) -> dict:
    chat = chat_store.get_chat(BOT_CHAT_ID.get()) if BOT_CHAT_ID.get() else None
    return {
        "app": "ComfyReel",
        "project": PROJECT.get() or None,
        "chat": {"id": chat["id"], "provider": chat["provider"], "run_mode": chat["run_mode"]} if chat else None,
        "comfyui_queue_remaining": PromptServer.instance.prompt_queue.get_tasks_remaining(),
    }


TOOLS: dict[str, dict] = {
    "server_info": {
        "description": "ComfyReel status: the open project, this chat and how many ComfyUI jobs are queued.",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
        "handler": _server_info,
    },
}
TOOLS.update(canvas.TOOLS)
TOOLS.update(bot_tools.TOOLS)
TOOLS.update(workspace.TOOLS)
TOOLS.update(director_tools.TOOLS)
TOOLS.update(cards.TOOLS)
TOOLS.update(canvases.TOOLS)
TOOLS = {name: validated(name, spec) for name, spec in TOOLS.items()}
