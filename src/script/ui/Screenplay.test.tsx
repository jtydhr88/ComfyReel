import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'

import { useBot, type ProviderInfo } from '../../agent/bot'
import type { NodeOf } from '../../canvas/store'
import { ScreenplayEditor } from './Screenplay'

const original = vi.mocked(fetch).getMockImplementation()!

afterEach(() => {
  vi.restoreAllMocks()
  vi.mocked(fetch).mockImplementation(original)
})

it('keeps a request about picked lines when it does not reach the agent', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.mocked(fetch).mockImplementation(async () => { throw new TypeError('Failed to fetch') })
  useBot.setState({ chatId: null, chats: [], providers: [{ id: 'p', label: 'P', available: true, models: [] as string[] } as ProviderInfo] })
  const node = { id: 'sp', type: 'script', data: { name: 'Flood', text: '# Characters\nMIA, 20, red coat.' } } as NodeOf<'script'>
  const root = createRoot(document.createElement('div'))
  await act(async () => root.render(<ScreenplayEditor node={node} onClose={() => {}} />))
  const page = document.querySelector('.cr-sp-body')!
  vi.spyOn(globalThis, 'getSelection').mockReturnValue({ toString: () => 'red coat', anchorNode: page, getRangeAt: () => ({ getBoundingClientRect: () => new DOMRect() }) } as unknown as Selection)
  await act(async () => page.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })))
  const box = document.querySelector<HTMLInputElement>('.cr-sp-ask input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, 'make it blue')
    box.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => document.querySelector<HTMLButtonElement>('.cr-sp-ask-send')!.click())
  expect(document.querySelector('.cr-sp-sent')?.textContent).toBe('Failed to fetch')
  expect(document.querySelector<HTMLInputElement>('.cr-sp-ask input')?.value).toBe('make it blue')
  act(() => root.unmount())
})
