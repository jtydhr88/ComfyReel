from __future__ import annotations

import asyncio
import io
import json
import zipfile

import pytest

from ComfyReel.api import fonts

CATALOG = [
    {"family": "Alpha", "file": "Alpha.ttf", "weight": "100 900", "license": "OFL-1.1", "url": "https://x/alpha.ttf", "license_url": "https://x/alpha.txt"},
    {"family": "Smile", "zh": "得意黑", "file": "Smile.woff2", "license": "OFL-1.1", "url": "https://x/smile.zip", "zip_entry": "Smile.ttf.woff2", "license_url": "https://x/smile.txt"},
]


def zipped(name: str, data: bytes) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr(f"smile-v1/{name}", data)
    return buf.getvalue()


FILES = {
    "https://x/alpha.ttf": b"\x00\x01\x00\x00alpha",
    "https://x/alpha.txt": b"alpha licence",
    "https://x/smile.zip": zipped("Smile.ttf.woff2", b"wOF2smile"),
    "https://x/smile.txt": b"smile licence",
}


@pytest.fixture()
def library(tmp_path, monkeypatch):
    catalog = tmp_path / "fonts.json"
    catalog.write_text(json.dumps(CATALOG), encoding="utf-8")
    monkeypatch.setattr(fonts, "CATALOG", catalog)
    monkeypatch.setattr(fonts, "FONTS", (tmp_path / "fonts").resolve())
    monkeypatch.setattr(fonts, "DOWNLOADS", fonts.Downloads())
    calls: list[str] = []
    state = {"fail": set()}

    async def fetch(_session, url):
        calls.append(url)
        await asyncio.sleep(0)
        if url in state["fail"]:
            raise OSError("network down")
        return FILES[url]

    monkeypatch.setattr(fonts, "fetch", fetch)
    return tmp_path / "fonts", calls, state


async def finished():
    await fonts.DOWNLOADS.task


async def test_downloads_missing_fonts_in_the_background(bot_client, library):
    folder, calls, _ = library
    body = await (await bot_client.get("/comfyreel/font-library")).json()
    assert body == {"fonts": [], "ready": 0, "total": 2, "downloading": True, "error": None}
    await finished()
    assert (folder / "Alpha.ttf").read_bytes() == FILES["https://x/alpha.ttf"]
    assert (folder / "Smile.woff2").read_bytes() == b"wOF2smile"
    assert (folder / "licenses" / "Alpha.txt").read_bytes() == b"alpha licence"
    assert (folder / "licenses" / "Smile.txt").read_bytes() == b"smile licence"
    assert json.loads((folder / "manifest.json").read_text(encoding="utf-8"))[1] == {"family": "Smile", "zh": "得意黑", "file": "Smile.woff2", "license": "OFL-1.1"}
    assert not [p for p in folder.rglob("*.tmp")]
    body = await (await bot_client.get("/comfyreel/font-library")).json()
    assert body["ready"] == 2 and not body["downloading"] and body["fonts"][0] == {"family": "Alpha", "file": "Alpha.ttf", "weight": "100 900", "license": "OFL-1.1"}
    assert len(calls) == 4
    res = await bot_client.get("/comfyreel/fonts/Smile.woff2")
    assert res.status == 200 and res.headers["Content-Type"] == "font/woff2"


async def test_requests_at_once_share_one_download(bot_client, library):
    _, calls, _ = library
    await asyncio.gather(*(bot_client.get("/comfyreel/font-library") for _ in range(5)))
    await bot_client.post("/comfyreel/font-library/download")
    await finished()
    assert sorted(calls) == sorted(FILES)


async def test_keeps_present_fonts_and_reports_a_failure_until_retried(bot_client, library):
    folder, calls, state = library
    folder.mkdir()
    (folder / "Alpha.ttf").write_bytes(b"mine")
    state["fail"].add("https://x/smile.zip")
    await bot_client.get("/comfyreel/font-library")
    await finished()
    body = await (await bot_client.get("/comfyreel/font-library")).json()
    assert body["ready"] == 1 and not body["downloading"] and body["error"] == "Smile: network down"
    assert (folder / "Alpha.ttf").read_bytes() == b"mine" and not (folder / "Smile.woff2").exists()
    assert fonts.DOWNLOADS.task.done() and calls.count("https://x/smile.zip") == 1
    state["fail"].clear()
    body = await (await bot_client.post("/comfyreel/font-library/download")).json()
    assert body["downloading"] and body["error"] is None
    await finished()
    assert (await (await bot_client.get("/comfyreel/font-library")).json())["ready"] == 2


async def test_serves_only_font_files_inside_the_folder(bot_client, library):
    folder, _, _ = library
    folder.mkdir()
    (folder / "Alpha.ttf").write_bytes(b"\x00\x01\x00\x00")
    (folder / "OFL.txt").write_text("x")
    (folder.parent / "secret.ttf").write_bytes(b"x")
    res = await bot_client.get("/comfyreel/fonts/Alpha.ttf")
    assert res.status == 200 and res.headers["Content-Type"] == "font/ttf"
    for path in ("OFL.txt", "missing.otf", "../secret.ttf"):
        assert (await bot_client.get(f"/comfyreel/fonts/{path}")).status == 404


def test_the_catalog_lists_every_font_once_with_its_licence():
    rows = fonts.catalog()
    assert len({r["family"] for r in rows}) == len({r["file"] for r in rows}) == len(rows)
    assert all(r["url"].startswith("https://") and r["license_url"].startswith("https://") and r["license"] for r in rows)
