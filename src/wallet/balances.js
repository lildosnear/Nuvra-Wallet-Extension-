// ═══════════════════════════════════════════════════════════════════
//   NUVRA WALLET — LIVE BALANCE READS (step 2: read-only)
//
//   Every read here is a public, read-only lookup of an address the
//   vault derived. No keys are involved and nothing is signed.
//
//   Sources (all verified live on 2026-11-19):
//   - Bitcoin mainnet and testnet4: mempool.space address API
//     (balance = funded − spent across chain + mempool stats)
//   - BOB mainnet (60808) and BOB Sepolia (808813): the chains' own
//     public RPCs from the chain registry (eth_getBalance, and
//     eth_call balanceOf for ERC-20s)
//   - BOB token on BOB mainnet: 0xB0BD…60808 — the contract itself
//     answers symbol() "BOB" and decimals() 18 on the mainnet RPC.
//     Verified and kept ready; NOT read in the testnet phase.
//
//   A failed read returns null (never a made-up number); the UI
//   keeps its previous value for that row when a read fails.
// ═══════════════════════════════════════════════════════════════════

import { getChain } from '../chains/registry.js'
import { base58 } from '@scure/base'
import { fetchTronBalances, fetchSolanaBalances } from './tronSolana.js'

const MEMPOOL_MAINNET = 'https://mempool.space/api'
const MEMPOOL_TESTNET = 'https://mempool.space/testnet4/api'
const TIMEOUT_MS = 10000

export const BOB_TOKEN_MAINNET = {
  address: '0xB0BD54846a92b214C04A63B26AD7Dc5e19A60808',
  decimals: 18,
  symbol: 'BOB',
}

async function fetchWithTimeout(url, options = {}) {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(url, { ...options, signal: ctrl.signal })
    if (!res.ok) return null
    return res
  } catch {
    return null
  } finally {
    clearTimeout(t)
  }
}

// ── Bitcoin (mempool.space) ──────────────────────────────────────
export async function fetchBtcBalance(address, { testnet = false } = {}) {
  if (!address) return null
  const base = testnet ? MEMPOOL_TESTNET : MEMPOOL_MAINNET
  const res = await fetchWithTimeout(`${base}/address/${address}`)
  if (!res) return null
  try {
    const data = await res.json()
    const sats = (s) => (s.funded_txo_sum || 0) - (s.spent_txo_sum || 0)
    const total = sats(data.chain_stats || {}) + sats(data.mempool_stats || {})
    return total / 1e8
  } catch {
    return null
  }
}

// ── EVM (JSON-RPC) ───────────────────────────────────────────────
async function rpcCall(rpcUrl, method, params) {
  const res = await fetchWithTimeout(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  if (!res) return null
  try {
    const data = await res.json()
    return data?.result ?? null
  } catch {
    return null
  }
}

export async function fetchEvmNativeBalance(rpcUrl, address) {
  if (!rpcUrl || !address) return null
  const hex = await rpcCall(rpcUrl, 'eth_getBalance', [address, 'latest'])
  if (hex === null) return null
  return Number(BigInt(hex)) / 1e18
}

export async function fetchErc20Balance(rpcUrl, tokenAddress, address, decimals = 18) {
  if (!rpcUrl || !tokenAddress || !address) return null
  const data = '0x70a08231' + address.replace(/^0x/, '').toLowerCase().padStart(64, '0')
  const hex = await rpcCall(rpcUrl, 'eth_call', [{ to: tokenAddress, data }, 'latest'])
  if (hex === null) return null
  return Number(BigInt(hex)) / 10 ** decimals
}

// ── Arch testnet (Arch JSON-RPC, read_account_info) ─────────────
// An Arch account is a secp256k1 x-only pubkey, base58-encoded for
// display; the RPC takes the raw 32 bytes as a JSON array and
// answers with lamports (1 ARCH = 1e9 lamports, Arch's Solana-style
// unit). A wallet that has never created its on-chain account gets
// a definite 404 "account is not in database" — that is a true
// zero, not a failed read. Creating the account needs a signed
// transaction, which belongs to the signing step.
export const ARCH_LAMPORTS_PER_ARCH = 1e9
export async function fetchArchBalance(addressBase58) {
  try {
    const pubkey = base58.decode(addressBase58)
    if (pubkey.length !== 32) return null
    const res = await fetchWithTimeout(getChain('arch-testnet')?.rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 'curlycurl', method: 'read_account_info', params: [...pubkey] }),
    })
    if (!res) return null
    const j = await res.json().catch(() => null)
    if (j === null) return null
    if (j.error) {
      const msg = String(j.error.message || '')
      if (j.error.code === 404 || msg.includes('account is not in database')) return 0
      return null
    }
    const lamports = j.result?.lamports
    if (typeof lamports !== 'number') return null
    return lamports / ARCH_LAMPORTS_PER_ARCH
  } catch {
    return null
  }
}

// ── Whole-wallet read ────────────────────────────────────────────
// TESTNET ONLY for funds this phase (Desmond, 2026-11-19). The
// wallet reads Bitcoin testnet4, BOB Sepolia and Arch testnet.
// Tron and Solana balances are MAINNET public reads, the same
// class Desmond opened for Arch Prime prices and Gateway quotes:
// bridged Tron/Solana funds land on mainnet, so that is where the
// balance must be read from. Reads only; sending stays testnet.
// Returns plain numbers in whole units; null means that read
// failed, never a guess.
export async function loadWalletBalances(addresses) {
  const sepolia = getChain('bob-sepolia')
  const evm = addresses?.bob
  const [btcTestnet, ethSepolia, arch, tron, solana] = await Promise.all([
    fetchBtcBalance(addresses?.btcTestnet, { testnet: true }),
    fetchEvmNativeBalance(sepolia?.rpcUrl, evm),
    fetchArchBalance(addresses?.['arch-testnet']),
    fetchTronBalances(addresses?.tron, 'mainnet'),
    fetchSolanaBalances(addresses?.solana, 'mainnet'),
  ])
  return {
    // Dashboard-facing keys: testnet figures this phase.
    btc: btcTestnet,
    eth: ethSepolia,
    arch,
    btcTestnet,
    ethBobSepolia: ethSepolia,
    // Mainnet public reads (see above): { trx, usdt } and
    // { sol, usdc, usdt }, each number or null.
    tron,
    solana,
  }
}
