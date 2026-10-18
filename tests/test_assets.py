from __future__ import annotations

from ComfyReel.api import assets


async def test_serves_files_inside_the_asset_folder(bot_client, tmp_path, monkeypatch):
    (tmp_path / "models").mkdir()
    (tmp_path / "models" / "a.glb").write_bytes(b"glTF")
    (tmp_path / "manifest.json").write_text("{}")
    monkeypatch.setattr(assets, "SCENE3D", tmp_path.resolve())
    res = await bot_client.get("/comfyreel/scene3d/models/a.glb")
    assert res.status == 200 and res.headers["Content-Type"] == "model/gltf-binary" and await res.read() == b"glTF"
    assert (await bot_client.get("/comfyreel/scene3d/manifest.json")).status == 200


async def test_rejects_missing_foreign_and_escaping_paths(bot_client, tmp_path, monkeypatch):
    folder = tmp_path / "scene3d"
    folder.mkdir()
    (folder / "notes.txt").write_text("x")
    (tmp_path / "secret.glb").write_bytes(b"x")
    monkeypatch.setattr(assets, "SCENE3D", folder.resolve())
    for path in ("models/missing.glb", "notes.txt", "../secret.glb", "%2e%2e/secret.glb"):
        assert (await bot_client.get(f"/comfyreel/scene3d/{path}")).status == 404


async def test_serves_bundled_fonts(bot_client, tmp_path, monkeypatch):
    (tmp_path / "Inter-Regular.ttf").write_bytes(b"\x00\x01\x00\x00")
    (tmp_path / "OFL.txt").write_text("x")
    (tmp_path.parent / "secret.ttf").write_bytes(b"x")
    monkeypatch.setattr(assets, "FONTS", tmp_path.resolve())
    res = await bot_client.get("/comfyreel/fonts/Inter-Regular.ttf")
    assert res.status == 200 and res.headers["Content-Type"] == "font/ttf"
    for path in ("OFL.txt", "missing.otf", "../secret.ttf"):
        assert (await bot_client.get(f"/comfyreel/fonts/{path}")).status == 404
