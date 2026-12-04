import asyncio
import hashlib
import json
import logging
import os
import re
import time
import uuid
from urllib.parse import quote, urlencode, urlsplit

import aiohttp
import folder_paths
from aiohttp import web
from comfy.cli_args import args
from server import PromptServer

from ._common import app_path, bad_request, error, json_body, read_json, routes, write_json
from .models import lora_fields

PROBE = aiohttp.ClientTimeout(total=5, sock_connect=1)
TRANSFER = aiohttp.ClientTimeout(total=None, sock_connect=5, sock_read=120)
DISPATCH = aiohttp.ClientTimeout(total=15, sock_connect=1)
RELAY_S = 86400
RELAY_RETRY_S = 5
RELAY_RETRIES = 12
INFO_TTL_S = 300
PREFIX = "srv:"
ANNOTATED = re.compile(r".+ \[(input|output|temp)\]$")
HOST = re.compile(r"^[A-Za-z0-9._-]+$|^[0-9A-Fa-f:]+$")
FORWARDED = ("progress", "executing", "execution_cached", "progress_state")
PREVIEW_IMAGE, PREVIEW_WITH_METADATA = 1, 4

_dispatch = asyncio.Lock()
_relays: set[asyncio.Task] = set()
_node_infos: dict[tuple[str, str], tuple[float, dict | None]] = {}
_progress_seen: dict[str, float] = {}


def _fail(cls: type[web.HTTPException], message: str) -> web.HTTPException:
    return cls(text=json.dumps({"error": {"message": message}}), content_type="application/json")


def _file() -> str:
    return app_path("instances.json")


def list_instances() -> list[dict]:
    return read_json(_file(), [])


def _instance(iid: str) -> dict:
    found = next((i for i in list_instances() if i["id"] == iid), None)
    if found is None:
        raise _fail(web.HTTPNotFound, f"LAN instance {iid} is no longer registered")
    return found


def _local() -> dict:
    server = PromptServer.instance
    host = "127.0.0.1" if server.address in ("0.0.0.0", "::", "") else server.address
    scheme = "https" if args.tls_keyfile and args.tls_certfile else "http"
    return {"id": "local", "label": "local", "host": host, "port": server.port, "scheme": scheme}


def _base(inst: dict) -> str:
    host = f"[{inst['host']}]" if ":" in inst["host"] else inst["host"]
    return f"{inst.get('scheme', 'http')}://{host}:{inst['port']}"


def _session(timeout: aiohttp.ClientTimeout) -> aiohttp.ClientSession:
    return aiohttp.ClientSession(timeout=timeout, connector=aiohttp.TCPConnector(ssl=False))


def _address(text: str, port) -> tuple[str, int]:
    """The host and port of `text`, which may also be a pasted URL ("http://host:port/") or "host:port"."""
    url = urlsplit(text if "://" in text else f"//{text}")
    try:
        host, port = url.hostname or "", int(url.port or port)
    except (TypeError, ValueError):
        raise bad_request("port must be an integer from 1 to 65535")
    if not HOST.match(host):
        raise bad_request(f"not a host name or IP address: {text}")
    if not 0 < port < 65536:
        raise bad_request("port must be an integer from 1 to 65535")
    return host, port


def _fields(body: dict, base: dict) -> dict:
    text = str(body.get("host", base.get("host", ""))).strip()
    if not text:
        raise bad_request("host is required")
    host, port = _address(text, body.get("port", base.get("port", 8188)))
    if any(i["host"] == host and i["port"] == port and i["id"] != base.get("id") for i in list_instances()):
        raise bad_request(f"{host}:{port} is already registered")
    label = str(body.get("label") or base.get("label") or host).strip()
    return {**base, "label": label, "host": host, "port": port, "enabled": bool(body.get("enabled", base.get("enabled", True)))}


@routes.get("/comfyreel/instances")
async def get_instances(_request: web.Request) -> web.Response:
    return web.json_response({"instances": list_instances()})


@routes.post("/comfyreel/instances")
async def add_instance(request: web.Request) -> web.Response:
    item = _fields(await json_body(request), {"id": uuid.uuid4().hex[:8]})
    write_json(_file(), [*list_instances(), item])
    return web.json_response({"instance": item})


