import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'

import { node } from '../../__tests__/graph'
import type { ReelNode } from '../../canvas/store'
import { Tile } from './AgentResults'

const tile = async (data: object) => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div')
  const root = createRoot(host)
  const n = { ...node('video', { outputs: ['/api/view?filename=a.webm&type=output'], ...data }), id: 'v-1' } as ReelNode
  await act(async () => root.render(<Tile n={n} />))
  const shown = [host.querySelector('.cr-result')!.classList.contains('is-clear'), host.querySelector('video')!.getAttribute('poster')]
  act(() => root.unmount())
  return shown
}

it('shows a film as its card does, whole when it is transparent', async () => {
  const film = (more: object) => tile({ op: { type: 'film' }, film: { transparent: true, ...more } })
  expect(await film({ poster: 0 })).toEqual([true, expect.stringMatching(/^\/api\/comfyreel\/thumb\?url=.*max=256$/)])
  expect(await film({ poster: 0.6, transparent: false })).toEqual([false, expect.stringMatching(/&t=0\.6$/)])
  expect(await tile({})).toEqual([false, null])
})
