import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from '../src/server.js'

async function withServer(run) {
  const server = createServer()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  try {
    await run(`http://127.0.0.1:${port}`)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

test('health, source and status page answer without network calls', async () => {
  await withServer(async (base) => {
    const health = await fetch(`${base}/health`)
    assert.equal(health.status, 200)
    assert.equal(health.headers.get('access-control-allow-origin'), '*')
    const body = await health.json()
    assert.equal(body.status, 'ok')
    assert.equal(body.service, 'books')
    assert.equal(body.configured.mangadex, true)
    assert.equal(body.configured.anilist, true)
    assert.equal(body.configured.jikan, undefined)
    assert.equal(body.configured.anisearch, true)

    const source = await (await fetch(`${base}/api/books/source`)).json()
    assert.deepEqual(source.searchable, ['mangadex', 'anilist'])
    assert.ok(source.providers.includes('anisearch'))
    assert.ok(source.attribution.mangadex)

    const page = await fetch(`${base}/`)
    assert.equal(page.status, 200)
    assert.match(await page.text(), /BAPI/)
  })
})

test('bad input is rejected with 400 or 403 before any upstream call', async () => {
  await withServer(async (base) => {
    const missing = await fetch(`${base}/api/books/search`)
    assert.equal(missing.status, 400)
    assert.deepEqual(await missing.json(), { error: 'Missing q' })

    const unknownSource = await fetch(`${base}/api/books/search?q=frieren&source=nope`)
    assert.equal(unknownSource.status, 400)

    const removedSource = await fetch(`${base}/api/books/search?q=frieren&source=jikan`)
    assert.equal(removedSource.status, 400)

    const unknownBrowse = await fetch(`${base}/api/books/browse?source=nope`)
    assert.equal(unknownBrowse.status, 400)

    const removedBrowse = await fetch(`${base}/api/books/browse?source=jikan`)
    assert.equal(removedBrowse.status, 400)

    const noBrowse = await fetch(`${base}/api/books/browse?source=anisearch`)
    assert.equal(noBrowse.status, 400)

    const badSource = await fetch(`${base}/api/books/manga/nope/123`)
    assert.equal(badSource.status, 400)

    const badChapter = await fetch(`${base}/api/books/chapter/not-a-uuid`)
    assert.equal(badChapter.status, 400)

    const missingImage = await fetch(`${base}/api/books/image`)
    assert.equal(missingImage.status, 400)

    const blockedImage = await fetch(`${base}/api/books/image?u=${encodeURIComponent('http://127.0.0.1/secret')}`)
    assert.equal(blockedImage.status, 403)

    const blockedHost = await fetch(`${base}/api/books/image?u=${encodeURIComponent('https://evil.example/x.png')}`)
    assert.equal(blockedHost.status, 403)

    const notFound = await fetch(`${base}/nope`)
    assert.equal(notFound.status, 404)
  })
})

test('CORS preflight answers 204', async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/api/books/search`, { method: 'OPTIONS' })
    assert.equal(response.status, 204)
    assert.equal(response.headers.get('access-control-allow-methods'), 'GET, HEAD, POST, OPTIONS')
  })
})
