import { describe, expect, it } from 'vitest'

import { fallbackName } from './create'

describe('fallbackName', () => {
  it('takes the first phrase and cuts a long one at a word', () => {
    expect(fallbackName('A fishing boat captain in his 40s, weathered face, dark beard')).toBe('A fishing boat')
    expect(fallbackName('Old keeper, grey coat')).toBe('Old keeper')
  })

  it('cuts text without spaces by length', () => {
    expect(fallbackName('一位四十多岁的渔船船长，脸庞饱经风霜，留着深色胡须')).toBe('一位四十多岁的渔船船长')
    expect(fallbackName('一位四十多岁、脸庞饱经风霜、留着深色胡须、穿黄色雨衣的渔船船长')).toHaveLength(18)
  })

  it('names an empty description as a new role', () => {
    expect(fallbackName('  ')).toBe('p2.newRole')
  })
})
