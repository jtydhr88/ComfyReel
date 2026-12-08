import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'

import { Markdown } from './Markdown'

async function render(text: string) {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () => root.render(<Markdown text={text} />))
  return { host, unmount: () => act(() => root.unmount()) }
}

describe('Markdown', () => {
  it('shows > lines as one block quote with emphasis inside', async () => {
    const { host, unmount } = await render('Before\n> *Some letters need the wind…*\n> and a hand.\nAfter')
    const quote = host.querySelector('blockquote')
    expect(quote?.querySelectorAll('p')).toHaveLength(2)
    expect(quote?.querySelector('em')?.textContent).toBe('Some letters need the wind…')
    expect(host.textContent).not.toContain('>')
    expect(host.textContent).not.toContain('*')
    unmount()
  })

  it('keeps bold, lists and lone asterisks as before', async () => {
    const { host, unmount } = await render('**Bold** and 2 * 3 * 4\n- item')
    expect(host.querySelector('strong')?.textContent).toBe('Bold')
    expect(host.querySelector('em')).toBeNull()
    expect(host.textContent).toContain('2 * 3 * 4')
    expect(host.querySelector('li')?.textContent).toBe('item')
    unmount()
  })
})
