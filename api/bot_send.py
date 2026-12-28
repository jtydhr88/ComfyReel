import asyncio
from typing import Optional

from . import chat_store
from .bot_media import ATTACH_MAX_COUNT, MEDIA_ERRORS, input_name, render_attachment, view_path
from .bot_pdf import document_text
from .bot_turns import ACTIVE_TURNS, QUEUED, begin_turn, broadcast

MEDIA_KINDS = ("image", "video")
FILM_FILES = {"model": "3D model", "lottie": "Lottie animation"}
REF_KINDS = (*MEDIA_KINDS, "audio", "pdf", *FILM_FILES)


def parse_refs(raw: object) -> list[dict]:
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise ValueError("refs must be an array")
    refs = []
    for i, item in enumerate(raw):
        if not isinstance(item, dict) or not isinstance(item.get("src"), str):
            raise ValueError(f"refs[{i}] needs src")
        kind = item.get("kind")
        refs.append({"id": str(item.get("id") or ""), "src": item["src"], "name": str(item.get("name") or ""),
                     "kind": kind if kind in REF_KINDS else "image"})
    return refs


def ref_line(i: int, r: dict) -> str:
    label = f' "{r["name"]}"' if r["name"] else ""
    if r["kind"] == "pdf":
        path = view_path(r["src"])
        text = document_text(path)
        body = text or "(no text could be extracted; read the file directly if you can)"
        return f"[Attached document {i + 1}{label}: file {path}]\n{body}"
    if r["kind"] in FILM_FILES:
        return (f'[Attached {FILM_FILES[r["kind"]]} {i + 1}{label}: file "{input_name(r["src"])}" for a film made with the c2v_ tools; '
                "it goes into the film's src as written here.]")
    target = f"node id {r['id']}" if r["id"] else "not on the canvas"
    use = "Use the node id as an input or with apply_tool." if r["id"] else f"To use it, place it with add_node kind {r['kind']} and url."
    path = f" (file {view_path(r['src'])})" if r["kind"] == "audio" else ""
    return f"[Attached {r['kind']} {i + 1}{label}: {target} — {r['src']}{path}. {use}]"


async def prepare_attachments(refs: list[dict]) -> tuple[list[dict], list[str]]:
    media = [r for r in refs if r["kind"] in MEDIA_KINDS]
    attachments, lines = [], []
    for i, r in enumerate(refs):
        try:
            if r in media[:ATTACH_MAX_COUNT]:
                attachments.append(await asyncio.to_thread(render_attachment, r["src"]))
            lines.append(await asyncio.to_thread(ref_line, i, r))
        except MEDIA_ERRORS as e:
            raise ValueError(f"could not read {r['src']} ({e})") from e
    if len(media) > ATTACH_MAX_COUNT:
        lines.append(f"[Only the first {ATTACH_MAX_COUNT} images are attached; look at the rest with view_nodes.]")
    return attachments, lines


def compose_provider_text(text: str, *, lines: list[str] = ()) -> str:
    provider_text = text or "Look at the attached images and tell me what you see."
    if lines:
        provider_text += "\n\n" + "\n".join(lines)
    return provider_text


def queue_or_begin(chat: dict, *, text: str, provider_text: str, attachments: list[dict],
                   display_blocks: list[dict], client_id: str, subagents: bool) -> tuple[dict, Optional[dict]]:
    if chat["id"] in ACTIVE_TURNS:
        user_msg = chat_store.create_message(chat_id=chat["id"], role="user", blocks=display_blocks, status="queued")
        QUEUED.setdefault(chat["id"], []).append({
            "user_msg": user_msg,
            "text": text,
            "provider_text": provider_text,
            "attachments": attachments,
            "client_id": client_id,
            "subagents": subagents,
        })
        broadcast("message_queued", {"chat_id": chat["id"], "user_message": user_msg})
        return user_msg, None
    user_msg = chat_store.create_message(chat_id=chat["id"], role="user", blocks=display_blocks)
    assistant_msg = begin_turn(chat, text=text, provider_text=provider_text,
                               attachments=attachments, user_msg=user_msg, client_id=client_id,
                               subagents=subagents)
    return user_msg, assistant_msg