@routes.patch("/comfyreel/instances/{iid}")
async def edit_instance(request: web.Request) -> web.Response:
    item = _fields(await json_body(request), _instance(request.match_info["iid"]))
    write_json(_file(), [item if i["id"] == item["id"] else i for i in list_instances()])
    return web.json_response({"instance": item})


@routes.delete("/comfyreel/instances/{iid}")
async def delete_instance(request: web.Request) -> web.Response:
    iid = request.match_info["iid"]
    items = list_instances()
    if not any(i["id"] == iid for i in items):
        return error(f"LAN instance {iid} not found", 404)
    write_json(_file(), [i for i in items if i["id"] != iid])
    return web.json_response({"ok": True})


async def _load(session: aiohttp.ClientSession, inst: dict) -> int:
    async with session.get(f"{_base(inst)}/queue") as res:
        res.raise_for_status()
        queue = await res.json()
    return len(queue.get("queue_running") or []) + len(queue.get("queue_pending") or [])


async def _status(session: aiohttp.ClientSession, inst: dict) -> dict:
    try:
        load = await _load(session, inst)
        async with session.get(f"{_base(inst)}/models/diffusion_models") as res:
            models = await res.json() if res.ok else []
    except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as e:
        return {"id": inst["id"], "online": False, "error": str(e) or type(e).__name__}
    return {"id": inst["id"], "online": True, "queue": load, "models": [m.replace("\\", "/").rsplit("/", 1)[-1] for m in models]}


@routes.get("/comfyreel/instances/status")
async def instances_status(_request: web.Request) -> web.Response:
    async with _session(PROBE) as session:
        statuses = await asyncio.gather(*(_status(session, i) for i in list_instances() if i["enabled"]))
    return web.json_response({"statuses": statuses})


def _options(spec) -> list | None:
    if isinstance(spec, list) and spec:
        if isinstance(spec[0], list):
            return spec[0]
        if spec[0] == "COMBO" and len(spec) > 1 and isinstance(spec[1], dict):
            return spec[1].get("options")
    return None


async def _node_info(session: aiohttp.ClientSession, inst: dict, graph: dict, fresh: bool = True) -> dict:
    classes = sorted({n["class_type"] for n in graph.values()})

    async def one(class_type: str):
        key = (_base(inst), class_type)
        known = _node_infos.get(key)
        if known and not fresh and time.monotonic() - known[0] < INFO_TTL_S:
            return known[1]
        try:
            async with session.get(f"{_base(inst)}/object_info/{quote(class_type)}") as res:
                info = (await res.json()).get(class_type) if res.ok else None
        except asyncio.TimeoutError:
            if known is None or fresh:
                raise
            return known[1]
        _node_infos[key] = (time.monotonic(), info)
        return info

    found = await asyncio.gather(*(one(c) for c in classes))
    return {c: info for c, info in zip(classes, found) if info}


def _fit(graph: dict, info: dict) -> tuple[dict, list[str]]:
    out: dict = {}
    missing: list[str] = []
    for node_id, node in graph.items():
        spec = info.get(node["class_type"])
        if spec is None:
            missing.append(node["class_type"])
            out[node_id] = node
            continue
        specs = {**spec["input"].get("required", {}), **spec["input"].get("optional", {})}
        inputs = {}
        for name, value in node["inputs"].items():
            options = _options(specs.get(name))
            if isinstance(value, str) and options is not None and value not in options and not ANNOTATED.match(value):
                names = {o.replace("\\", "/"): o for o in options if isinstance(o, str)}
                match = names.get(value.replace("\\", "/")) or next((o for k, o in names.items() if k.rsplit("/", 1)[-1] == value), None)
                if match is None:
                    missing.append(value)
                else:
                    value = match
            inputs[name] = value
        out[node_id] = {**node, "inputs": inputs}
    return out, missing


async def _candidate(session: aiohttp.ClientSession, inst: dict, graph: dict):
    try:
        load = await _load(session, inst)
        fitted, missing = _fit(graph, await _node_info(session, inst, graph, fresh=False))
        if missing:
            fitted, missing = _fit(graph, await _node_info(session, inst, graph))
    except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as e:
        logging.info("[ComfyReel] skipping %s for dispatch: %s", inst["label"], e)
        return None
    return load, inst, fitted, missing


