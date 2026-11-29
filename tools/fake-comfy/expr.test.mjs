import assert from 'node:assert/strict'
import { test } from 'node:test'

import { evaluate, roundHalfEven } from './expr.mjs'

test('H3 frame count expression gives 17k + 5 frames', () => {
  const h3 = 'max(5, round(a * 24)) + (5 - (max(5, round(a * 24)) % 17)) % 17'
  assert.equal(evaluate(h3, { a: 2 }), 56)
  assert.equal(evaluate(h3, { a: 5 }), 124)
  assert.equal(evaluate(h3, { a: 10 }), 243)
})

test('python semantics: int truncates, % floors, round to even', () => {
  assert.equal(evaluate('(int((a - 1) / 8)) * 8 + 1', { a: 120 }), 113)
  assert.equal(evaluate('-7 % 3'), 2)
  assert.equal(evaluate('7 // 2'), 3)
  assert.equal(roundHalfEven(2.5), 2)
  assert.equal(roundHalfEven(3.5), 4)
  assert.equal(evaluate('2 ** 3 + 1'), 9)
})

test('unknown names fail loudly', () => {
  assert.throws(() => evaluate('b + 1', { a: 1 }), /unknown name b/)
})
