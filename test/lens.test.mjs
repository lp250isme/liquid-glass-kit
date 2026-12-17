import { test } from 'node:test'
import assert from 'node:assert/strict'
import { attachGlassLens, holePath, rubberBand, stepSpring } from '../src/lens.js'

test('the spring settles exactly on its target, and a long frame does not throw it off', () => {
  const s = { v: 0, vel: 0 }
  stepSpring(s, 120, 5)
  assert.ok(Math.abs(s.v) < 240)
  for (let i = 0; i < 180 && !stepSpring(s, 120, 1 / 60); i++);
  assert.deepEqual(s, { v: 120, vel: 0 })
})

test('the rubber band leaves the inside alone and never passes its limit', () => {
  assert.equal(rubberBand(50, 0, 100), 50)
  assert.ok(rubberBand(1e6, 0, 100, 18) <= 118)
  assert.ok(rubberBand(-1e6, 0, 100, 18) >= -18)
})

test('no host, no lens (server side rendering)', () => {
  assert.equal(attachGlassLens(null), null)
})

test('the hole runs the other way round from the outside, its corners at most half its height', () => {
  const d = holePath(10, 20, 40, 30, 999)
  assert.match(d, /^M-999-999V2999H2999V-999Z/)
  assert.ok(d.includes('M25 20h10a15 15 0 0 1 15 15v0a15 15 0 0 1 -15 15h-10'), d)
})
