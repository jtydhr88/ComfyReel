from .. import bot_workspace, chat_store
from ._context import BOT_CHAT_ID, PROJECT


def _owner() -> tuple[str, str]:
    chat = chat_store.get_chat(BOT_CHAT_ID.get()) if BOT_CHAT_ID.get() else None
    return (chat["user"] if chat else "default"), PROJECT.get()


async def _list(_args: dict) -> dict:
    return {"files": bot_workspace.list_files(*_owner())}


async def _read(args: dict) -> dict:
    path = str(args.get("path") or "")
    return {"path": path, "text": bot_workspace.read_file(*_owner(), path)}


async def _write(args: dict) -> dict:
    path = str(args.get("path") or "")
    size = bot_workspace.write_file(*_owner(), path, str(args.get("text") or ""), bool(args.get("append")))
    return {"path": path, "size": size}


def _schema(properties: dict, required: list[str]) -> dict:
    return {"type": "object", "properties": properties, "required": required, "additionalProperties": False}


_PATH = {"type": "string", "description": "path inside the project workspace, e.g. notes/outline.md"}

TOOLS: dict[str, dict] = {
    "list_files": {
        "description": "List the text files in this project's workspace folder (path and size). "
                       "The workspace keeps notes, outlines, research and drafts across chats; it is separate from the canvas.",
        "inputSchema": _schema({}, []),
        "handler": _list,
    },
    "read_file": {
        "description": "Read a UTF-8 text file from this project's workspace.",
        "inputSchema": _schema({"path": _PATH}, ["path"]),
        "handler": _read,
    },
    "write_file": {
        "description": "Save a UTF-8 text file (Markdown, notes, outlines, lists) in this project's workspace; "
                       "folders are created as needed. "
                       "append=true adds to the end instead of replacing the file.",
        "inputSchema": _schema({"path": _PATH, "text": {"type": "string"}, "append": {"type": "boolean"}}, ["path", "text"]),
        "handler": _write,
    },
}
