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

test('fetchQuote builds the documented request through the backend proxy', async () => {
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
  assert.ok(seen.includes('/api/v1/bridge/quote?'))
  assert.ok(!seen.includes('gobob.xyz'))
  assert.ok(seen.includes('srcChain=base'))
  assert.ok(seen.includes('dstChain=bitcoin'))
  assert.ok(seen.includes('amount=250000000'))
  assert.ok(seen.includes('recipient=bc1ptest'))
  assert.equal(q.output, 0.0052)
  assert.equal(q.feesUsd, 5.6)
})

test('catalogue resolves verified tokens and drops unknown ones', async () => {
  const { cataloguePairs } = await import('../src/wallet/gateway.js')
  const pairs = cataloguePairs([
    { srcChain: 'bitcoin', dstChain: 'tron', srcToken: '0x0000000000000000000000000000000000000000', dstToken: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t' },
    { srcChain: 'bitcoin', dstChain: 'solana', srcToken: '0x0000000000000000000000000000000000000000', dstToken: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' },
    { srcChain: 'bitcoin', dstChain: 'solana', srcToken: '0x0000000000000000000000000000000000000000', dstToken: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB' },
    { srcChain: 'bitcoin', dstChain: 'base', srcToken: '0x0000000000000000000000000000000000000000', dstToken: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' },
    { srcChain: 'bitcoin', dstChain: 'base', srcToken: '0x0000000000000000000000000000000000000000', dstToken: '0x000000000000000000000000000000000000dead' },
  ])
  assert.equal(pairs.length, 4)
  // Tron and Solana are native receive chains now: no external /
  // paste-your-address handling on any catalogue side.
  const tron = pairs.find((p) => p.to.chain === 'tron')
  assert.equal(tron.to.symbol, 'USDT')
  assert.equal(tron.to.external, undefined)
  const solana = pairs.filter((p) => p.to.chain === 'solana')
  assert.deepEqual(solana.map((p) => p.to.symbol).sort(), ['USDC', 'USDT'])
  for (const p of pairs) {
    assert.equal(p.from.external, undefined)
    assert.equal(p.to.external, undefined)
  }
})

test('recipient selection: every chain pays the wallet address for that chain', async () => {
  const { walletAddressForChain } = await import('../src/wallet/gateway.js')
  const addresses = {
    bitcoin: 'bc1pwallet', bob: '0xEVMWALLET',
    tron: 'TWalletTronAddress', solana: 'WalletSolanaAddress',
  }
  assert.equal(walletAddressForChain('bitcoin', addresses), 'bc1pwallet')
  assert.equal(walletAddressForChain('tron', addresses), 'TWalletTronAddress')
  assert.equal(walletAddressForChain('solana', addresses), 'WalletSolanaAddress')
  for (const evm of ['ethereum', 'base', 'arbitrum', 'polygon', 'bsc', 'avalanche', 'unichain', 'hyperevm', 'robinhood']) {
    assert.equal(walletAddressForChain(evm, addresses), '0xEVMWALLET')
  }
  assert.equal(walletAddressForChain('tron', null), null)
  assert.equal(walletAddressForChain('solana', {}), null)
})

test('every catalogue token has an icon and bundled icons exist on disk', async () => {
  const { existsSync } = await import('node:fs')
  const registry = (await import('../src/wallet/tokenRegistry.json', { with: { type: 'json' } })).default
  // Tron/Solana registry entries carry no logo: gateway LOCAL_ICONS
  // covers USDT/USDC symbols with bundled home icons.
  for (const [chain, tokens] of Object.entries(registry)) {
    for (const t of Object.values(tokens)) {
      if (chain === 'tron' || chain === 'solana') continue
      assert.ok(t.logo, `${chain} ${t.symbol} has no logo`)
      if (t.logo.startsWith('/')) {
        assert.ok(existsSync(new URL(`../public${t.logo}`, import.meta.url)),
          `${chain} ${t.symbol} bundled logo missing on disk: ${t.logo}`)
      }
    }
  }
  // Robinhood stock tokens all use bundled icons, never remote or
  // letter tiles (Desmond spotted LL/LU/ME/MS tiles 2026-12-25).
  for (const t of Object.values(registry.robinhood)) {
    if (['CASHCAT', 'cbBTC', 'PONS', 'SFI', 'USDG', 'W0G'].includes(t.symbol)) continue
    assert.equal(t.logo, `/perps/${t.symbol}.png`, `robinhood ${t.symbol} logo`)
  }
})

test('fetchRoutes reads through the backend proxy and surfaces its error copy', async () => {
  const { fetchRoutes } = await import('../src/wallet/gateway.js')
  let seen = ''
  globalThis.fetch = async (url) => {
    seen = String(url)
    return { ok: true, json: async () => [{ srcChain: 'bitcoin' }] }
  }
  assert.deepEqual(await fetchRoutes(), [{ srcChain: 'bitcoin' }])
  assert.ok(seen.includes('/api/v1/bridge/routes'))
  assert.ok(!seen.includes('gobob.xyz'))

  globalThis.fetch = async () => ({
    ok: false, status: 502,
    json: async () => ({ error: { code: 'GATEWAY_UPSTREAM', message: 'The bridge routes could not be read right now (Gateway answered 403). Try again in a moment.' } }),
  })
  await assert.rejects(fetchRoutes(), /Gateway answered 403/)
})
