import { finishImage } from '../../../generation/finish'
import { editGraph, t2iGraph } from '../../../generation/workflows'
import { imageSize } from '../../../generation/size'
import { scenePrompt, SCENES } from '../../../generation/scenes'
import type { Need } from '../../../generation/generate'
import type { OpDef } from '../../ops'

declare module '../../ops' {
  interface ToolOps { scene: { type: 'scene'; scene: string } }
}

const NEEDS: Record<string, Need> = {
  storyboard: 'prompt',
  blocking_storyboard: 'prompt',
  continuous_storyboard_grid_25: 'promptOrImage',
  multi_camera_grid_9: 'image',
  cinematic_lighting_correction: 'image',
  frame_prediction_plus_3s: 'image',
  frame_prediction_minus_5s: 'image',
}

export default {
  type: 'scene',
  output: 'image',
  needs: null,
  readsPrompt: true,
  missing(op, inputs, typed) {
    const need = NEEDS[op.scene] ?? (SCENES[op.scene].text ? null : 'image')
    if (need === 'prompt') return typed ? null : need
    if (need === 'image') return inputs.images.length ? null : need
    if (need === 'promptOrImage') return typed || inputs.images.length ? null : need
    return null
  },
  async build(op, inputs, extra, node) {
    const image = inputs.images[0]
    const { settings } = node.data
    const size = imageSize({ ...settings, size: undefined })
    const built = image ? await editGraph(image, scenePrompt(op.scene, true, extra), [], size) : await t2iGraph(scenePrompt(op.scene, false, extra), size)
    return finishImage(built, { ...settings, background: undefined })
  },
  agent: { name: 'scene', params: (p) => ({ type: 'scene', scene: String(p.scene) }) },
} satisfies OpDef<'scene', 'image'>
