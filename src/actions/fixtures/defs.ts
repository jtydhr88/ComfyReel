import { createAction } from '../../actionkit/rebind'
import { normalizeIo } from '../../actionkit/io'
import type { ActionDef, ObjectInfo, PromptGraph } from '../../actionkit/types'
import blend from './blend.api.json'
import empty from './empty-image.api.json'
import invert from './invert.api.json'
import info from './object_info.json'
import scale from './scale.api.json'
import twoOutputs from './two-outputs.api.json'

export const OBJECT_INFO = info as unknown as ObjectInfo

const make = (id: string, name: string, workflow: unknown, io: { inputs?: object[]; outputs?: object[] }): ActionDef =>
  createAction({ id, name, workflow: workflow as PromptGraph, io: normalizeIo({ inputs: [], outputs: [], ...io }) })

const image = (node: string, label: string, extra: object = {}) => ({ node, input: 'image', kind: 'image', label, ...extra })

export const INVERT = make('invert1', 'Invert', invert, { inputs: [image('1', 'Picture')], outputs: [{ node: '3', kind: 'image', label: 'Inverted' }] })

export const SCALE = make('scale1', 'Half size', scale, {
  inputs: [image('1', 'Picture'), { node: '2', input: 'scale_by', kind: 'param', label: 'Scale', ptype: 'FLOAT', props: { min: 0.01, max: 8, step: 0.01 }, default: 0.5 }],
  outputs: [{ node: '3', kind: 'image', label: 'Scaled' }],
})

export const EMPTY = make('empty1', 'Solid colour', empty, {
  inputs: [
    { node: '1', input: 'width', kind: 'param', label: 'Width', ptype: 'INT', default: 256 },
    { node: '1', input: 'color', kind: 'param', label: 'Colour', ptype: 'INT', default: 0 },
  ],
  outputs: [{ node: '2', kind: 'image', label: 'Image' }],
})

export const BLEND = make('blend1', 'Blend', blend, {
  inputs: [image('1', 'Base'), image('2', 'Overlay'), { node: '3', input: 'blend_factor', kind: 'param', label: 'Mix', ptype: 'FLOAT', default: 0.5 }],
  outputs: [{ node: '4', kind: 'image', label: 'Blended' }],
})

export const TWO_OUTPUTS = make('two1', 'Invert and shrink', twoOutputs, {
  inputs: [image('1', 'Picture')],
  outputs: [{ node: '3', kind: 'image', label: 'Inverted' }, { node: '5', kind: 'images', label: 'Small copy' }],
})

export const SOUND = make('sound1', 'Tone', {
  1: { class_type: 'ToneGenerator', inputs: { seconds: 2 } },
  2: { class_type: 'PreviewAudio', inputs: { audio: ['1', 0] } },
}, { outputs: [{ node: '2', kind: 'audio', label: 'Preview' }] })

export const OPTIONAL =make('optional1', 'Blend or keep', blend, {
  inputs: [image('1', 'Base'), image('2', 'Overlay', { required: false })],
  outputs: [{ node: '4', kind: 'image', label: 'Blended' }],
})
