from __future__ import annotations

from pathlib import Path

from ComfyReel.api import assets


async def test_serves_the_encrypted_files_inside_the_asset_folder(bot_client, tmp_path, monkeypatch):
    (tmp_path / "models").mkdir()
    (tmp_path / "models" / "a.glb").write_bytes(b"CTV1glb")
    (tmp_path / "manifest.json").write_bytes(b"CTV1json")
    monkeypatch.setattr(assets, "SCENE3D", tmp_path.resolve())
    res = await bot_client.get("/comfyreel/scene3d/models/a.glb")
    assert res.status == 200 and res.headers["Content-Type"] == "application/octet-stream" and await res.read() == b"CTV1glb"
    assert res.headers["Cache-Control"] == "max-age=86400"
    assert await (await bot_client.get("/comfyreel/scene3d/manifest.json")).read() == b"CTV1json"


def test_the_bundled_3d_assets_are_encrypted():
    files = [p for p in assets.SCENE3D.rglob("*") if p.is_file()]
    assert (assets.SCENE3D / "manifest.json") in files and len(files) > 10
    for path in files:
        head = path.read_bytes()[:4]
        assert head == b"CTV1", path


async def test_rejects_missing_foreign_and_escaping_paths(bot_client, tmp_path, monkeypatch):
    folder = tmp_path / "scene3d"
    folder.mkdir()
    (folder / "notes.txt").write_text("x")
    (tmp_path / "secret.glb").write_bytes(b"x")
    monkeypatch.setattr(assets, "SCENE3D", folder.resolve())
    for path in ("models/missing.glb", "notes.txt", "../secret.glb", "%2e%2e/secret.glb"):
        assert (await bot_client.get(f"/comfyreel/scene3d/{path}")).status == 404


async def test_lists_builtin_voices_and_stages_their_clips(bot_client, tmp_path, monkeypatch):
    import folder_paths

    (tmp_path / "designed").mkdir()
    (tmp_path / "samples").mkdir()
    (tmp_path / "designed" / "b-x.mp3").write_bytes(b"ID3a")
    (tmp_path / "samples" / "af_heart.mp3").write_bytes(b"ID3b")
    (tmp_path / "manifest.json").write_text('[{"id": "b-x", "file": "b-x.mp3", "lang": "en", "gender": "male"}]')
    monkeypatch.setattr(assets, "VOICES", tmp_path.resolve())
    rows = (await (await bot_client.get("/comfyreel/builtin-voices")).json())["voices"]
    assert rows[0]["ref"] == {"filename": "voice-b-x.mp3", "subfolder": "comfyreel/builtin", "type": "input"}
    staged = Path(folder_paths.get_input_directory()) / "comfyreel" / "builtin" / "voice-b-x.mp3"
    assert staged.read_bytes() == b"ID3a"
    res = await bot_client.get("/comfyreel/builtin-voices/samples/af_heart.mp3")
    assert res.status == 200 and res.headers["Content-Type"] == "audio/mpeg"
    assert (await bot_client.get("/comfyreel/builtin-voices/manifest.json")).status == 404


async def test_lists_builtin_characters_with_staged_images(bot_client, tmp_path, monkeypatch):
    import folder_paths

    (tmp_path / "hero").mkdir()
    (tmp_path / "hero" / "full.webp").write_bytes(b"RIFF1")
    (tmp_path / "manifest.json").write_text('[{"id": "hero", "files": {"full": "full.webp"}}]')
    monkeypatch.setattr(assets, "CHARACTERS", tmp_path.resolve())
    rows = (await (await bot_client.get("/comfyreel/builtin-characters")).json())["characters"]
    assert rows[0]["refs"]["full"]["filename"] == "character-hero-full.webp"
    assert (Path(folder_paths.get_input_directory()) / "comfyreel" / "builtin" / "character-hero-full.webp").read_bytes() == b"RIFF1"
