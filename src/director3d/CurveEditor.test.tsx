import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'

import { CurveEditor, parseCurve } from './CurveEditor'
import type { SpeedCurve } from './model'

const pointer = (el: Element, type: string, clientX: number, clientY: number) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX, clientY, pointerId: 1 }))

describe('CurveEditor', () => {
  it('previews a handle drag and commits it once on release', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    const calls: [SpeedCurve, boolean | undefined][] = []
    const host = document.createElement('div')
    const root = createRoot(host)
    await act(async () => root.render(<CurveEditor curve={undefined} onChange={(c, transient) => calls.push([c, transient])} onClose={() => {}} />))
    const handle = host.querySelector('.d3t-curve-handle')!
    Object.assign(handle, { setPointerCapture: () => {} })
    await act(async () => {
      pointer(handle, 'pointerdown', 16, 196)
      pointer(handle, 'pointermove', 61, 151)
      pointer(handle, 'pointermove', 106, -74)
      pointer(handle, 'pointerup', 106, -74)
    })
    expect(calls.map(([, transient]) => transient)).toEqual([true, true, undefined])
    expect(calls.at(-1)![0]).toMatchObject({ preset: 'custom', x1: 0.5, y1: 1.5 })
    expect((host.querySelector('.d3t-curve-values') as HTMLInputElement).value).toBe('0.5, 1.5, 1, 1')
    act(() => root.unmount())
  })

  it('reads four typed values, keeping x in range', () => {
    expect(parseCurve('0.2, -0.3, 1.4, 1.2')).toEqual({ preset: 'custom', x1: 0.2, y1: -0.3, x2: 1, y2: 1.2 })
    expect(parseCurve('0.2, 0.3, 1')).toBeNull()
    expect(parseCurve('a, 0, 1, 1')).toBeNull()
  })
})
