// BOB Gateway bridge reads proxy: mocked upstream, so these
// tests prove the proxy contract without touching the real
// Gateway host (which Cloudflare-blocks this sandbox anyway).
// The key must travel only from server env to upstream, the
// client surface is two allowlisted GETs, and an upstream
// 403 challenge page surfaces as our clean error shape.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../src/app.js'
import { createStore } from '../src/store.js'
import { createDevMailer } from '../src/mailer.js'

const ROUTES = [
  { srcChain: 'bitcoin', dstChain: 'base', srcToken: '0x0000000000000000000000000000000000000000', dstToken: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' },
]
const QUOTE = {
  onramp: {
    inputAmount: { amount: '10000000', usd: '4700' },
    outputAmount: { amount: '4680000000', usd: '4680' },
    estimatedTimeInSecs: 600, slippage: '100',
  },
}

let server, base, upstreamCalls, upstreamMode

function mockUpstream(url, opts) {
  upstreamCalls.push({ url: String(url), headers: opts.headers })
  if (upstreamMode === 'challenge') {
    return Promise.resolve({
      ok: false, status: 403,
      text: async () => '<html><title>Attention Required</title></html>',
    })
  }
  if (upstreamMode === 'quote-refused') {
    return Promise.resolve({
      ok: false, status: 400,
      text: async () => JSON.stringify({ message: 'Amount below minimum' }),
    })
  }
  const body = String(url).includes('/v4/get-routes') ? ROUTES : QUOTE
  return Promise.resolve({ ok: true, status: 200, text: async () => JSON.stringify(body) })
}

before(async () => {
  upstreamCalls = []
  upstreamMode = 'ok'
  const app = createApp({
    store: createStore(),
    mailer: createDevMailer(),
    config: {
      gateway: { apiKey: 'test-key-not-real', fetchImpl: mockUpstream, routesCacheMs: 60 * 1000 },
    },
  })
  await new Promise((resolve) => { server = app.listen(0, resolve) })
  base = `http://localhost:${server.address().port}`
})
after(() => server.close())

const QUOTE_QS = 'srcChain=bitcoin&dstChain=base'
  + '&srcToken=0x0000000000000000000000000000000000000000'
  + '&dstToken=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
  + '&recipient=0x1111111111111111111111111111111111111111&amount=10000000'

test('routes proxy forwards with the server side key and caches briefly', async () => {
  const first = await fetch(`${base}/api/v1/bridge/routes`)
  assert.equal(first.status, 200)
  assert.deepEqual(await first.json(), ROUTES)
  assert.equal(first.headers.get('x-nuvra-cache'), 'miss')
  const second = await fetch(`${base}/api/v1/bridge/routes`)
  assert.equal(second.headers.get('x-nuvra-cache'), 'hit')
  const routeCalls = upstreamCalls.filter((c) => c.url.includes('/v4/get-routes'))
  assert.equal(routeCalls.length, 1)
  assert.equal(routeCalls[0].headers.Authorization, 'Bearer test-key-not-real')
})

test('quote proxy forwards only allowlisted params', async () => {
  const res = await fetch(`${base}/api/v1/bridge/quote?${QUOTE_QS}&sender=bc1qexampleaddress`)
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), QUOTE)
  const call = upstreamCalls.find((c) => c.url.includes('/v4/get-quote'))
  assert.ok(call.url.includes('srcChain=bitcoin'))
  assert.ok(call.url.includes('amount=10000000'))
  assert.ok(!call.url.includes('affiliates'))
})

test('quote validation rejects bad chains, amounts, addresses and extra params', async () => {
  for (const qs of [
    QUOTE_QS.replace('dstChain=base', 'dstChain=evil'),
    QUOTE_QS.replace('amount=10000000', 'amount=0'),
    QUOTE_QS.replace('amount=10000000', 'amount=1.5'),
    QUOTE_QS.replace('recipient=0x1111111111111111111111111111111111111111', 'recipient=../../etc'),
    `${QUOTE_QS}&affiliates=0xattacker,500`,
  ]) {
    const res = await fetch(`${base}/api/v1/bridge/quote?${qs}`)
    assert.equal(res.status, 400, qs)
    assert.equal((await res.json()).error.code, 'BAD_QUOTE')
  }
})

test('upstream 403 challenge surfaces clean, never raw HTML', async () => {
  upstreamMode = 'quote-refused'
  const refused = await fetch(`${base}/api/v1/bridge/quote?${QUOTE_QS}`)
  assert.equal(refused.status, 502)
  const refusedBody = await refused.json()
  assert.equal(refusedBody.error.code, 'GATEWAY_UPSTREAM')
  assert.ok(refusedBody.error.message.includes('Amount below minimum'))

  upstreamMode = 'challenge'
  const res = await fetch(`${base}/api/v1/bridge/quote?${QUOTE_QS}`)
  assert.equal(res.status, 502)
  const text = await res.text()
  assert.ok(!text.includes('<html>'))
  assert.ok(JSON.parse(text).error.message.includes('403'))
  upstreamMode = 'ok'
})

test('keyless proxy sends no Authorization header', async () => {
  const calls = []
  const app = createApp({
    store: createStore(),
    mailer: createDevMailer(),
    config: {
      gateway: {
        fetchImpl: async (url, opts) => {
          calls.push(opts.headers)
          return { ok: true, status: 200, text: async () => JSON.stringify(ROUTES) }
        },
      },
    },
  })
  const srv = app.listen(0)
  try {
    const res = await fetch(`http://localhost:${srv.address().port}/api/v1/bridge/routes`)
    assert.equal(res.status, 200)
    assert.equal(calls[0].Authorization, undefined)
  } finally {
    srv.close()
  }
})
