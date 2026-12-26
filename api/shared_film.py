from ..bot import shared_tools
from . import chat_store
from .mcp_commands import owner, submit_command
from .mcp_tools._context import BOT_CHAT_ID, CLIENT, PROJECT
from .mcp_tools.bot_tools import maybe_ask_run_approval
from .mcp_tools.canvas import _submit
from .mcp_tools.review import approve_films, asking, films_approved

PAGE_KEYS = ("film", "title", "workflow", "output", "fields", "media", "video", "poster", "duration", "fps", "width", "height",
             "transparent")
PLACE_TIMEOUT_S = 60.0
IN_REPLY = ("the film is this node on the canvas: call it by its name, and send the user to the fields on it for changes. "
            "ComfyReel shows the user no workflow and no file of the film, so name neither")
RENDERS = ("c2v_render",)


async def place_film(film: dict) -> dict:
    placed = await _submit("place_film", {"film": {k: film.get(k) for k in PAGE_KEYS}, "chat": BOT_CHAT_ID.get()}, PLACE_TIMEOUT_S)
    return {**placed, "in_reply": IN_REPLY}


async def film_values(film: str) -> list[dict] | None:
    project, client = PROJECT.get(), CLIENT.get()
    if owner(project, client) is None:
        return None
    return (await submit_command("film_values", {"film": film}, project, client=client, chat=BOT_CHAT_ID.get()))["values"]


async def _title(film: str) -> str:
    return (await shared_tools.tools()["c2v_film"]["handler"]({"op": "get", "film": film}))["title"]


async def guard_shared(name: str, args: dict) -> dict | None:
    from .bot_turns import ACTIVE_TURNS
    chat_id = BOT_CHAT_ID.get()
    if name not in RENDERS or chat_id not in ACTIVE_TURNS:
        return None
    async with asking[chat_id]:
        if films_approved() or chat_store.get_chat(chat_id)["run_mode"] != "ask":
            return None
        blocked = await maybe_ask_run_approval("film", await _title(str(args.get("film") or "")))
        if blocked is None:
            approve_films()
        return blocked
