import { beforeEach, describe, expect, it } from 'vitest'

import { canvas, node } from '../__tests__/graph'
import { useReel } from '../canvas/store'
import { canGenerate, gatherInputs, missingInput } from '../generation/generate'
import { admitLink, useRefNotice } from '../generation/refs'
import { BLEND, INVERT } from './fixtures/defs'
import { outKind } from './kinds'
import { feeds, nodeBuilt, nodeMissing, sourcesOf } from './node'
import { useActions } from './store'

const view = (name: string) => `/api/view?filename=${name}&subfolder=comfyreel&type=output`

beforeEach(() => {
  useActions.setState({ list: [BLEND, INVERT] })
  useRefNotice.setState({ text: '', at: 0 })
})

const picture = (name: string, y: number) => node('image', { name, outputs: [view(`${name}.png`)] }, y)

describe('a custom node', () => {
  it('maps upstream pictures to the image inputs in the order they were connected', () => {
    const lower = picture('lower', 200)
    const upper = picture('upper', 0)
    const custom = canvas(node('custom', { action: 'blend1' }, 400), [lower, upper])
    expect(Object.fromEntries(Object.entries(feeds(custom, BLEND)).map(([k, n]) => [k, n.data.name]))).toEqual({ cio_1_image: 'lower', cio_2_image: 'upper' })
    expect(sourcesOf(custom).media.image).toEqual([view('lower.png'), view('upper.png')])
  })

  it('lets a binding put a source on a named input', () => {
    const lower = picture('lower', 200)
    const upper = picture('upper', 0)
    const custom = canvas(node('custom', { action: 'blend1', bind: { cio_1_image: upper.id } }, 400), [lower, upper])
    expect(feeds(custom, BLEND).cio_1_image.data.name).toBe('upper')
    expect(feeds(custom, BLEND).cio_2_image.data.name).toBe('lower')
  })

  it('says what is missing until every required input is connected', () => {
    const custom = canvas(node('custom', { action: 'blend1' }), [picture('only', 0)])
    expect(nodeMissing(custom, BLEND)).toEqual(['Overlay'])
    expect(missingInput(custom)).toBe('media')
    expect(canGenerate(custom)).toBe(false)
  })

  it('takes as many links of a kind as the action has inputs of it', () => {
    const [a, b, c] = [picture('a', 0), picture('b', 100), picture('c', 200)]
    const sound = node('audio', { outputs: [view('s.wav')] }, 300)
    const custom = node('custom', { action: 'blend1' }, 400)
    useReel.setState({ nodes: [a, b, c, sound, custom], edges: [{ id: 'e1', source: a.id, target: custom.id }, { id: 'e2', source: b.id, target: custom.id }] })
    expect(admitLink(c.id, custom.id)).toBe(false)
    expect(useRefNotice.getState().text).toBe('actions.slotsFull')
    expect(admitLink(sound.id, custom.id)).toBe(false)
    expect(useRefNotice.getState().text).toBe('actions.noSlot')
  })

  it('is read downstream by the kind of its result', () => {
    const custom = node('custom', { action: 'invert1', outputs: [view('inverted.png')] })
    const image = canvas(node('image', { prompt: 'make it brighter' }, 300), [custom])
    expect(outKind(custom)).toBe('image')
    expect(gatherInputs(image).images).toEqual([view('inverted.png')])
  })

  it('stays readable when its action is gone or not picked yet', async () => {
    const gone = canvas(node('custom', { action: 'deleted' }))
    expect(outKind(gone)).toBeUndefined()
    expect(canGenerate(gone)).toBe(false)
    await expect(nodeBuilt(gone)).rejects.toThrow('actions.gone')
    expect(canGenerate(canvas(node('custom')))).toBe(false)
  })
})
