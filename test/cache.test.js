import test from 'node:test'
import assert from 'node:assert/strict'
import { TtlCache } from '../src/cache.js'

test('wrap caches results and shares work in flight', async () => {
  const cache = new TtlCache({ max: 10, ttl: 1000 })
  let calls = 0
  const factory = async () => {
    calls += 1
    await new Promise((resolve) => setTimeout(resolve, 10))
    return { value: 42 }
  }
  const [first, second] = await Promise.all([
    cache.wrap('key', 1000, factory),
    cache.wrap('key', 1000, factory),
  ])
  assert.equal(calls, 1)
  assert.deepEqual(first, { value: 42 })
  assert.deepEqual(second, { value: 42 })
  await cache.wrap('key', 1000, factory)
  assert.equal(calls, 1)
  assert.equal(cache.size, 1)
})

test('wrap does not cache a rejection', async () => {
  const cache = new TtlCache({ max: 10, ttl: 1000 })
  let calls = 0
  await assert.rejects(
    cache.wrap('key', 1000, async () => {
      calls += 1
      throw new Error('upstream down')
    }),
    /upstream down/,
  )
  assert.equal(calls, 1)
  assert.equal(cache.get('key'), undefined)
  const value = await cache.wrap('key', 1000, async () => 'recovered')
  assert.equal(value, 'recovered')
})

test('entries expire and the cache evicts the oldest when full', async () => {
  const cache = new TtlCache({ max: 2, ttl: 20 })
  cache.set('a', 1, 20)
  cache.set('b', 2, 1000)
  cache.set('c', 3, 1000)
  assert.equal(cache.get('a'), undefined)
  assert.equal(cache.get('b'), 2)
  assert.equal(cache.get('c'), 3)
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(cache.get('b'), 2)
  cache.set('short', 4, 10)
  await new Promise((resolve) => setTimeout(resolve, 25))
  assert.equal(cache.get('short'), undefined)
})
