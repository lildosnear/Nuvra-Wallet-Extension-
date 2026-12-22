import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  BRIDGE_PAIRS, availablePairs, toUnits, fromUnits, normaliseQuote, fetchQuote, BTC_TOKEN,
} from '../src/wallet/gateway.js'

test('only pairs present in live routes are offered, both directions', () => {
  const routes = [
    { srcChain: 'bitcoin', dstChain: 'base', srcToken: BTC_TOKEN, dstToken: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913' },
    { srcChain: 'base', dstChain: 'bitcoin', srcToken: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', dstToken: BTC_TOKEN },
  ]
  const pairs = availablePairs(routes)
  assert.equal(pairs.length, 2)
  assert.equal(pairs[0].from.symbol, 'BTC')
  assert.equal(pairs[1].from.symbol, 'USDC')
  assert.equal(availablePairs(null).length, 0)
})

test('unit conversion round trips', () => {
  assert.equal(toUnits('0.1', 8), '10000000')
  assert.equal(toUnits('250', 6), '250000000')
  assert.equal(toUnits('1.23456789', 8), '123456789')
  assert.equal(fromUnits('10000000', 8), 0.1)
})

test('onramp quote normalises to screen values', () => {
  const pair = BRIDGE_PAIRS[0]
  const q = normaliseQuote({
    onramp: {
      inputAmount: { address: BTC_TOKEN, amount: '10000000', chain: 'bitcoin', usd: '4700.50' },
      outputAmount: { address: pair.to.token, amount: '4680000000', chain: 'base', usd: '4680.00' },
      fees: { address: BTC_TOKEN, amount: '40000', chain: 'bitcoin', usd: '18.80' },
      estimatedTimeInSecs: 600,
      slippage: '100',
      priceImpact: '-0.001',
    },
  }, pair)
  assert.equal(q.kind, 'onramp')
  assert.equal(q.input, 0.1)
  assert.equal(q.output, 4680)
  assert.equal(q.feesUsd, 18.8)
  assert.equal(q.etaSecs, 600)
  assert.equal(q.slippageBps, 100)
})

test('fetchQuote builds the documented request', async () => {
  let seen = ''
  globalThis.fetch = async (url) => {
    seen = String(url)
    return {
      ok: true,
      json: async () => ({
        offramp: {
          inputAmount: { address: 'x', amount: '250000000', chain: 'base', usd: '250' },
          outputAmount: { address: BTC_TOKEN, amount: '520000', chain: 'bitcoin', usd: '244.40' },
          totalFeeUsd: '5.60',
          estimatedTimeInSecs: 900,
          slippage: 100,
        },
      }),
    }
  }
  const pair = { ...BRIDGE_PAIRS[0], from: BRIDGE_PAIRS[0].to, to: BRIDGE_PAIRS[0].from }
  const q = await fetchQuote({
    pair, amount: '250', sender: '0xabc', recipient: 'bc1ptest', refundAddress: '0xabc',
  })
  assert.ok(seen.includes('/v4/get-quote?'))
  assert.ok(seen.includes('srcChain=base'))
  assert.ok(seen.includes('dstChain=bitcoin'))
  assert.ok(seen.includes('amount=250000000'))
  assert.ok(seen.includes('recipient=bc1ptest'))
  assert.equal(q.output, 0.0052)
  assert.equal(q.feesUsd, 5.6)
})
