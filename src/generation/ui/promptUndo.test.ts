import { describe, expect, it } from 'vitest'

import { record, redo, undo, undoState } from './promptUndo'

const at = (value: string) => ({ value, caret: value.length })

describe('prompt undo', () => {
  it('merges quick typing into one step and steps back and forth', () => {
    const h = undoState()
    record(h, at(''), at('a'), true, 0)
    record(h, at('a'), at('ab'), true, 100)
    record(h, at('ab'), at('ab cat'), false, 200)
    expect(undo(h, at('ab cat'))).toEqual(at('ab'))
    expect(undo(h, at('ab'))).toEqual(at(''))
    expect(undo(h, at(''))).toBeUndefined()
    expect(redo(h, at(''))).toEqual(at('ab'))
    expect(redo(h, at('ab'))).toEqual(at('ab cat'))
    expect(redo(h, at('ab cat'))).toBeUndefined()
  })

  it('starts a new step after a pause', () => {
    const h = undoState()
    record(h, at(''), at('a'), true, 0)
    record(h, at('a'), at('ab'), true, 1000)
    expect(undo(h, at('ab'))).toEqual(at('a'))
  })

  it('keeps a change made outside the box as a step of its own', () => {
    const h = undoState()
    record(h, at(''), at('a'), true, 0)
    expect(undo(h, at('translated'))).toEqual(at('a'))
    expect(redo(h, at('a'))).toEqual(at('translated'))
  })

  it('drops the redo steps after a new edit', () => {
    const h = undoState()
    record(h, at(''), at('a'), false, 0)
    undo(h, at('a'))
    record(h, at(''), at('b'), false, 10)
    expect(redo(h, at('b'))).toBeUndefined()
    expect(undo(h, at('b'))).toEqual(at(''))
  })
})