async def _pick(graph: dict) -> tuple[dict, dict]:
    targets = [_local(), *(i for i in list_instances() if i["enabled"])]
    async with _session(DISPATCH) as session:
        found = [c for c in await asyncio.gather(*(_candidate(session, t, graph) for t in targets)) if c]
    fits = [c for c in found if not c[3]]
    if fits:
        _, inst, fitted, _ = min(fits, key=lambda c: c[0])
        return inst, fitted
    local = next((c for c in found if c[1]["id"] == "local"), None)
    if local is None:
        raise _fail(web.HTTPBadGateway, "no ComfyUI instance is reachable")
    return local[1], local[2]


@routes.get("/comfyreel/remote/object_info/{iid}/{class_type}")
async def remote_object_info(request: web.Request) -> web.Response:
    inst = _instance(request.match_info["iid"])
    class_type = request.match_info["class_type"]
    try:
        async with _session(PROBE) as session:
            async with session.get(f"{_base(inst)}/object_info/{quote(class_type)}") as res:
                return web.json_response(await res.json() if res.ok else {}, status=200 if res.ok else res.status)
    except (aiohttp.ClientError, asyncio.TimeoutError) as e:
        raise _fail(web.HTTPBadGateway, f"cannot reach {inst['label']} ({inst['host']}:{inst['port']}): {e}")


_lora_fields: dict[tuple[str, str, float | None], dict | None] = {}
_METADATA_AT_ONCE = 8
_LISTING = aiohttp.ClientTimeout(total=60, sock_connect=1)


async def _json(session: aiohttp.ClientSession, url: str, **params) -> object:
    async with session.get(url, params=params or None) as res:
        return await res.json(content_type=None) if res.ok else None


async def _remote_loras(session: aiohttp.ClientSession, inst: dict) -> list[dict]:
    base = _base(inst)
    names = await _json(session, f"{base}/models/loras")
    listed = await _json(session, f"{base}/experiment/models/loras")
    stamps = {str(m.get("name", "")).replace("\\", "/"): m.get("modified") for m in listed if isinstance(m, dict)} if isinstance(listed, list) else {}
    gate = asyncio.Semaphore(_METADATA_AT_ONCE)

    async def one(name: str) -> dict:
        key = (base, name, stamps.get(name.replace("\\", "/")))
        if key not in _lora_fields:
            try:
                async with gate:
                    meta = await _json(session, f"{base}/view_metadata/loras", filename=name) if name.endswith(".safetensors") else None
            except (aiohttp.ClientError, asyncio.TimeoutError, ValueError):
                return {"name": name, "meta": None}
            _lora_fields[key] = lora_fields(meta)
        return {"name": name, "meta": _lora_fields[key]}

    return list(await asyncio.gather(*(one(n) for n in names if isinstance(n, str)))) if isinstance(names, list) else []


@routes.get("/comfyreel/remote/loras/{iid}")
async def remote_loras(request: web.Request) -> web.Response:
    """The instance's LoRAs with the metadata fields that name their base model, cached per file and modification time."""
    inst = _instance(request.match_info["iid"])
    try:
        async with _session(_LISTING) as session:
            return web.json_response(await _remote_loras(session, inst))
    except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as e:
        raise _fail(web.HTTPBadGateway, f"cannot reach {inst['label']} ({inst['host']}:{inst['port']}): {e}")


def _upload_name(path: str) -> str:
    stat = os.stat(path)
    digest = hashlib.sha1(f"{path}:{stat.st_mtime_ns}:{stat.st_size}".encode()).hexdigest()[:12]
    return f"{digest}-{os.path.basename(path)}"


async def _upload_one(session: aiohttp.ClientSession, inst: dict, value: str, uploaded: dict[str, str]) -> str:
    path = folder_paths.get_annotated_filepath(value)
    if value not in uploaded and os.path.isfile(path):
        form = aiohttp.FormData()
        form.add_field("subfolder", "comfyreel")
        form.add_field("type", "input")
        form.add_field("overwrite", "true")
        with open(path, "rb") as f:
            form.add_field("image", f, filename=_upload_name(path), content_type="application/octet-stream")
            async with session.post(f"{_base(inst)}/upload/image", data=form) as res:
                if res.status != 200:
                    raise _fail(web.HTTPBadGateway, f"uploading {os.path.basename(path)} to {inst['label']} failed: {res.status}")
                info = await res.json()
        uploaded[value] = f"{info.get('subfolder') or 'comfyreel'}/{info['name']} [input]"
    return uploaded.get(value, value)


