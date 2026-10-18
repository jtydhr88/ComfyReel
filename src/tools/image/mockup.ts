import { annotated, uploadFile, type PromptGraph } from '../../platform/comfy/api'
import { queuePrompt, waitForFiles } from '../../platform/comfy/queue'
import { bakeMockup, type MockupSources, type Placement } from './mockupGl'

function surfaceGraph(photo: string): PromptGraph {
  return {
    1: { class_type: 'LoadImage', inputs: { image: annotated(photo) } },
    2: { class_type: 'DepthAnythingV2Preprocessor', inputs: { image: ['1', 0], ckpt_name: 'depth_anything_v2_vitl.pth', resolution: 768 } },
    3: { class_type: 'PreviewImage', inputs: { images: ['2', 0] } },
    4: { class_type: 'LoadBackgroundRemovalModel', inputs: { bg_removal_name: 'birefnet.safetensors' } },
    5: { class_type: 'RemoveBackground', inputs: { bg_removal_model: ['4', 0], image: ['1', 0] } },
    6: { class_type: 'MaskToImage', inputs: { mask: ['5', 0] } },
    7: { class_type: 'PreviewImage', inputs: { images: ['6', 0] } },
  }
}

export async function findSurface(photo: string): Promise<{ depth: string; mask: string }> {
  const id = await queuePrompt(surfaceGraph(photo))
  const [[depth], [mask]] = [await waitForFiles(id, '3'), await waitForFiles(id, '7')]
  return { depth, mask }
}

export async function bakeToFile(sources: MockupSources, placement: Placement): Promise<string> {
  return uploadFile(await bakeMockup(sources, placement), 'mockup.png')
}
