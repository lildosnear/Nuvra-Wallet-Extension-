import { test } from 'node:test'
import assert from 'node:assert/strict'
import { base58 } from '@scure/base'
import {
  PERPS_BASE, PERPS_MARKETS_BASE, archAccountHex, priceUsd, atomsUsd, sizeUnits,
  change24hPct, maxLeverage, fetchMarkets, fetchAccount, fetchCandles,
} from '../src/wallet/perps.js'

// Shapes mirror the official Perps API docs examples.
const BTC_MARKET = {
  market: 0, symbol: 'BTC-PERP', lots_per_unit: 1_000_000,
  index_price: 48553, mark_price: 48553, bid: 48542, ask: 48567,
  funding_rate_ppm_per_hour: 3, initial_margin_ppm: 50000,
  maintenance_margin_ppm: 25000, taker_fee_ppm: 200,
  volume_24h: 302098998072, open_24h: 47806,
}

test('account base stays testnet; markets read mainnet prices only', () => {
  assert.equal(PERPS_BASE, 'https://perps.arch.network/testnet')
  assert.equal(PERPS_MARKETS_BASE, 'https://perps.arch.network')
})

test('arch account hex is the base58 Arch address decoded', () => {
  const pubkey = new Uint8Array(32).fill(7)
  const address = base58.encode(pubkey)
  assert.equal(archAccountHex(address), '07'.repeat(32))
  assert.equal(archAccountHex('not-an-address!!'), null)
  assert.equal(archAccountHex(base58.encode(new Uint8Array(10))), null)
  assert.equal(archAccountHex(undefined), null)
})

test('price conversion: atoms per lot to dollars per unit', () => {
  // Docs example: 48553 atoms per lot at 1,000,000 lots per BTC is $48,553.
  assert.equal(priceUsd(48553, 1_000_000), 48553)
  assert.equal(priceUsd(null, 1_000_000), null)
  assert.equal(priceUsd(48553, 0), null)
})

test('atoms and size conversions keep signs', () => {
  assert.equal(atomsUsd(100_000_000), 100)
  assert.equal(atomsUsd(-9714), -0.009714)
  assert.equal(sizeUnits(1000, 1_000_000), 0.001)
  assert.equal(sizeUnits(-2500, 1_000_000), -0.0025)
})

test('24h change and max leverage from market fields', () => {
  const pct = change24hPct(BTC_MARKET)
  assert.ok(Math.abs(pct - ((48553 - 47806) / 47806) * 100) < 1e-9)
  assert.equal(change24hPct({ ...BTC_MARKET, open_24h: null }), null)
  assert.equal(maxLeverage(BTC_MARKET), 20)
  assert.equal(maxLeverage({}), null)
})

function stubFetch(handler) {
  globalThis.fetch = async (url) => handler(String(url))
}

test('fetchMarkets returns the list and rejects a bad read', async () => {
  stubFetch((u) => {
    assert.equal(u, 'https://perps.arch.network/v2/markets')
    return { status: 200, json: async () => [BTC_MARKET] }
  })
  assert.deepEqual(await fetchMarkets(), [BTC_MARKET])

  stubFetch(() => ({ status: 404, json: async () => null }))
  await assert.rejects(() => fetchMarkets())
})

test('fetchAccount maps unknown_account to the none state', async () => {
  stubFetch((u) => {
    assert.ok(u.includes('/testnet/v2/account?account='))
    return { status: 422, json: async () => ({ error: 'unknown_account' }) }
  })
  assert.deepEqual(await fetchAccount('ab'.repeat(32)), { state: 'none' })

  const account = { account: 'ab', equity: 99990286, positions: [] }
  stubFetch(() => ({ status: 200, json: async () => account }))
  assert.deepEqual(await fetchAccount('ab'.repeat(32)), { state: 'ok', account })

  stubFetch(() => ({ status: 500, json: async () => null }))
  await assert.rejects(() => fetchAccount('ab'.repeat(32)))
})

test('fetchCandles reads mainnet candles for a market', async () => {
  const candles = [{ t: 1797760800000, o: 46421, h: 46434, l: 46204, c: 46336, v: 24230762464 }]
  stubFetch((u) => {
    assert.equal(u, 'https://perps.arch.network/v2/candles?market=0&interval=1h&limit=72')
    return { status: 200, json: async () => candles }
  })
  assert.deepEqual(await fetchCandles(0), candles)

  stubFetch(() => ({ status: 404, json: async () => null }))
  await assert.rejects(() => fetchCandles(0))
})
