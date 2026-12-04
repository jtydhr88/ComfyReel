import { describe, expect, it } from 'vitest'

import { countIn, useFolders } from './assetFolders'
import type { Subject } from './library'

const subject = (id: string, folder?: string): Subject => ({ id, name: id, kind: 'character', description: '', image: '', created: 0, folder })

describe('countIn', () => {
  it('counts the subjects in a folder and in every folder below it', () => {
    useFolders.setState({ folders: [{ id: 'heroes', name: 'Heroes', parent: 'character' }, { id: 'foxes', name: 'Foxes', parent: 'heroes' }, { id: 'loose', name: 'Loose' }] })
    const subjects = [subject('a'), subject('b'), subject('c', 'heroes'), subject('d', 'foxes'), subject('e', 'foxes'), subject('f', 'loose'), subject('g', 'gone')]
    expect(countIn('character', subjects)).toBe(6)
    expect(countIn('heroes', subjects)).toBe(3)
    expect(countIn('foxes', subjects)).toBe(2)
    expect(countIn('loose', subjects)).toBe(1)
    expect(countIn('scene', subjects)).toBe(0)
  })
})
