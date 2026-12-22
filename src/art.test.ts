import { describe, expect, test } from 'bun:test'
import { parseArtUrl } from './art'

describe('artwork URL guard', () => {
  test('allows public http(s) image hosts', () => {
    expect(parseArtUrl('https://p2.music.126.net/example.jpg')).not.toBeNull()
    expect(parseArtUrl('https://cdn-images.dzcdn.net/images/cover/x/1000x1000.jpg')).not.toBeNull()
  })

  test('blocks local, private and non-http URLs', () => {
    const blocked = [
      'http://127.0.0.1/x.jpg',
      'http://localhost/x.jpg',
      'http://10.0.0.5/x.jpg',
      'http://192.168.1.2/x.jpg',
      'http://169.254.169.254/latest/meta-data',
      'http://172.16.0.1/x.jpg',
      'http://[::1]/x.jpg',
      'file:///etc/passwd',
      'ftp://example.com/x.jpg',
      'https://user:pass@example.com/x.jpg',
    ]
    for (const url of blocked) expect(parseArtUrl(url)).toBeNull()
  })

  test('rejects empty and malformed values', () => {
    expect(parseArtUrl('')).toBeNull()
    expect(parseArtUrl('not a url')).toBeNull()
  })
})
