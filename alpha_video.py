import av
from PIL import Image

VPX = {"vp8": "libvpx", "vp9": "libvpx-vp9"}


def decoded(container, stream):
    name = stream.codec_context.name
    if name not in VPX or stream.metadata.get("alpha_mode") != "1":
        yield from container.decode(stream)
        return
    codec = av.CodecContext.create(VPX[name], "r")
    codec.thread_type = "AUTO"
    for packet in container.demux(stream):
        if packet.size:
            yield from codec.decode(packet)
    yield from codec.decode(None)


def has_alpha(frame) -> bool:
    return any(c.is_alpha for c in frame.format.components)


def picture(frame):
    return Image.fromarray(frame.to_ndarray(format="rgba")) if has_alpha(frame) else frame.to_image()


def on_grey(im):
    return Image.alpha_composite(Image.new("RGBA", im.size, "#808080"), im) if im.mode == "RGBA" else im
