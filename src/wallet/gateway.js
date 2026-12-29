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
//
// Reads go through the Nuvra backend proxy, never direct:
// the Gateway host started answering direct browser calls
// with a Cloudflare 403 (2026-12-29), and the Gateway API
// key must stay server side in any case. The backend base
// follows the same override as the account API.

import { DEFAULT_API_URL } from './vault2.js'
import { storage } from './vault.js'

async function backendBase() {
  const override = await storage.get('nuvra:apiUrl')
  return override || DEFAULT_API_URL
}

async function bridgeRead(path) {
  const base = await backendBase()
  let res
  try {
    res = await fetch(`${base}${path}`)
  } catch {
    throw new Error('The bridge could not be reached. Check your connection and try again.')
  }
  const body = await res.json().catch(() => null)
  if (!res.ok) {
    throw new Error(body?.error?.message || `Bridge unavailable right now (${res.status}). Try again in a moment.`)
  }
  return body
}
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

import TOKEN_REGISTRY from './tokenRegistry.json' with { type: 'json' }

export const CHAIN_LABELS = {
  bitcoin: 'Bitcoin', ethereum: 'Ethereum', base: 'Base', arbitrum: 'Arbitrum',
  polygon: 'Polygon', bsc: 'BNB Chain', avalanche: 'Avalanche', unichain: 'Unichain',
  robinhood: 'Robinhood Chain', tron: 'Tron', solana: 'Solana', hyperevm: 'HyperEVM',
  bob: 'BOB', plasma: 'Plasma',
}

// Every catalogue chain lands in the wallet: Bitcoin, Tron and
// Solana have native derived addresses, and every EVM chain shares
// the one EVM address. No paste-your-address step anywhere.
export function walletAddressForChain(chain, addresses) {
  if (!addresses) return null
  if (chain === 'bitcoin') return addresses.bitcoin ?? null
  if (chain === 'tron') return addresses.tron ?? null
  if (chain === 'solana') return addresses.solana ?? null
  return addresses.bob ?? null
}

const LOCAL_ICONS = {
  BTC: '/home/token_btc.png', WBTC: '/home/token_btc.png', cbBTC: '/home/token_btc.png',
  USDC: '/home/token_usdc.png', USDT: '/home/token_usdt.png', ETH: '/home/token_eth.png',
}

function resolveSide(chain, token) {
  if (chain === 'bitcoin') {
    return { symbol: 'BTC', chain, chainLabel: 'Bitcoin', token: BTC_TOKEN, decimals: 8, img: LOCAL_ICONS.BTC }
  }
  const meta = TOKEN_REGISTRY[chain]?.[String(token).toLowerCase()]
  if (!meta) return null
  return {
    symbol: meta.symbol, name: meta.name, chain,
    chainLabel: CHAIN_LABELS[chain] || chain,
    token, decimals: meta.decimals,
    img: LOCAL_ICONS[meta.symbol] || meta.logo || null,
  }
}

// Full live catalogue: every route whose both tokens resolve against
// the verified registry. Unresolvable routes never show. Pure.
export function cataloguePairs(routes) {
  if (!Array.isArray(routes)) return []
  const seen = new Set()
  const pairs = []
  for (const r of routes) {
    const from = resolveSide(r.srcChain, r.srcToken)
    const to = resolveSide(r.dstChain, r.dstToken)
    if (!from || !to) continue
    const id = `${r.srcChain}:${r.srcToken.toLowerCase()}->${r.dstChain}:${r.dstToken.toLowerCase()}`
    if (seen.has(id)) continue
    seen.add(id)
    pairs.push({ id, from, to })
  }
  const POPULAR = ['USDC', 'USDT', 'WBTC', 'cbBTC', 'ETH', 'USD1', 'EURC', 'XAUt', 'PAXG', 'tBTC', 'LBTC']
  const rank = (p) => (p.from.chain === 'bitcoin' ? 0 : 100) + (POPULAR.indexOf(p.to.symbol) === -1 ? 50 : POPULAR.indexOf(p.to.symbol))
  return pairs.sort((a, b) => rank(a) - rank(b) || a.to.chainLabel.localeCompare(b.to.chainLabel) || a.to.symbol.localeCompare(b.to.symbol))
}

export async function fetchRoutes() {
  const routes = await bridgeRead('/api/v1/bridge/routes')
  if (!Array.isArray(routes)) throw new Error('Bridge unavailable right now. Try again in a moment.')
  return routes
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
  return normaliseQuote(await bridgeRead(`/api/v1/bridge/quote?${params}`), pair)
}
