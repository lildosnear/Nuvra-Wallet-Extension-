// BOB Gateway bridge reads (slice 1, 2026-12-22).
//
// Gateway is BOB's native BTC swap protocol: BTC to and from tokens
// on 10 chains, token to token on BOB and Plasma. It has no
// testnet; quotes are public mainnet reads that move no funds, the
// same class as the Arch Prime price reads Desmond opened on
// 2026-12-20. Execution stays gated until the mainnet phase.
//
// API shapes from the official docs and the @gobob/bob-sdk 6.8.0
// type definitions: GET /v4/get-routes -> RouteInfo[],
// GET /v4/get-quote -> { onramp | offramp | tokenSwap }.

export const GATEWAY_BASE = 'https://gateway-api-mainnet.gobob.xyz'
export const BTC_TOKEN = '0x0000000000000000000000000000000000000000'

// Curated bridge pairs. A pair is only offered when the live routes
// list contains it; nothing here is assumed available.
export const BRIDGE_PAIRS = [
  {
    id: 'btc-usdc-base',
    from: { symbol: 'BTC', chain: 'bitcoin', chainLabel: 'Bitcoin', token: BTC_TOKEN, decimals: 8, img: '/home/token_btc.png' },
    to: { symbol: 'USDC', chain: 'base', chainLabel: 'Base', token: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', decimals: 6, img: '/home/token_usdc.png' },
  },
  {
    id: 'btc-usdc-ethereum',
    from: { symbol: 'BTC', chain: 'bitcoin', chainLabel: 'Bitcoin', token: BTC_TOKEN, decimals: 8, img: '/home/token_btc.png' },
    to: { symbol: 'USDC', chain: 'ethereum', chainLabel: 'Ethereum', token: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', decimals: 6, img: '/home/token_usdc.png' },
  },
  {
    id: 'btc-usdt-ethereum',
    from: { symbol: 'BTC', chain: 'bitcoin', chainLabel: 'Bitcoin', token: BTC_TOKEN, decimals: 8, img: '/home/token_btc.png' },
    to: { symbol: 'USDT', chain: 'ethereum', chainLabel: 'Ethereum', token: '0xdAC17F958D2ee523a2206206994597C13D831ec7', decimals: 6, img: '/home/token_usdt.png' },
  },
  {
    id: 'btc-usdc-arbitrum',
    from: { symbol: 'BTC', chain: 'bitcoin', chainLabel: 'Bitcoin', token: BTC_TOKEN, decimals: 8, img: '/home/token_btc.png' },
    to: { symbol: 'USDC', chain: 'arbitrum', chainLabel: 'Arbitrum', token: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', decimals: 6, img: '/home/token_usdc.png' },
  },
  {
    id: 'btc-cbbtc-base',
    from: { symbol: 'BTC', chain: 'bitcoin', chainLabel: 'Bitcoin', token: BTC_TOKEN, decimals: 8, img: '/home/token_btc.png' },
    to: { symbol: 'cbBTC', chain: 'base', chainLabel: 'Base', token: '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf', decimals: 8, img: '/home/token_btc.png' },
  },
  {
    id: 'btc-wbtc-ethereum',
    from: { symbol: 'BTC', chain: 'bitcoin', chainLabel: 'Bitcoin', token: BTC_TOKEN, decimals: 8, img: '/home/token_btc.png' },
    to: { symbol: 'WBTC', chain: 'ethereum', chainLabel: 'Ethereum', token: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599', decimals: 8, img: '/home/token_btc.png' },
  },
]

export function reversePair(pair) {
  return { id: `${pair.id}-rev`, from: pair.to, to: pair.from }
}

// Both directions of every curated pair.
export function allPairs() {
  return BRIDGE_PAIRS.flatMap((p) => [p, reversePair(p)])
}

// Keep only pairs the live routes list actually contains. Pure.
export function availablePairs(routes) {
  if (!Array.isArray(routes)) return []
  const has = (pair) => routes.some((r) =>
    r.srcChain === pair.from.chain &&
    r.dstChain === pair.to.chain &&
    r.srcToken.toLowerCase() === pair.from.token.toLowerCase() &&
    r.dstToken.toLowerCase() === pair.to.token.toLowerCase())
  return allPairs().filter(has)
}

export async function fetchRoutes() {
  const res = await fetch(`${GATEWAY_BASE}/v4/get-routes`)
  if (!res.ok) throw new Error(`routes read failed (${res.status})`)
  return res.json()
}

// Human amount string -> smallest unit string. Pure.
export function toUnits(amount, decimals) {
  const [whole, frac = ''] = String(amount).split('.')
  const padded = (frac + '0'.repeat(decimals)).slice(0, decimals)
  return (BigInt(whole || '0') * 10n ** BigInt(decimals) + BigInt(padded || '0')).toString()
}

// Smallest unit string -> human number. Pure.
export function fromUnits(units, decimals) {
  return Number(BigInt(units)) / 10 ** decimals
}

// Normalise a Gateway quote (any of the three kinds) into what the
// screen shows. Pure.
export function normaliseQuote(body, pair) {
  const kind = body?.onramp ? 'onramp' : body?.offramp ? 'offramp' : body?.tokenSwap ? 'tokenSwap' : null
  if (!kind) throw new Error('unrecognised quote')
  const q = body[kind]
  return {
    kind,
    input: fromUnits(q.inputAmount.amount, pair.from.decimals),
    inputUsd: q.inputAmount.usd != null ? Number(q.inputAmount.usd) : null,
    output: fromUnits(q.outputAmount.amount, pair.to.decimals),
    outputUsd: q.outputAmount.usd != null ? Number(q.outputAmount.usd) : null,
    feesUsd: q.totalFeeUsd != null ? Number(q.totalFeeUsd)
      : q.fees?.usd != null ? Number(q.fees.usd) : null,
    etaSecs: q.estimatedTimeInSecs ?? null,
    slippageBps: q.slippage != null ? Number(q.slippage) : null,
    priceImpact: q.priceImpact != null ? Number(q.priceImpact) : null,
  }
}

export async function fetchQuote({ pair, amount, sender, recipient, refundAddress }) {
  const params = new URLSearchParams({
    srcChain: pair.from.chain,
    dstChain: pair.to.chain,
    srcToken: pair.from.token,
    dstToken: pair.to.token,
    recipient,
    amount: toUnits(amount, pair.from.decimals),
  })
  if (sender) params.set('sender', sender)
  if (refundAddress) params.set('refundAddress', refundAddress)
  const res = await fetch(`${GATEWAY_BASE}/v4/get-quote?${params}`)
  if (!res.ok) {
    let detail = ''
    try { detail = (await res.json())?.message || '' } catch { /* keep status only */ }
    throw new Error(detail || `quote failed (${res.status})`)
  }
  return normaliseQuote(await res.json(), pair)
}
