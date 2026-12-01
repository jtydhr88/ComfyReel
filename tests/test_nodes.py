from ComfyReel import nodes
from ComfyReel.nodes.audio_speed import ReelSpeed
from ComfyReel.nodes.timeline import ReelTimeline


def test_package_collects_every_node():
    assert set(nodes.NODE_CLASS_MAPPINGS) == {"ComfyReelTimeline", "ComfyReelDenoise", "ComfyReelVoiceEffect", "ComfyReelSeparate", "ComfyReelSpeed", "ComfyReelSubtitleMerge", "ComfyReelUpscaleFrames", "ComfyReelLoudness", "ComfyReelFrameRate", "ComfyReelReverseFrames", "ComfyReelSaveWebm", "ComfyReelTraceSVG"}
    assert set(nodes.NODE_DISPLAY_NAME_MAPPINGS) == set(nodes.NODE_CLASS_MAPPINGS)
    assert nodes.NODE_CLASS_MAPPINGS["ComfyReelSpeed"] is ReelSpeed
    assert nodes.NODE_CLASS_MAPPINGS["ComfyReelTimeline"] is ReelTimeline
