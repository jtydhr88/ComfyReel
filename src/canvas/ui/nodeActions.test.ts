import { describe, expect, it, vi } from 'vitest'

import { media, node } from '../../__tests__/graph'
import { confirmKeyDelete, deleteFromMenu } from './nodeActions'

const answer = async (label: string) => {
  await vi.waitFor(() => expect(document.querySelector('.cr-ask-mask')).not.toBeNull())
  const text = document.querySelector('.cr-ask-mask')!.textContent ?? ''
  const button = [...document.querySelectorAll<HTMLButtonElement>('.cr-ask-mask button')].find((b) => b.textContent === label)!
  button.click()
  return text
}

describe('deleteFromMenu', () => {
  it('asks the opening question for a video that has a creative opening', async () => {
    const opening = { title: 'T', keyframeSec: 0, versions: [{ id: 'v', created: 1, source: 'design' as const, kind: 'image' as const, url: media('k.png') }] }
    const video = node('video', { outputs: [media('clip.mp4')], opening })
    const remove = vi.fn<(nodes: unknown[]) => Promise<void>>(async () => {})
    const done = deleteFromMenu(video, remove)
    expect(await answer('op.deleteNodeConfirm')).toContain('op.deleteNodeTitle')
    await done
    expect(remove).toHaveBeenCalledWith([video])
  })

  it('asks the content question for a picture', async () => {
    const image = node('image', { outputs: [media('a.png')] })
    const remove = vi.fn<(nodes: unknown[]) => Promise<void>>(async () => {})
    const done = deleteFromMenu(image, remove)
    expect(await answer('parity.deleteConfirm')).toContain('parity.deleteContentTitle')
    await done
    expect(remove).toHaveBeenCalled()
  })
})

describe('confirmKeyDelete', () => {
  it('asks before a keyboard delete of a selection that holds a script node, starting on Cancel', async () => {
    const done = confirmKeyDelete([node('image', { outputs: [media('a.png')] }), node('script')])
    await vi.waitFor(() => expect(document.querySelector('.cr-ask-mask')).not.toBeNull())
    expect(document.activeElement?.textContent).toBe('ask.cancel')
    expect(await answer('ask.cancel')).toContain('parity.deleteScriptTitle')
    expect(await done).toBe(false)
  })
})
