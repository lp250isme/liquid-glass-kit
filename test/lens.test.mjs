import { test } from 'node:test'
import assert from 'node:assert/strict'
import { attachGlassLens, rubberBand, stepSpring } from '../src/lens.js'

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
