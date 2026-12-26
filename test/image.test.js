import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchImage, isAllowedImageUrl } from '../src/image.js'

test('isAllowedImageUrl allows only https hosts on the list', () => {
  assert.equal(isAllowedImageUrl('https://uploads.mangadex.org/covers/abc/cover.jpg'), true)
  assert.equal(isAllowedImageUrl('https://cmdxd98sb0x3yprd.mangadex.network/data/hash/1.png'), true)
  assert.equal(isAllowedImageUrl('https://s4.anilist.co/file/cover.jpg'), true)
  assert.equal(isAllowedImageUrl('https://www.anisearch.com/cover-l.jpg'), true)

  assert.equal(isAllowedImageUrl('https://cdn.myanimelist.net/images/manga/1.jpg'), false)

  assert.equal(isAllowedImageUrl('http://uploads.mangadex.org/covers/abc/cover.jpg'), false)
  assert.equal(isAllowedImageUrl('http://127.0.0.1/secret'), false)
  assert.equal(isAllowedImageUrl('https://evil.example/cover.jpg'), false)
  assert.equal(isAllowedImageUrl('https://mangadex.org.evil.example/cover.jpg'), false)
  assert.equal(isAllowedImageUrl('https://user:pass@uploads.mangadex.org/cover.jpg'), false)
  assert.equal(isAllowedImageUrl('not a url'), false)
  assert.equal(isAllowedImageUrl(''), false)
})

test('isAllowedImageUrl accepts configured extra hosts', () => {
  assert.equal(isAllowedImageUrl('https://img.example.com/a.png', ['img.example.com']), true)
  assert.equal(isAllowedImageUrl('https://a.img.example.com/a.png', ['img.example.com']), true)
  assert.equal(isAllowedImageUrl('https://other.example.com/a.png', ['img.example.com']), false)
})

test('fetchImage returns image details and follows allowed redirects only', async () => {
  const calls = []
  const fetchImpl = async (url) => {
    calls.push(url)
    if (calls.length === 1) {
      return { status: 302, headers: new Headers({ location: 'https://uploads.mangadex.org/final.png' }) }
    }
    return {
      status: 200,
      ok: true,
      headers: new Headers({ 'content-type': 'image/png; charset=binary', 'content-length': '100' }),
      body: null,
    }
  }
  const image = await fetchImage('https://uploads.mangadex.org/start.png', { fetchImpl, maxBytes: 1000 })
  assert.equal(calls.length, 2)
  assert.equal(calls[1], 'https://uploads.mangadex.org/final.png')
  assert.equal(image.contentType, 'image/png')
  assert.equal(image.contentLength, 100)
})

test('fetchImage blocks a redirect to a host that is not allowed', async () => {
  const fetchImpl = async () => ({
    status: 302,
    headers: new Headers({ location: 'https://evil.example/page.png' }),
    body: null,
  })
  await assert.rejects(
    fetchImage('https://uploads.mangadex.org/start.png', { fetchImpl }),
    (error) => error.status === 403 && /not allowed/.test(error.message),
  )
})

test('fetchImage blocks non-image answers and images that are too large', async () => {
  const htmlImpl = async () => ({
    status: 200,
    ok: true,
    headers: new Headers({ 'content-type': 'text/html' }),
    body: null,
  })
  await assert.rejects(
    fetchImage('https://uploads.mangadex.org/start.png', { fetchImpl: htmlImpl }),
    (error) => error.status === 415,
  )

  const bigImpl = async () => ({
    status: 200,
    ok: true,
    headers: new Headers({ 'content-type': 'image/png', 'content-length': '5000' }),
    body: null,
  })
  await assert.rejects(
    fetchImage('https://uploads.mangadex.org/start.png', { fetchImpl: bigImpl, maxBytes: 1000 }),
    (error) => error.status === 413,
  )
})
