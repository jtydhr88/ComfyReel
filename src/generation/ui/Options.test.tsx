import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'

import { OptionSlider } from './Options'

function Host({ seen }: { seen: number[] }) {
  const [value, setValue] = useState(5)
  return <OptionSlider title="Duration" min={5} max={15} step={1} value={value} unit="s" onChange={(v) => { seen.push(v); setValue(v) }} />
}

async function render() {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const seen: number[] = []
  const host = document.createElement('div')
  document.body.append(host)
  await act(async () => createRoot(host).render(<Host seen={seen} />))
  const box = host.querySelector<HTMLInputElement>('input[type=number]')!
  const range = host.querySelector<HTMLInputElement>('input[type=range]')!
  const type = (text: string) => act(async () => {
    Reflect.set(HTMLInputElement.prototype, 'value', text, box)
    box.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const blur = () => act(async () => { box.dispatchEvent(new FocusEvent('focusout', { bubbles: true })) })
  return { seen, box, range, type, blur }
}

describe('OptionSlider number box', () => {
  it('lets a two digit value be typed one key at a time', async () => {
    const { seen, box, range, type } = await render()
    await type('1')
    expect(box.value).toBe('1')
    expect(seen).toEqual([])
    await type('12')
    expect(box.value).toBe('12')
    expect(seen).toEqual([12])
    expect(range.value).toBe('12')
  })

  it('clamps an out of range value when the box loses focus', async () => {
    const { seen, box, type, blur } = await render()
    await type('40')
    expect(seen).toEqual([])
    await blur()
    expect(seen).toEqual([15])
    expect(box.value).toBe('15')
  })

  it('goes back to the current value when left empty', async () => {
    const { seen, box, type, blur } = await render()
    await type('')
    expect(box.value).toBe('')
    await blur()
    expect(seen).toEqual([])
    expect(box.value).toBe('5')
  })
})
