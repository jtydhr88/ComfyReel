from __future__ import annotations

import io

from PIL import Image

from ComfyReel.api import thumbs


def _save(base, name, size):
    path = base / "output" / name
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", size, (200, 80, 40)).save(path)
    return f"/api/view?filename={name}&subfolder=&type=output"


async def test_large_image_gets_a_cached_webp_thumbnail(bot_client, fresh_user_dir):
    url = _save(fresh_user_dir, "big.png", (2000, 1000))
    res = await bot_client.get("/comfyreel/thumb", params={"url": url, "max": "256"})
    assert res.status == 200 and res.headers["Content-Type"] == "image/webp"
    im = Image.open(io.BytesIO(await res.read()))
    assert im.format == "WEBP" and max(im.size) == 256
    path = thumbs.thumb_for(url, 256)
    assert path.startswith(str(fresh_user_dir / "user" / "__comfyreel" / "thumbs"))
    assert thumbs.thumb_for(url, 200) == path


async def test_small_image_is_served_as_is(bot_client, fresh_user_dir):
    url = _save(fresh_user_dir, "small.png", (300, 200))
    assert thumbs.thumb_for(url, 256) == str(fresh_user_dir / "output" / "small.png")
    assert (await bot_client.get("/comfyreel/thumb", params={"url": url})).status == 200


async def test_size_reports_the_original_pixels(bot_client, fresh_user_dir):
    url = _save(fresh_user_dir, "wide.png", (2000, 1000))
    res = await bot_client.get("/comfyreel/thumb/size", params={"url": url})
    assert res.status == 200 and await res.json() == {"width": 2000, "height": 1000}
    missing = await bot_client.get("/comfyreel/thumb/size", params={"url": "/api/view?filename=nope.png&type=output"})
    assert missing.status == 404


async def test_animated_image_gets_a_still_thumbnail(fresh_user_dir):
    path = fresh_user_dir / "output" / "anim.webp"
    path.parent.mkdir(parents=True, exist_ok=True)
    frames = [Image.new("RGB", (100, 100), c) for c in ((255, 0, 0), (0, 0, 255))]
    frames[0].save(path, save_all=True, append_images=frames[1:], duration=100)
    thumb = thumbs.thumb_for("/api/view?filename=anim.webp&type=output", 256)
    assert thumb != str(path)
    with Image.open(thumb) as im:
        assert not getattr(im, "is_animated", False) and im.getpixel((5, 5))[0] > 200 and im.getpixel((5, 5))[2] < 50


async def test_paths_outside_the_folder_are_not_found(bot_client, fresh_user_dir):
    (fresh_user_dir / "secret.png").write_bytes(b"x")
    res = await bot_client.get("/comfyreel/thumb", params={"url": "/api/view?filename=secret.png&subfolder=..&type=output"})
    assert res.status == 404
    res = await bot_client.get("/comfyreel/thumb", params={"url": "/api/view?filename=nope.png&type=output"})
    assert res.status == 404


async def test_svg_is_served_as_is_and_unreadable_files_are_not_found(bot_client, fresh_user_dir):
    out = fresh_user_dir / "output"
    out.mkdir(parents=True, exist_ok=True)
    (out / "v.svg").write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"/>')
    (out / "bad.png").write_bytes(b"not an image")
    res = await bot_client.get("/comfyreel/thumb", params={"url": "/api/view?filename=v.svg&type=output"})
    assert res.status == 200 and res.headers["Content-Type"] == "image/svg+xml"
    assert (await bot_client.get("/comfyreel/thumb", params={"url": "/api/view?filename=bad.png&type=output"})).status == 404


async def test_svg_size_comes_from_its_root_tag(bot_client, fresh_user_dir):
    out = fresh_user_dir / "output"
    out.mkdir(parents=True, exist_ok=True)
    (out / "sized.svg").write_text('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="768px" viewBox="0 0 2048 1536">\n'
                                   '  <metadata><![CDATA[{"width": 1}]]></metadata><rect width="5" height="5"/></svg>')
    (out / "boxed.svg").write_text('<svg xmlns="http://www.w3.org/2000/svg" width="100%" viewBox="0 0 640.4 360"/>')
    (out / "bare.svg").write_text('<svg xmlns="http://www.w3.org/2000/svg"/>')
    sizes = [await bot_client.get("/comfyreel/thumb/size", params={"url": f"/api/view?filename={n}&type=output"}) for n in ("sized.svg", "boxed.svg", "bare.svg")]
    assert await sizes[0].json() == {"width": 1024, "height": 768}
    assert await sizes[1].json() == {"width": 640, "height": 360}
    assert sizes[2].status == 404


def test_video_still_skips_plain_frames(tmp_path):
    import av

    path = tmp_path / "clip.mp4"
    with av.open(str(path), "w") as out:
        stream = out.add_stream("libx264", rate=24)
        stream.width, stream.height, stream.pix_fmt = 64, 64, "yuv420p"
        for i in range(48):
            im = Image.new("RGB", (64, 64), (0, 0, 0))
            if i >= 12:
                for x in range(64):
                    for y in range(0, 64, 8):
                        im.putpixel((x, y), (255, (x * 4) % 256, 0))
                im.paste((40, 160, 220), (8, 8, 40, 40))
            for packet in stream.encode(av.VideoFrame.from_image(im)):
                out.mux(packet)
        for packet in stream.encode():
            out.mux(packet)
    still = thumbs.video_still(str(path))
    assert thumbs.plainness(still) < thumbs.PLAIN_SHARE
    assert thumbs.plainness(Image.new("RGB", (64, 64), (0, 200, 0))) == 1.0
