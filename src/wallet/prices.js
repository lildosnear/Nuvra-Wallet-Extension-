// ═══════════════════════════════════════════════════════════════════
//   NUVRA WALLET — TOKEN PRICE HISTORY (read-only)
//
//   Live price and chart candles for the home tokens, from public
//   market data (free, no key, verified live 2026-12-20). Primary
//   is Coinbase Exchange; Kraken is the fallback because Coinbase
//   appears geo-blocked from Nigeria (Desmond's PC, 2026-12-20),
//   then CoinGecko, then Arch Prime's own index candles as the
//   final fallback: that host already loaded on Desmond's PC for
//   the perps markets the same day, and its history runs past a
//   year. Binance was rejected: it geo-blocks too. WBTC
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

const KRAKEN_PAIRS = { BTC: 'XBTUSD', WBTC: 'XBTUSD', ETH: 'ETHUSD' }
const KRAKEN_INTERVALS = { '1H': 1, '1D': 15, '1W': 60, '1M': 240, '1Y': 1440 }

// Kraken rows: [time, open, high, low, close, vwap, volume, count],
// prices as strings, oldest first. Pure, tested.
export function normaliseKrakenCandles(body) {
  const series = body?.result && Object.values(body.result).find(Array.isArray)
  if (!series) return []
  return series.map(([t, o, h, l, c]) => ({
    t: t * 1000, o: parseFloat(o), h: parseFloat(h), l: parseFloat(l), c: parseFloat(c),
  }))
}

async function fetchCoinbase(symbol, range) {
  const pair = PRICE_PAIRS[symbol]
  const { granularity, window } = RANGES[range] || RANGES['1D']
  const end = new Date()
  const start = new Date(end.getTime() - window * 1000)
  const url = `${BASE}/products/${pair}/candles?granularity=${granularity}` +
    `&start=${start.toISOString()}&end=${end.toISOString()}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`price read failed (${res.status})`)
  const candles = normaliseCandles(await res.json())
  if (!candles.length) throw new Error('price read empty')
  return candles
}

async function fetchKraken(symbol, range) {
  const pair = KRAKEN_PAIRS[symbol]
  const interval = KRAKEN_INTERVALS[range] || 15
  const res = await fetch(`https://api.kraken.com/0/public/OHLC?pair=${pair}&interval=${interval}`)
  if (!res.ok) throw new Error(`kraken read failed (${res.status})`)
  const body = await res.json()
  if (body.error?.length) throw new Error(`kraken read failed (${body.error[0]})`)
  const { window } = RANGES[range] || RANGES['1D']
  const cutoff = Date.now() - window * 1000
  const candles = normaliseKrakenCandles(body).filter((c) => c.t >= cutoff)
  if (!candles.length) throw new Error('kraken read empty')
  return candles
}

const COINGECKO_IDS = { BTC: 'bitcoin', WBTC: 'bitcoin', ETH: 'ethereum' }
const COINGECKO_DAYS = { '1H': 1, '1D': 1, '1W': 7, '1M': 30, '1Y': 365 }

// CoinGecko OHLC rows: [timeMs, open, high, low, close], oldest
// first. Pure, tested.
export function normaliseCoinGeckoCandles(rows) {
  if (!Array.isArray(rows)) return []
  return rows
    .filter((r) => Array.isArray(r) && r.length >= 5)
    .map(([t, o, h, l, c]) => ({ t, o, h, l, c }))
}

async function fetchCoinGecko(symbol, range) {
  const id = COINGECKO_IDS[symbol]
  const days = COINGECKO_DAYS[range] || 1
  const res = await fetch(`https://api.coingecko.com/api/v3/coins/${id}/ohlc?vs_currency=usd&days=${days}`)
  if (!res.ok) throw new Error(`coingecko read failed (${res.status})`)
  const { window } = RANGES[range] || RANGES['1D']
  const cutoff = Date.now() - window * 1000
  const candles = normaliseCoinGeckoCandles(await res.json()).filter((c) => c.t >= cutoff)
  if (!candles.length) throw new Error('coingecko read empty')
  return candles
}

const ARCH_PERP_SYMBOLS = { BTC: 'BTC-PERP', WBTC: 'BTC-PERP', ETH: 'ETH-PERP' }
const ARCH_INTERVALS = {
  '1H': { interval: '1m', limit: 60 },
  '1D': { interval: '15m', limit: 96 },
  '1W': { interval: '1h', limit: 168 },
  '1M': { interval: '4h', limit: 180 },
  '1Y': { interval: '1d', limit: 365 },
}

// Arch Prime index candles: { t (ms), o, h, l, c } in collateral
// atoms per lot; dollars per unit = atoms * lots_per_unit / 1e6
// (6-decimal collateral, same conversion as wallet/perps.js).
// Pure, tested.
export function normaliseArchCandles(rows, lotsPerUnit) {
  if (!Array.isArray(rows) || !lotsPerUnit) return []
  const usd = (atoms) => (atoms * lotsPerUnit) / 1e6
  return rows
    .filter((r) => r && r.t != null && r.o != null)
    .map((r) => ({ t: r.t, o: usd(r.o), h: usd(r.h), l: usd(r.l), c: usd(r.c) }))
    .sort((a, b) => a.t - b.t)
}

async function fetchArchPerps(symbol, range) {
  const perpSymbol = ARCH_PERP_SYMBOLS[symbol]
  const { interval, limit } = ARCH_INTERVALS[range] || ARCH_INTERVALS['1D']
  const marketsRes = await fetch('https://perps.arch.network/v2/markets')
  if (!marketsRes.ok) throw new Error(`arch read failed (${marketsRes.status})`)
  const markets = await marketsRes.json()
  const market = Array.isArray(markets) && markets.find((m) => m.symbol === perpSymbol)
  if (!market) throw new Error('arch read empty')
  const res = await fetch(
    `https://perps.arch.network/v2/candles?market=${market.market}&interval=${interval}&limit=${limit}`,
  )
  if (!res.ok) throw new Error(`arch read failed (${res.status})`)
  const { window } = RANGES[range] || RANGES['1D']
  const cutoff = Date.now() - window * 1000
  const candles = normaliseArchCandles(await res.json(), market.lots_per_unit)
    .filter((c) => c.t >= cutoff)
  if (!candles.length) throw new Error('arch read empty')
  return candles
}

export async function fetchTokenCandles(symbol, range = '1D') {
  if (!PRICE_PAIRS[symbol]) return null
  const errors = []
  for (const source of [fetchCoinbase, fetchKraken, fetchCoinGecko, fetchArchPerps]) {
    try {
      return await source(symbol, range)
    } catch (e) {
      errors.push(e.message)
    }
  }
  throw new Error(errors.join('; '))
}