async def _upload_nested(session: aiohttp.ClientSession, inst: dict, data, uploaded: dict[str, str]):
    if isinstance(data, str):
        return await _upload_one(session, inst, data, uploaded) if ANNOTATED.match(data) else data
    if isinstance(data, list):
        return [await _upload_nested(session, inst, item, uploaded) for item in data]
    if isinstance(data, dict):
        return {key: await _upload_nested(session, inst, item, uploaded) for key, item in data.items()}
    return data


async def _upload_inputs(session: aiohttp.ClientSession, inst: dict, graph: dict) -> None:
    uploaded: dict[str, str] = {}
    for node in graph.values():
        for name, value in node["inputs"].items():
            if not isinstance(value, str):
                continue
            if ANNOTATED.match(value):
                node["inputs"][name] = await _upload_one(session, inst, value, uploaded)
            elif value[:1] in "{[" and " [" in value:
                try:
                    spec = json.loads(value)
                except ValueError:
                    continue
                node["inputs"][name] = json.dumps(await _upload_nested(session, inst, spec, uploaded), ensure_ascii=False)


def _preview(frame: bytes, prompt_id: str) -> bytes | None:
    """A remote latent preview (legacy frame: event, image type, image) re-tagged with the local prompt id."""
    if len(frame) < 8 or int.from_bytes(frame[:4], "big") != PREVIEW_IMAGE:
        return None
    mime = "image/png" if int.from_bytes(frame[4:8], "big") == 2 else "image/jpeg"
    meta = json.dumps({"prompt_id": prompt_id, "image_type": mime}).encode()
    return len(meta).to_bytes(4, "big") + meta + frame[8:]


async def _forward_progress(ws: aiohttp.ClientWebSocketResponse, inst: dict, remote: asyncio.Future, client_id: str) -> bool:
    remote_id = await remote
    prompt_id = f"{PREFIX}{inst['id']}:{remote_id}"
    running = False
    async for msg in ws:
        if msg.type == aiohttp.WSMsgType.BINARY:
            # legacy previews carry no prompt id: take them only while the remote runs this prompt
            if running and client_id and (preview := _preview(msg.data, prompt_id)):
                await PromptServer.instance.send_bytes(PREVIEW_WITH_METADATA, preview, client_id)
            continue
        if msg.type != aiohttp.WSMsgType.TEXT:
            continue
        event = json.loads(msg.data)
        data = event.get("data")
        if event.get("type") == "executing" and isinstance(data, dict):
            running = data.get("prompt_id") == remote_id and data.get("node") is not None
        if not isinstance(data, dict) or data.get("prompt_id") != remote_id:
            continue
        if event.get("type") in FORWARDED:
            if event["type"] == "progress" and data.get("max"):
                _progress_seen[prompt_id] = data.get("value", 0) / data["max"]
            PromptServer.instance.send_sync(event["type"], {**data, "prompt_id": prompt_id})
        elif event.get("type") in ("execution_success", "execution_error", "execution_interrupted"):
            return True
    return False


async def _still_queued(session: aiohttp.ClientSession, inst: dict, remote_id: str) -> bool:
    for _ in range(RELAY_RETRIES):
        await asyncio.sleep(RELAY_RETRY_S)
        try:
            async with session.get(f"{_base(inst)}/queue", timeout=PROBE) as res:
                return _queued(await res.json(), remote_id)
        except (aiohttp.ClientError, asyncio.TimeoutError, ValueError):
            continue
    return False


async def _follow(session: aiohttp.ClientSession, inst: dict, client_id: str, connected: asyncio.Future, remote: asyncio.Future, local_client: str) -> None:
    url = f"{_base(inst).replace('http', 'ws', 1)}/ws?clientId={client_id}"
    while True:
        try:
            ws = await session.ws_connect(url, heartbeat=30)
        except aiohttp.ClientError as e:
            logging.info("[ComfyReel] no progress from %s: %s", inst["label"], e)
            ws = None
        finally:
            if not connected.done():
                connected.set_result(None)
        if ws is not None:
            async with ws:
                if await _forward_progress(ws, inst, remote, local_client):
                    return
        if not await _still_queued(session, inst, await remote):
            return


