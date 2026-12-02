import * as THREE from 'three'
import { expect, it, vi } from 'vitest'

import { CanvasCopy, devicePixels, fitRenderer } from './view'

it('sizes a rectangle in device pixels the way three rounds a viewport', () => {
  const r = { x: 101.5, y: 0, width: 333.25, height: 187.5 }
  const three = new THREE.Vector4(r.x, r.y, r.width, r.height).multiplyScalar(1.25).round()
  expect(devicePixels(r, 1.25)).toEqual({ x: three.x, y: three.y, width: three.z, height: three.w })
})

it('resizes the GL canvas only when the size changes', () => {
  const domElement = document.createElement('canvas')
  const setSize = vi.fn<(w: number, h: number) => void>((width, height) => { Object.assign(domElement, { width, height }) })
  const renderer = { domElement, setSize } as unknown as THREE.WebGLRenderer
  fitRenderer(renderer, 640, 360)
  fitRenderer(renderer, 640, 360)
  fitRenderer(renderer, 1280, 720)
  expect(setSize.mock.calls).toEqual([[640, 360, false], [1280, 720, false]])
})

it('copies the lower-left corner of the GL canvas, replacing what was there', () => {
  const calls: unknown[][] = []
  const pen = { globalCompositeOperation: 'source-over', drawImage: (...a: unknown[]) => calls.push(a) }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(pen as never)
  const gl = Object.assign(document.createElement('canvas'), { width: 1920, height: 1080 })
  const view = new CanvasCopy()
  const out = view.copy(gl, 640, 360)
  expect(out).toBe(view.canvas)
  expect([out.width, out.height]).toEqual([640, 360])
  expect(pen.globalCompositeOperation).toBe('copy')
  expect(calls).toEqual([[gl, 0, 720, 640, 360, 0, 0, 640, 360]])
  view.copy(Object.assign(document.createElement('canvas'), { width: 0, height: 0 }), 0, 0)
  expect(calls).toHaveLength(1)
})
