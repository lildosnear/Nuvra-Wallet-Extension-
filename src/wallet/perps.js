// ═══════════════════════════════════════════════════════════════════
//   NUVRA WALLET — ARCH PRIME PERPS (read-only slice)
//
//   Native perps inside Nuvra on Arch Prime's published Perps API,
//   the same API their own trade page runs on. This slice only
//   reads: markets, prices, and the user's own account (balance,
//   positions, resting orders). Nothing is signed and no order can
//   be placed from here yet.
//
//   Markets read from mainnet (Desmond's call, 2026-12-20: public
//   prices only, no funds move) because their documented testnet
//   exchange answers 404 on every route. The account read stays on
//   testnet with the rest of the wallet; mainnet account and orders
//   wait for the mainnet phase.
//
//   Shapes per the official docs (arch.network/docs/perps-api,
//   read 2026-12-20): prices are collateral atoms per lot, sizes
//   are lots, collateral has 6 decimals. An account is the owner's
//   Arch key as 64 hex characters; account reads are public and
//   need no signature. An account the exchange does not hold
//   answers 422 unknown_account.
// ═══════════════════════════════════════════════════════════════════

import { base58, hex } from '@scure/base'

export const PERPS_BASE = 'https://perps.arch.network/testnet'
export const PERPS_MARKETS_BASE = 'https://perps.arch.network'
export const COLLATERAL_DECIMALS = 6

// The perps account key for a Nuvra wallet: its Arch address is a
// base58 x-only pubkey; the API names the same key in hex.
export function archAccountHex(addressBase58) {
  try {
    const pubkey = base58.decode(addressBase58)
    if (pubkey.length !== 32) return null
    return hex.encode(pubkey)
  } catch {
    return null
  }
}

// ── Unit conversions (pure, tested) ──────────────────────────────────

// Atoms per lot → dollars per unit of the underlying.
export function priceUsd(atomsPerLot, lotsPerUnit) {
  if (atomsPerLot == null || !lotsPerUnit) return null
  return (atomsPerLot * lotsPerUnit) / 10 ** COLLATERAL_DECIMALS
}

// Collateral atoms → dollars.
export function atomsUsd(atoms) {
  if (atoms == null) return null
  return atoms / 10 ** COLLATERAL_DECIMALS
}

// Lots → units of the underlying (sign kept: negative is short).
export function sizeUnits(lots, lotsPerUnit) {
  if (lots == null || !lotsPerUnit) return null
  return lots / lotsPerUnit
}

// 24h change in percent from the index open; null while the
// exchange holds less than a day of candles.
export function change24hPct(market) {
  if (!market || market.open_24h == null || market.index_price == null || market.open_24h === 0) return null
  return ((market.index_price - market.open_24h) / market.open_24h) * 100
}

// Largest leverage a market allows, from its initial margin rate.
export function maxLeverage(market) {
  if (!market?.initial_margin_ppm) return null
  return Math.round(1_000_000 / market.initial_margin_ppm)
}

// ── Reads ────────────────────────────────────────────────────────────

async function getJson(path, base = PERPS_BASE) {
  const res = await fetch(`${base}${path}`)
  const body = await res.json().catch(() => null)
  return { status: res.status, body }
}

export async function fetchMarkets() {
  const { status, body } = await getJson('/v2/markets', PERPS_MARKETS_BASE)
  if (status !== 200 || !Array.isArray(body)) {
    throw new Error(`markets read failed (${status})`)
  }
  return body
}

// Returns { state: 'ok', account } or { state: 'none' } when the
// exchange does not hold this account yet. Throws on other failures
// so the screen can show an honest error instead of a guess.
export async function fetchAccount(accountHex) {
  const { status, body } = await getJson(`/v2/account?account=${accountHex}`)
  if (status === 422 && body?.error === 'unknown_account') return { state: 'none' }
  if (status !== 200 || !body) throw new Error(`account read failed (${status})`)
  return { state: 'ok', account: body }
}

// Index price candles for one market, oldest first. Prices are
// atoms per lot, converted by the caller with the market's
// lots_per_unit. Mainnet read, same as markets.
export async function fetchCandles(marketId, interval = '1h', limit = 72) {
  const { status, body } = await getJson(
    `/v2/candles?market=${marketId}&interval=${interval}&limit=${limit}`,
    PERPS_MARKETS_BASE,
  )
  if (status !== 200 || !Array.isArray(body)) {
    throw new Error(`candles read failed (${status})`)
  }
  return body
}
