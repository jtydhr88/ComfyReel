import { afterEach, describe, expect, it, vi } from 'vitest'

import { serveUserdata } from '../__tests__/userdata'
import { loadSubjects, useLibrary } from './library'

const FILE = 'comfyreel/subjects.json'

afterEach(() => vi.mocked(fetch).mockReset())

describe('loadSubjects', () => {
  it('keeps well-formed characters as saved', async () => {
    const saved = [{
      name: 'Mia',
      kind: 'character',
      description: 'red coat',
      image: '/a.png',
      id: 'c1',
      created: 1,
      voice: 'af_heart',
      states: [{ id: 'st', name: 'Rain', image: '/b.png', created: 2 }],
    }]
    serveUserdata({ [FILE]: saved })
    await loadSubjects()
    expect(useLibrary.getState().subjects).toEqual(saved)
  })

  it('fills missing fields and skips entries that are not objects', async () => {
    serveUserdata({ [FILE]: [null, 'x', { name: 'Ghost', kind: 'monster', states: [{ name: 'Old' }, 3] }, { id: 'p1', states: 'bad' }] })
    await loadSubjects()
    expect(useLibrary.getState().subjects).toEqual([
      { id: 's0', name: 'Ghost', kind: 'other', description: '', image: '', created: 0, states: [{ id: 's0', name: 'Old', image: '', created: 0 }] },
      { id: 'p1', name: '', kind: 'other', description: '', image: '', created: 0, states: [] },
    ])
  })

  it('treats a file that is not a list as an empty library', async () => {
    serveUserdata({ [FILE]: { broken: true } })
    await loadSubjects()
    expect(useLibrary.getState().subjects).toEqual([])
  })
})
