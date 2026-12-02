import * as THREE from 'three'
import { expect, it } from 'vitest'

import { frameNdc } from './letterbox'

const box = { left: 100, top: 50, width: 1600, height: 900 }

it('maps the frame edges of a letterboxed picture to the picture edges', () => {
  const frame = { x: 546.875, y: 0, width: 506.25, height: 900 }
  expect(frameNdc(100 + 546.875, 50, box, frame)).toEqual({ x: -1, y: 1 })
  expect(frameNdc(100 + 546.875 + 506.25, 950, box, frame)).toEqual({ x: 1, y: -1 })
  expect(frameNdc(100 + 800, 50 + 450, box, frame)).toEqual({ x: 0, y: 0 })
})

it('points a ray at what is drawn under the pointer in camera view', () => {
  const frame = { x: 0, y: 225, width: 1600, height: 450 }
  const camera = new THREE.PerspectiveCamera(40, frame.width / frame.height, 0.1, 100)
  camera.position.set(0, 0, 10)
  camera.updateMatrixWorld()
  const seen = new THREE.Vector3(2, 1, 0).project(camera)
  const clientX = box.left + frame.x + ((seen.x + 1) / 2) * frame.width
  const clientY = box.top + frame.y + ((1 - seen.y) / 2) * frame.height
  const ndc = frameNdc(clientX, clientY, box, frame)
  expect(ndc.x).toBeCloseTo(seen.x)
  expect(ndc.y).toBeCloseTo(seen.y)
})

it('reads the whole canvas when the picture fills it', () => {
  const full = { x: 0, y: 0, width: 1600, height: 900 }
  expect(frameNdc(100 + 400, 50 + 675, box, full)).toEqual({ x: -0.5, y: -0.5 })
})
