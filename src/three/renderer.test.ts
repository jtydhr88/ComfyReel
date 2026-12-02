import { expect, it, vi } from 'vitest'

const made = vi.hoisted(() => [] as { forceContextLoss: () => void; dispose: () => void }[])

vi.mock('three', async (original) => ({
  ...(await original<typeof import('three')>()),
  WebGLRenderer: class {
    shadowMap = { enabled: false }
    forceContextLoss = vi.fn<() => void>()
    dispose = vi.fn<() => void>()
    constructor() { made.push(this) }
  },
}))

const { acquireRenderer, releaseRenderer } = await import('./renderer')

it('shares one renderer and gives its context back when the last user lets go', () => {
  const a = acquireRenderer()
  const b = acquireRenderer()
  expect(b).toBe(a)
  expect(made).toHaveLength(1)
  expect(a.shadowMap.enabled).toBe(true)
  const [gl] = made
  releaseRenderer(a)
  expect(gl.forceContextLoss).not.toHaveBeenCalled()
  releaseRenderer(b)
  expect(gl.forceContextLoss).toHaveBeenCalledOnce()
  expect(gl.dispose).toHaveBeenCalledOnce()
  expect(acquireRenderer()).not.toBe(a)
  expect(made).toHaveLength(2)
})
