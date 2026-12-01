from xml.etree import ElementTree

import torch

from ComfyReel.nodes.trace_svg import ReelTraceSVG

PATH = "{http://www.w3.org/2000/svg}path"


def disc(height=96, width=160):
    y, x = torch.meshgrid(torch.arange(height), torch.arange(width), indexing="ij")
    inside = (((x - width / 2) / 50) ** 2 + ((y - height / 2) / 30) ** 2 < 1).float()
    image = torch.ones(1, height, width, 3)
    image[..., 1:] = 1 - inside.unsqueeze(-1)
    return image, inside


def roots(svg):
    return [ElementTree.fromstring(data.getvalue()) for data in svg.data]


def test_traces_each_picture_into_a_scalable_svg():
    image, _ = disc()
    svgs = roots(ReelTraceSVG().trace(image.repeat(2, 1, 1, 1))[0])
    assert [root.get("viewBox") for root in svgs] == ["0 0 160 96"] * 2
    assert sorted(p.get("fill") for p in svgs[0].iter(PATH)) == ["#FF0000", "#FFFFFF"]


def test_masked_areas_stay_transparent():
    image, inside = disc()
    assert [p.get("fill") for p in roots(ReelTraceSVG().trace(image, (1 - inside)[None])[0])[0].iter(PATH)] == ["#FF0000"]


def test_an_empty_mask_of_another_size_keeps_the_whole_picture():
    image, _ = disc()
    assert len(list(roots(ReelTraceSVG().trace(image, torch.zeros(1, 64, 64))[0])[0].iter(PATH))) == 2