async def _relay(inst: dict, client_id: str, connected: asyncio.Future, remote: asyncio.Future, local_client: str) -> None:
    try:
        async with _session(TRANSFER) as session:
            await asyncio.wait_for(_follow(session, inst, client_id, connected, remote, local_client), RELAY_S)
    except asyncio.TimeoutError:
        pass
    finally:
        if remote.done() and not remote.cancelled():
            _progress_seen.pop(f"{PREFIX}{inst['id']}:{remote.result()}", None)


async def _submit_remote(inst: dict, graph: dict, local_client: str) -> web.Response:
    client_id = f"comfyreel-{uuid.uuid4().hex[:12]}"
    loop = asyncio.get_running_loop()
    connected, remote = loop.create_future(), loop.create_future()
    relay = asyncio.create_task(_relay(inst, client_id, connected, remote, local_client))
    _relays.add(relay)
    relay.add_done_callback(_relays.discard)
    try:
        async with _session(TRANSFER) as session:
            await _upload_inputs(session, inst, graph)
            await connected
            # ask for latent previews even where the instance starts without --preview-method
            sent = {"prompt": graph, "client_id": client_id, "extra_data": {"preview_method": "auto"}}
            async with session.post(f"{_base(inst)}/prompt", json=sent) as res:
                body = await res.json(content_type=None)
    except aiohttp.ClientError as e:
        relay.cancel()
        raise _fail(web.HTTPBadGateway, f"cannot reach {inst['label']} ({inst['host']}:{inst['port']}): {e}")
    except BaseException:
        relay.cancel()
        raise
    if res.status >= 400:
        relay.cancel()
        return web.json_response({**body, "instance": inst["id"]} if isinstance(body, dict) else body, status=res.status)
    remote.set_result(body["prompt_id"])
    relay.set_name(f"{PREFIX}{inst['id']}:{body['prompt_id']}")
    return web.json_response({"prompt_id": f"{PREFIX}{inst['id']}:{body['prompt_id']}", "instance": inst["label"]})


async def _submit_local(inst: dict, graph: dict, client_id: str, user: str | None) -> web.Response:
    headers = {"Comfy-User": user} if user else {}
    async with _session(TRANSFER) as session:
        async with session.post(f"{_base(inst)}/prompt", json={"prompt": graph, "client_id": client_id}, headers=headers) as res:
            body = await res.json(content_type=None)
    if res.status >= 400:
        return web.json_response({**body, "instance": inst["id"]} if isinstance(body, dict) else body, status=res.status)
    return web.json_response({"prompt_id": body["prompt_id"], "instance": inst["label"]})


@routes.post("/comfyreel/remote/prompt")
async def remote_prompt(request: web.Request) -> web.Response:
    body = await json_body(request)
    graph = body.get("prompt")
    if not isinstance(graph, dict):
        return error("prompt must be an object", 400)
    target = str(body.get("target") or "auto")
    async with _dispatch:
        if target == "auto":
            inst, fitted = await _pick(graph)
        else:
            inst = _instance(target)
            try:
                async with _session(PROBE) as session:
                    fitted, _ = _fit(graph, await _node_info(session, inst, graph))
            except (aiohttp.ClientError, asyncio.TimeoutError) as e:
                raise _fail(web.HTTPBadGateway, f"cannot reach {inst['label']} ({inst['host']}:{inst['port']}): {e}")
        client_id = str(body.get("client_id") or "")
        if inst["id"] == "local":
            return await _submit_local(inst, fitted, client_id, request.headers.get("Comfy-User"))
        return await _submit_remote(inst, fitted, client_id)


def _slug(text: str) -> str:
    return re.sub(r"[^\w.-]+", "_", text).strip("_") or "lan"


