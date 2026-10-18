import { describe, expect, it } from 'vitest'

import { DEFAULT_LENS, FILM_LOOKS, lensPrompt, STACK, stackOf } from './lens'

describe('lensPrompt', () => {
  it('describes camera, glass, focal length and aperture', () => {
    expect(lensPrompt(DEFAULT_LENS)).toBe('Shot on Panavision DXL2 with Arri Signature Prime lens, 35mm focal length, f/4.')
  })

  it('appends the look stack in a fixed order', () => {
    const prompt = lensPrompt({ ...DEFAULT_LENS, palette: 'teal-orange', genre: 'film-noir' })
    expect(prompt).toContain(`Look: ${STACK.genre['film-noir']}; ${STACK.palette['teal-orange']}.`)
  })

  it('skips empty stack entries', () => {
    expect(lensPrompt({ ...DEFAULT_LENS, rhythm: '' })).not.toContain('Look:')
  })

  it('only uses known keys in the film looks', () => {
    for (const look of FILM_LOOKS) for (const [k, v] of Object.entries(look.stack)) expect(STACK[k as keyof typeof STACK][v!]).toBeTruthy()
  })
})

describe('stackOf', () => {
  it('extracts only the stack fields', () => {
    expect(stackOf({ ...DEFAULT_LENS, genre: 'documentary' })).toEqual({ genre: 'documentary', rhythm: undefined, lighting: undefined, palette: undefined, styling: undefined })
  })
})
