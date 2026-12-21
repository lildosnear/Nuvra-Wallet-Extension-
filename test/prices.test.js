import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hasPriceFeed, normaliseCandles, windowChangePct, fetchTokenCandles } from '../src/wallet/prices.js'

test('feed coverage: BTC WBTC ETH yes, USDC BOB ARCH no', () => {
  assert.equal(hasPriceFeed('BTC'), true)
  assert.equal(hasPriceFeed('WBTC'), true)
  assert.equal(hasPriceFeed('ETH'), true)
  assert.equal(hasPriceFeed('USDC'), false)
  assert.equal(hasPriceFeed('BOB'), false)
  assert.equal(hasPriceFeed('ARCH'), false)
})

test('coinbase candles normalise to oldest first objects', () => {
  const rows = [
    [1797778800, 46092.84, 46411.54, 46135.8, 46331.03, 163.88],
    [1797775200, 45900, 47049.29, 47047.95, 46135.79, 807.51],
  ]
  const out = normaliseCandles(rows)
  assert.equal(out.length, 2)
  assert.equal(out[0].t, 1797775200000)
  assert.equal(out[0].o, 47047.95)
  assert.equal(out[1].c, 46331.03)
  assert.deepEqual(normaliseCandles(null), [])
})

test('window change percent', () => {
  assert.equal(windowChangePct([{ o: 100, c: 110 }, { o: 110, c: 121 }]), 21)
  assert.equal(windowChangePct([{ o: 100, c: 100 }]), null)
  assert.equal(windowChangePct(null), null)
})

test('fetchTokenCandles hits the coinbase pair and returns null without a feed', async () => {
  globalThis.fetch = async (url) => {
    assert.ok(String(url).includes('/products/BTC-USD/candles?granularity=900'))
    return { ok: true, json: async () => [[1797778800, 1, 3, 2, 2.5, 10]] }
  }
  const out = await fetchTokenCandles('WBTC', '1D')
  assert.equal(out[0].c, 2.5)
  assert.equal(await fetchTokenCandles('ARCH', '1D'), null)
})

import { normaliseKrakenCandles } from '../src/wallet/prices.js'

test('kraken candles normalise and coinbase failure falls back', async () => {
  const body = { error: [], result: { XXBTZUSD: [
    [1797133500, '1471.68', '1472.80', '1469.61', '1470.27', '1471.91', '105.8', 187],
  ], last: 1797133500 } }
  const out = normaliseKrakenCandles(body)
  assert.equal(out[0].o, 1471.68)
  assert.equal(out[0].t, 1797133500000)

  globalThis.fetch = async (url) => {
    if (String(url).includes('coinbase')) return { ok: false, status: 403, json: async () => ({}) }
    assert.ok(String(url).includes('api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=15'))
    const now = Math.floor(Date.now() / 1000)
    return { ok: true, json: async () => ({ error: [], result: { XXBTZUSD: [
      [now - 900, '100', '110', '95', '105', '102', '1', 10],
    ] } }) }
  }
  const candles = await fetchTokenCandles('BTC', '1D')
  assert.equal(candles[0].c, 105)
})

import { normaliseCoinGeckoCandles } from '../src/wallet/prices.js'

test('coingecko is the third fallback', async () => {
  assert.deepEqual(
    normaliseCoinGeckoCandles([[1797697800000, 47225, 47241, 47148, 47179]]),
    [{ t: 1797697800000, o: 47225, h: 47241, l: 47148, c: 47179 }],
  )
  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u.includes('coingecko')) {
      const now = Date.now()
      return { ok: true, json: async () => [[now - 900000, 100, 110, 95, 105]] }
    }
    return { ok: false, status: 403, json: async () => ({}) }
  }
  const candles = await fetchTokenCandles('ETH', '1D')
  assert.equal(candles[0].c, 105)
})

import { normaliseArchCandles } from '../src/wallet/prices.js'

test('arch perps index candles are the final fallback', async () => {
  // BTC-PERP: lots_per_unit 1,000,000, so atoms read as dollars.
  assert.deepEqual(
    normaliseArchCandles([{ t: 1797792480000, o: 46831, h: 46844, l: 46803, c: 46809 }], 1000000),
    [{ t: 1797792480000, o: 46831, h: 46844, l: 46803, c: 46809 }],
  )
  // ETH-PERP: lots_per_unit 10,000, so 155066 atoms = $1,550.66.
  assert.equal(normaliseArchCandles([{ t: 1, o: 155066, h: 155066, l: 155066, c: 155066 }], 10000)[0].c, 1550.66)
  assert.deepEqual(normaliseArchCandles(null, 1000000), [])

  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u.includes('perps.arch.network/v2/markets')) {
      return { ok: true, json: async () => [{ market: 0, symbol: 'BTC-PERP', lots_per_unit: 1000000 }] }
    }
    if (u.includes('perps.arch.network/v2/candles')) {
      assert.ok(u.includes('market=0&interval=15m&limit=96'))
      const now = Date.now()
      return { ok: true, json: async () => [{ t: now - 900000, o: 100, h: 110, l: 95, c: 105 }] }
    }
    return { ok: false, status: 403, json: async () => ({}) }
  }
  const candles = await fetchTokenCandles('BTC', '1D')
  assert.equal(candles[0].c, 105)
})
