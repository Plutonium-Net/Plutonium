import test from 'node:test'
import assert from 'node:assert/strict'
import { Throttle, clampInt, trimString } from '../src/util.js'

test('trimString trims, limits and ignores non-strings', () => {
  assert.equal(trimString('  hello  '), 'hello')
  assert.equal(trimString('abcdef', 3), 'abc')
  assert.equal(trimString(null), '')
  assert.equal(trimString(42), '')
})

test('clampInt clamps values and uses the fallback for bad input', () => {
  assert.equal(clampInt('5', { min: 1, max: 10, fallback: 3 }), 5)
  assert.equal(clampInt('50', { min: 1, max: 25, fallback: 12 }), 25)
  assert.equal(clampInt('0', { min: 1, max: 25, fallback: 12 }), 1)
  assert.equal(clampInt('abc', { min: 1, max: 25, fallback: 12 }), 12)
  assert.equal(clampInt(undefined, { min: 1, max: 25, fallback: 12 }), 12)
})

test('Throttle keeps order and spaces task starts', async () => {
  const throttle = new Throttle(40)
  const times = []
  const started = Date.now()
  const run = (id) =>
    throttle.run(async () => {
      times.push({ id, at: Date.now() - started })
      return id
    })
  const results = await Promise.all([run(1), run(2), run(3)])
  assert.deepEqual(results, [1, 2, 3])
  assert.equal(times.length, 3)
  assert.ok(times[1].at - times[0].at >= 30, `gap 1 -> 2 was ${times[1].at - times[0].at}ms`)
  assert.ok(times[2].at - times[1].at >= 30, `gap 2 -> 3 was ${times[2].at - times[1].at}ms`)
})

test('Throttle keeps working after a task fails', async () => {
  const throttle = new Throttle(0)
  await assert.rejects(throttle.run(async () => { throw new Error('boom') }), /boom/)
  assert.equal(await throttle.run(async () => 'ok'), 'ok')
})
