from __future__ import annotations

import pytest
from PIL import Image

from ComfyReel.api import bot_send
from ComfyReel.api.bot_media import view_path


def _image(base, name="a.png"):
    folder = base / "output" / "comfyreel"
    folder.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (2048, 1024), (200, 10, 10)).save(folder / name)
    return f"/api/view?filename={name}&subfolder=comfyreel&type=output"


def test_parse_refs_validates_shapes():
    assert bot_send.parse_refs([{"src": "/v", "id": "i-a"}])[0]["kind"] == "image"
    with pytest.raises(ValueError):
        bot_send.parse_refs([{"id": "i-a"}])
    with pytest.raises(ValueError):
        bot_send.parse_refs({"src": "/v"})


def test_view_path_stays_inside_the_folder(fresh_user_dir):
    _image(fresh_user_dir)
    with pytest.raises(ValueError):
        view_path("/api/view?filename=../../secret.txt&type=output")
    with pytest.raises(ValueError):
        view_path("/api/view?filename=a.png&type=models")


async def test_attachments_are_downscaled_and_name_the_node(fresh_user_dir):
    src = _image(fresh_user_dir)
    attachments, lines = await bot_send.prepare_attachments(bot_send.parse_refs([{"src": src, "id": "i-a", "name": "poster"}]))
    assert len(attachments) == 1 and attachments[0]["media_type"] == "image/jpeg"
    assert "node id i-a" in lines[0] and '"poster"' in lines[0]


async def test_a_model_or_lottie_file_is_named_as_a_film_reads_it(fresh_user_dir):
    folder = fresh_user_dir / "input" / "comfyreel"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "robot.glb").write_bytes(b"glTF")
    refs = bot_send.parse_refs([{"src": "/api/view?filename=robot.glb&subfolder=comfyreel&type=input", "kind": "model", "name": "robot.glb"}])
    attachments, lines = await bot_send.prepare_attachments(refs)
    assert refs[0]["kind"] == "model" and not attachments
    assert '"comfyreel/robot.glb [input]"' in lines[0] and "3D model" in lines[0]


async def test_a_missing_ref_is_an_error(fresh_user_dir):
    with pytest.raises(ValueError):
        await bot_send.prepare_attachments(bot_send.parse_refs([{"src": "/api/view?filename=nope.png&type=output"}]))


def test_compose_appends_reference_lines():
    assert bot_send.compose_provider_text("make it", lines=["[ref]"]) == "make it\n\n[ref]"
    assert bot_send.compose_provider_text("", lines=[]).startswith("Look at the attached images")
