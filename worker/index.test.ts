import { test } from 'node:test'
import assert from 'node:assert/strict'
import worker from './index.js'

const html = '<html><head><title>x</title></head></html>'

function get(path: string, contentType: string, body = html) {
  const ASSETS = {
    fetch: async () =>
      new Response(body, {
        headers: { 'content-type': contentType, 'cache-control': 'public, max-age=31536000, immutable' },
      }),
  }
  const env = { ASSETS } as unknown as Parameters<typeof worker.fetch>[1]
  return worker.fetch(new Request(`https://yourtaskis.com${path}`), env)
}

test('a missing asset is an uncached 404 instead of the start page', async () => {
  const res = await get('/assets/app-old.js', 'text/html')
  assert.equal(res.status, 404)
  assert.equal(res.headers.get('cache-control'), 'no-store')
})

test('existing assets and pages pass through untouched', async () => {
  const js = await get('/assets/app-new.js', 'text/javascript', 'ok')
  assert.equal(js.status, 200)
  assert.match(js.headers.get('cache-control') ?? '', /immutable/)
  assert.equal(await (await get('/', 'text/html')).text(), html)
})

test('invite links still get their own preview', async () => {
  assert.match(await (await get('/?join=abcd', 'text/html')).text(), /ABCD/)
})
