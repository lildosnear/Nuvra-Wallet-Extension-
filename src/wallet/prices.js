// ═══════════════════════════════════════════════════════════════════
//   NUVRA WALLET — TOKEN PRICE HISTORY (read-only)
//
//   Live price and chart candles for the home tokens, from
//   Coinbase Exchange's public market data (free, no key, verified
//   live 2026-12-20). Binance was rejected: it geo-blocks. WBTC
//   charts on the BTC pair because its own pair is illiquid and
//   stale; wrapped BTC tracks BTC. USDC is pegged, BOB and ARCH
//   have no public pair yet: those return null and the screen
//   shows an honest no-chart state instead of invented data.
// ═══════════════════════════════════════════════════════════════════

const BASE = 'https://api.exchange.coinbase.com'

export const PRICE_PAIRS = {
  BTC: 'BTC-USD',
  WBTC: 'BTC-USD',
  ETH: 'ETH-USD',
}

// Range → candle granularity (seconds) and window (seconds).
// Coinbase caps a response at 300 candles.
export const RANGES = {
  '1H': { granularity: 60, window: 3600 },
  '1D': { granularity: 900, window: 86400 },
  '1W': { granularity: 3600, window: 7 * 86400 },
  '1M': { granularity: 21600, window: 30 * 86400 },
  '1Y': { granularity: 86400, window: 300 * 86400 },
}

export function hasPriceFeed(symbol) {
  return Boolean(PRICE_PAIRS[symbol])
}

// Coinbase candles arrive newest first as
// [time, low, high, open, close, volume]. Normalise to oldest
// first objects. Pure, tested.
export function normaliseCandles(rows) {
  if (!Array.isArray(rows)) return []
  return rows
    .filter((r) => Array.isArray(r) && r.length >= 5)
    .map(([t, low, high, open, close]) => ({ t: t * 1000, o: open, h: high, l: low, c: close }))
    .sort((a, b) => a.t - b.t)
}

// Change across the visible window, percent. Pure, tested.
export function windowChangePct(candles) {
  if (!candles || candles.length < 2) return null
  const first = candles[0].o
  const last = candles[candles.length - 1].c
  if (!first) return null
  return ((last - first) / first) * 100
}

export async function fetchTokenCandles(symbol, range = '1D') {
  const pair = PRICE_PAIRS[symbol]
  if (!pair) return null
  const { granularity, window } = RANGES[range] || RANGES['1D']
  const end = new Date()
  const start = new Date(end.getTime() - window * 1000)
  const url = `${BASE}/products/${pair}/candles?granularity=${granularity}` +
    `&start=${start.toISOString()}&end=${end.toISOString()}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`price read failed (${res.status})`)
  return normaliseCandles(await res.json())
}