async def _download(session: aiohttp.ClientSession, inst: dict, remote_id: str, item: dict) -> dict:
    kind = item.get("type") if item.get("type") in ("output", "temp") else "output"
    subfolder = item.get("subfolder", "")
    stem, ext = os.path.splitext(os.path.basename(item["filename"]))
    filename = f"{stem.rstrip('_')}_{_slug(inst['label'])}-{remote_id[:8]}{ext}"
    root = os.path.abspath(folder_paths.get_directory_by_type(kind))
    path = os.path.abspath(os.path.join(root, subfolder, filename))
    if os.path.commonpath([root, path]) != root:
        raise _fail(web.HTTPBadGateway, f"unexpected output path {item['filename']}")
    if not os.path.isfile(path):
        query = urlencode({"filename": item["filename"], "subfolder": subfolder, "type": item.get("type", "output")})
        async with session.get(f"{_base(inst)}/view?{query}") as res:
            res.raise_for_status()
            data = await res.read()
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path + ".part", "wb") as f:
            f.write(data)
        os.replace(path + ".part", path)
    return {**item, "filename": filename, "subfolder": subfolder, "type": kind}


def _is_result(item) -> bool:
    return isinstance(item, dict) and "filename" in item and item.get("type") != "input"


def _queued(queue: dict, remote_id: str) -> bool:
    return any(len(e) > 1 and e[1] == remote_id for e in (queue.get("queue_running") or []) + (queue.get("queue_pending") or []))


def _progress(queue: dict, remote_id: str) -> dict:
    running = queue.get("queue_running") or []
    waiting = [e[1] for e in sorted(queue.get("queue_pending") or [], key=lambda e: e[0]) if len(e) > 1]
    if remote_id not in waiting:
        return {"completed": False, "status_str": "running", "messages": []}
    return {"completed": False, "status_str": "pending", "messages": [], "ahead": len(running) + waiting.index(remote_id)}


@routes.get("/comfyreel/remote/history/{iid}/{pid}")
async def remote_history(request: web.Request) -> web.Response:
    inst = _instance(request.match_info["iid"])
    remote_id = request.match_info["pid"]
    prompt_id = f"{PREFIX}{inst['id']}:{remote_id}"
    try:
        async with _session(TRANSFER) as session:
            async with session.get(f"{_base(inst)}/history/{remote_id}") as res:
                entry = (await res.json()).get(remote_id)
            if entry is None:
                async with session.get(f"{_base(inst)}/queue") as res:
                    queue = await res.json()
                if not _queued(queue, remote_id):
                    return web.json_response({})
                status = _progress(queue, remote_id)
                if prompt_id in _progress_seen and status["status_str"] == "running":
                    status["progress"] = _progress_seen[prompt_id]
                return web.json_response({prompt_id: {"status": status, "outputs": {}}})
            outputs: dict = {}
            for node_id, out in (entry.get("outputs") or {}).items():
                outputs[node_id] = {}
                for key, items in out.items():
                    if isinstance(items, list):
                        items = [await _download(session, inst, remote_id, it) if _is_result(it) else it for it in items]
                    outputs[node_id][key] = items
    except aiohttp.ClientError as e:
        raise _fail(web.HTTPBadGateway, f"cannot reach {inst['label']} ({inst['host']}:{inst['port']}): {e}")
    return web.json_response({prompt_id: {**entry, "outputs": outputs}})


@routes.post("/comfyreel/remote/cancel/{iid}/{pid}")
async def remote_cancel(request: web.Request) -> web.Response:
    inst = _instance(request.match_info["iid"])
    remote_id = request.match_info["pid"]
    async with _session(PROBE) as session:
        async with session.get(f"{_base(inst)}/queue") as res:
            queue = await res.json()
        if any(len(e) > 1 and e[1] == remote_id for e in queue.get("queue_running") or []):
            await session.post(f"{_base(inst)}/interrupt", json={"prompt_id": remote_id})
        elif _queued(queue, remote_id):
            await session.post(f"{_base(inst)}/queue", json={"delete": [remote_id]})
            for relay in _relays:
                if relay.get_name() == f"{PREFIX}{inst['id']}:{remote_id}":
                    relay.cancel()
    return web.json_response({})


@routes.get("/comfyreel/remote/active/{iid}/{pid}")
async def remote_active(request: web.Request) -> web.Response:
    """Whether a job is still queued or running on its instance: a cancelled job shows as cancelling until this says no."""
    inst = _instance(request.match_info["iid"])
    try:
        async with _session(PROBE) as session, session.get(f"{_base(inst)}/queue") as res:
            queue = await res.json()
    except aiohttp.ClientError as e:
        raise _fail(web.HTTPBadGateway, f"cannot reach {inst['label']} ({inst['host']}:{inst['port']}): {e}")
    return web.json_response({"active": _queued(queue, request.match_info["pid"])})
