import test from 'node:test'
import assert from 'node:assert/strict'
import { createClient } from '../frontend/src/api.ts'

const origin = 'https://example123.execute-api.ap-south-1.amazonaws.com'

test('an unset base keeps the local proxy and local extraction available', async t => {
  const client = createClient()
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({status:'ok'}))
  assert.equal(client.cloud, false)
  await client.request('health')
  assert.equal(mock.mock.calls[0].arguments[0], '/api/health')
})

test('cloud GET and POST use the configured origin without credentials', async t => {
  const client = createClient(origin + '/')
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({status:'ok'}))
  assert.equal(client.cloud, true)
  await client.request('reports/demo')
  await client.request('reports/add', {synthetic:true})
  assert.equal(mock.mock.calls[0].arguments[0], origin + '/api/reports/demo')
  const [url, options] = mock.mock.calls[1].arguments
  assert.equal(url, origin + '/api/reports/add')
  assert.equal(options.method, 'POST')
  assert.equal(options.credentials, 'omit')
  assert.equal(options.redirect, 'error')
  assert.deepEqual(JSON.parse(options.body), {synthetic:true})
  await assert.rejects(client.request('reports/extract', {}), /disabled/)
  assert.equal(mock.mock.callCount(), 2)
})

test('a bad cloud address fails closed before sending any request', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => assert.fail('No network'))
  for (const base of [' ', 'http://localhost:8000', origin + '/api', origin + '?key=private', origin + '.invalid']) {
    await assert.rejects(createClient(base).request('presets'), /VITE_API_BASE_URL/)
  }
  assert.equal(mock.mock.callCount(), 0)
})

test('cloud errors are visible without a local retry', async t => {
  const client = createClient(origin)
  const mock = t.mock.method(globalThis, 'fetch', async () => { throw Error('network') })
  await assert.rejects(client.request('presets'), /Cloud API unavailable/)
  mock.mock.mockImplementation(async () => new Response('busy', {status:429}))
  await assert.rejects(client.request('greedy', {}), /busy/)
  mock.mock.mockImplementation(async () => new Response('<html>', {status:502}))
  await assert.rejects(client.request('optimize', {}), /Cloud API unavailable/)
  mock.mock.mockImplementation(async () => Response.json({error:'Invalid report'}, {status:400}))
  await assert.rejects(client.request('reports/add', {}), /Invalid report/)
  assert.equal(mock.mock.callCount(), 4)
  assert.ok(mock.mock.calls.every(call => call.arguments[0].startsWith(origin + '/api/')))
})
