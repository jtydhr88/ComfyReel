import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'

import { node } from '../../__tests__/graph'
import { useReel } from '../../canvas/store'
import { initLocale } from '../../platform/i18n'
import { GenReview } from './AgentReview'

it('says that the other films of a request follow, while every film on the card is ticked', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  await initLocale()
  useReel.setState({ nodes: [{ ...node('image'), id: 'i-1' }, { ...node('video', { op: { type: 'film' } }), id: 'v-1' }], edges: [] })
  const host = document.createElement('div')
  const root = createRoot(host)
  const show = (...ids: string[]) => act(async () => root.render(
    <GenReview key={ids.join()} b={{ type: 'ask', ask_id: 'a', kind: 'gen_review', options: [...ids, 'always'].map((id) => ({ id, label: id })) }} onDismiss={() => {}} />,
  ))
  await show('i-1')
  expect(host.textContent).not.toContain('Other films')
  await show('i-1', 'v-1')
  expect(host.textContent).toContain('Other films of this request follow')
  await act(async () => host.querySelectorAll<HTMLButtonElement>('.cr-pask-box-btn')[1].click())
  expect(host.textContent).not.toContain('Other films')
  act(() => root.unmount())
})
