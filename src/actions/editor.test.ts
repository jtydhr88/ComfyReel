import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'

import { INVERT, OBJECT_INFO } from './fixtures/defs'
import { ActionEditor } from './ui/ActionEditor'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const host = document.createElement('div')
let root: ReturnType<typeof createRoot> | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
})

async function editor(fresh: boolean) {
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root!.render(createElement(ActionEditor, { start: INVERT, fresh, info: OBJECT_INFO, onDone: () => {} })))
  return host
}

describe('the action editor', () => {
  it('offers to replace the workflow of a saved action', async () => {
    expect((await editor(false)).querySelector('.cr-act-replace')?.textContent).toContain('actions.edit.replace')
  })

  it('has no workflow to replace while the action is new', async () => {
    const page = await editor(true)
    expect(page.querySelector('.cr-act-replace')).toBeNull()
    expect(page.querySelector('.ak-expose')).not.toBeNull()
  })
})
