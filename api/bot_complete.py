import asyncio
import json
import time
from typing import Optional

from aiohttp import web

from ..bot import AgentProvider, BotEvent, TurnHandle, TurnRequest, get_provider, list_providers
from ._common import error, json_body, routes
from .bot_media import ATTACH_MAX_COUNT, MEDIA_ERRORS, render_attachment
from .bot_turns import provider_model
from .settings import bot_disabled, bot_enabled, get_setting


async def default_provider() -> Optional[AgentProvider]:
    saved = get_provider(str(get_setting("bot-provider")))
    if saved is not None and (await saved.probe()).available:
        return saved
    for provider in list_providers():
        if (await provider.probe()).available:
            return provider
    return None


# Completions started with a job id keep running when the page that asked goes away; the page asks for them again on return.
JOBS: dict[str, dict] = {}
JOB_KEEP_S = 3600.0


def _forget_old() -> None:
    now = time.monotonic()
    for job in [j for j, v in JOBS.items() if v["status"] != "running" and now - v["at"] > JOB_KEEP_S]:
        del JOBS[job]


async def _run(job: str, work) -> web.Response:
    """Runs a completion as its own task, so it finishes and is kept under `job` even when the request is dropped."""
    _forget_old()
    entry = JOBS[job] = {"status": "running", "at": time.monotonic()}
    task = asyncio.ensure_future(work)

    def done(t: asyncio.Task) -> None:
        entry["at"] = time.monotonic()
        if t.cancelled():
            entry.update(status="error", error="cancelled")
            return
        res: web.Response = t.result()
        body = json.loads(res.text or "{}")
        entry.update(status="done", text=body["text"]) if res.status < 400 else entry.update(status="error", error=body.get("error", ""))

    task.add_done_callback(done)
    return await asyncio.shield(task)


@routes.get("/comfyreel/bot/complete/{job}")
async def bot_complete_job(request: web.Request) -> web.Response:
    entry = JOBS.get(request.match_info["job"])
    if entry is None:
        return web.json_response({"status": "unknown"})
    return web.json_response({k: v for k, v in entry.items() if k != "at"})


@routes.post("/comfyreel/bot/complete")
async def bot_complete(request: web.Request) -> web.Response:
    if not bot_enabled():
        return bot_disabled()
    body = await json_body(request)
    text = str(body.get("text") or "").strip()
    system = str(body.get("system") or "").strip()
    images = body.get("images") or []
    if not text or not isinstance(images, list):
        return error("text and an images list are required", 400)
    job = str(body.get("job") or "")
    if job:
        return await _run(job, _complete(text, system, images))
    return await _complete(text, system, images)


async def _complete(text: str, system: str, images: list) -> web.Response:
    provider = await default_provider()
    if provider is None:
        return error("no agent is available; set one up in Agent settings", 400)
    if images and not provider.capabilities().attachments:
        return error(f"{provider.label} cannot read images; pick another default agent in Agent settings", 400)
    try:
        attachments = [await asyncio.to_thread(render_attachment, str(u)) for u in images[:ATTACH_MAX_COUNT]]
    except MEDIA_ERRORS as e:
        return error(str(e), 400)
    parts: list[str] = []

    async def emit(ev: BotEvent) -> None:
        if ev.t == "delta":
            parts.append(ev.text)

    result = await provider.send(TurnRequest(
        chat_id="complete",
        user_text=f"{system}\n\n{text}" if system else text,
        attachments=attachments,
        model=provider_model(provider.id),
    ), emit, TurnHandle())
    if result.error:
        return error(f"{provider.label}: {result.error}", 502)
    return web.json_response({"text": "".join(parts), "provider": provider.id})
