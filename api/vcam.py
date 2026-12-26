import asyncio
import datetime
import ipaddress
import json
import os
import socket
import ssl
from pathlib import Path

from aiohttp import WSMsgType, web
from comfy.cli_args import args
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID

from ._common import app_path, routes

CLOSE_UNAUTHORIZED = 4001
CLOSE_REPLACED = 4002
MAX_MESSAGE = 64 * 1024
ROLES = ("desktop", "phone")
DIST = Path(__file__).resolve().parent.parent / "dist"
CERT_DAYS = 825

SESSIONS: dict[str, dict] = {}
PHONE = {"port": None, "runner": None, "busy": []}
# the phone page tries the port after ComfyUI's, then the next few, until one is free
PHONE_TRIES = 10
PHONE_LOCK = asyncio.Lock()


def lan_ips() -> list[str]:
    try:
        infos = socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)
    except OSError:
        return []
    ips = {ipaddress.ip_address(info[4][0]) for info in infos}
    return sorted(str(ip) for ip in ips if ip.is_private and not ip.is_loopback and not ip.is_link_local)


def listens_on_lan(ips: list[str]) -> bool:
    hosts = [h.strip() for h in str(args.listen or "").split(",")]
    return any(h in ("0.0.0.0", "::") or h in ips for h in hosts)


def certificate(ips: list[str]) -> tuple[str, str]:
    cert, key = app_path("vcam", "cert.pem"), app_path("vcam", "key.pem")
    if os.path.isfile(cert) and os.path.isfile(key):
        return cert, key
    os.makedirs(os.path.dirname(cert), exist_ok=True)
    private = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "ComfyReel")])
    now = datetime.datetime.now(datetime.timezone.utc)
    sans = [x509.DNSName("localhost")] + [x509.IPAddress(ipaddress.ip_address(ip)) for ip in ips]
    built = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(private.public_key())
             .serial_number(x509.random_serial_number()).not_valid_before(now)
             .not_valid_after(now + datetime.timedelta(days=CERT_DAYS))
             .add_extension(x509.SubjectAlternativeName(sans), critical=False).sign(private, hashes.SHA256()))
    with open(key, "wb") as f:
        f.write(private.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    with open(cert, "wb") as f:
        f.write(built.public_bytes(serialization.Encoding.PEM))
    return cert, key


async def phone_index(request: web.Request) -> web.StreamResponse:
    return web.FileResponse(DIST / "index.html", headers={"Cache-Control": "no-cache"})


async def phone_socket(request: web.Request) -> web.WebSocketResponse:
    return await relay(request, "phone")


async def phone_port(ips: list[str]) -> int | None:
    async with PHONE_LOCK:
        if PHONE["port"] is None and ips and (DIST / "assets").is_dir():
            context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            context.load_cert_chain(*certificate(ips))
            app = web.Application()
            app.router.add_get("/comfyreel/", phone_index)
            app.router.add_get("/api/comfyreel/vcam/ws", phone_socket)
            app.router.add_static("/comfyreel/assets", DIST / "assets")
            runner = web.AppRunner(app, access_log=None)
            await runner.setup()
            busy = []
            for port in range(args.port + 1, args.port + 1 + PHONE_TRIES):
                try:
                    await web.TCPSite(runner, "0.0.0.0", port, ssl_context=context).start()
                except OSError:
                    busy.append(port)
                    continue
                PHONE.update(port=port, runner=runner, busy=busy)
                return port
            await runner.cleanup()
            PHONE["busy"] = busy
        return PHONE["port"]


@routes.get("/comfyreel/vcam/info")
async def vcam_info(request: web.Request) -> web.Response:
    ips = lan_ips()
    return web.json_response({"ips": ips, "port": args.port, "lan": listens_on_lan(ips),
                              "tls": bool(args.tls_keyfile and args.tls_certfile), "phone_port": await phone_port(ips),
                              "phone_busy": PHONE["busy"]})


async def _send(ws: web.WebSocketResponse | None, message: dict) -> None:
    if ws is not None and not ws.closed:
        await ws.send_str(json.dumps(message))


@routes.get("/comfyreel/vcam/ws")
async def vcam_socket(request: web.Request) -> web.WebSocketResponse:
    return await relay(request, request.query.get("role", ""))


async def relay(request: web.Request, role: str) -> web.WebSocketResponse:
    session, token = request.query.get("session", ""), request.query.get("token", "")
    ws = web.WebSocketResponse(heartbeat=20, max_msg_size=MAX_MESSAGE)
    await ws.prepare(request)
    entry = SESSIONS.get(session)
    if role not in ROLES or not session or not token or (entry and entry["token"] != token) or (not entry and role != "desktop"):
        await ws.close(code=CLOSE_UNAUTHORIZED)
        return ws
    entry = SESSIONS.setdefault(session, {"token": token, "desktop": None, "phone": None})
    other_role = ROLES[1 - ROLES.index(role)]
    previous = entry[role]
    entry[role] = ws
    if previous is not None:
        await previous.close(code=CLOSE_REPLACED)
    if entry[other_role] is not None:
        for peer in (ws, entry[other_role]):
            await _send(peer, {"type": "paired"})
    try:
        async for msg in ws:
            peer = entry[other_role]
            if msg.type == WSMsgType.TEXT and peer is not None and not peer.closed:
                await peer.send_str(msg.data)
    finally:
        if entry[role] is ws:
            entry[role] = None
            await _send(entry[other_role], {"type": "peer-left"})
            if entry["desktop"] is None and entry["phone"] is None:
                SESSIONS.pop(session, None)
    return ws
