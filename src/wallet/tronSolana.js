// ═══════════════════════════════════════════════════════════════════
//   NUVRA WALLET — TRON + SOLANA BALANCES AND SENDING
//
//   Balances are MAINNET public reads (TronGrid / Solana RPC): the
//   same class of read Desmond already opened for Arch Prime prices
//   and BOB Gateway quotes. No keys involved, nothing signed.
//
//   Sending is TESTNET ONLY this phase (standing rule): Tron sends
//   broadcast on the Nile testnet, Solana sends on devnet. Mainnet
//   broadcast is gated in code below (MAINNET_SENDS_ENABLED) and
//   opens only in the mainnet phase, exactly like bridge execution.
//   Keys are derived in memory from the unlocked session seed and
//   never leave the device; only signed transactions are broadcast.
//   A failed balance read returns null, never a guessed number.
// ═══════════════════════════════════════════════════════════════════

import { base58, hex } from '@scure/base'
import { secp256k1 } from '@noble/curves/secp256k1.js'
import { ed25519 } from '@noble/curves/ed25519.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { getSession, deriveTronPrivateKey, deriveSolanaSecretKey } from './vault.js'

export const MAINNET_SENDS_ENABLED = false

export const TRON_NETWORKS = {
  mainnet: {
    api: 'https://api.trongrid.io',
    label: 'Tron',
    usdt: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
    explorerTx: (id) => `https://tronscan.org/#/transaction/${id}`,
  },
  testnet: {
    api: 'https://nile.trongrid.io',
    label: 'Tron Nile Testnet',
    // Nile USDT: the contract the official Nile faucet pays out
    // (nileex.io/join/getJoinPage names it on the USDT form).
    // TXLAQ63Xg1NAzckPwKHvzw7CSEmLMEqcdj is a different Nile token
    // also named USDT; faucet funds would never show against it.
    usdt: 'TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf',
    explorerTx: (id) => `https://nile.tronscan.org/#/transaction/${id}`,
  },
}

export const SOLANA_NETWORKS = {
  mainnet: {
    rpc: 'https://api.mainnet-beta.solana.com',
    label: 'Solana',
    usdc: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    usdt: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
    explorerTx: (id) => `https://explorer.solana.com/tx/${id}`,
  },
  devnet: {
    rpc: 'https://api.devnet.solana.com',
    label: 'Solana Devnet',
    // Circle's devnet USDC. There is no canonical devnet USDT mint,
    // so the mainnet mint is named here and a devnet USDT send fails
    // honestly at estimate time (mint not found on devnet) instead
    // of pretending. The SPL code path is identical for both.
    usdc: '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU',
    usdt: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
    explorerTx: (id) => `https://explorer.solana.com/tx/${id}?cluster=devnet`,
  },
}

const TIMEOUT_MS = 15000

async function fetchJson(url, options = {}) {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(url, { ...options, signal: ctrl.signal })
    if (!res.ok) return null
    return await res.json().catch(() => null)
  } catch {
    return null
  } finally {
    clearTimeout(t)
  }
}

// Tron nodes return error messages hex-encoded.
function hexMessage(m) {
  try { return new TextDecoder().decode(hex.decode(m)) } catch { return '' }
}

const postJson = (url, body) => fetchJson(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

// ── Address validation ───────────────────────────────────────────
// Tron: base58check, 25 bytes, 0x41 prefix, double-sha256 checksum.
export function tronAddressToBytes(address) {
  try {
    const raw = base58.decode(String(address || '').trim())
    if (raw.length !== 25 || raw[0] !== 0x41) return null
    const payload = raw.slice(0, 21)
    const checksum = sha256(sha256(payload)).slice(0, 4)
    for (let i = 0; i < 4; i++) if (raw[21 + i] !== checksum[i]) return null
    return payload
  } catch {
    return null
  }
}
export const isValidTronAddress = (a) => tronAddressToBytes(a) !== null

// Solana: base58 of exactly 32 bytes.
export function solanaAddressToBytes(address) {
  try {
    const raw = base58.decode(String(address || '').trim())
    return raw.length === 32 ? raw : null
  } catch {
    return null
  }
}
export const isValidSolanaAddress = (a) => solanaAddressToBytes(a) !== null

// ── Tron balances ────────────────────────────────────────────────
// GET /v1/accounts/{address}: data[0].balance is sun (1 TRX = 1e6
// sun). An account that does not exist yet returns empty data,
// which is a true zero, not a failed read.
export function parseTronAccountBalance(json) {
  if (!json || !Array.isArray(json.data)) return null
  if (json.data.length === 0) return 0
  const sun = json.data[0]?.balance
  return typeof sun === 'number' ? sun / 1e6 : 0
}

// triggerconstantcontract balanceOf(address): constant_result[0]
// is the uint256 return as hex. USDT has 6 decimals.
export function parseTrc20Balance(json, decimals = 6) {
  const raw = json?.constant_result?.[0]
  if (typeof raw !== 'string' || !/^[0-9a-fA-F]+$/.test(raw)) return null
  return Number(BigInt('0x' + raw)) / 10 ** decimals
}

function abiAddressParam(tronAddress) {
  const payload = tronAddressToBytes(tronAddress)
  if (!payload) return null
  return hex.encode(payload.slice(1)).padStart(64, '0')
}

export async function fetchTronBalances(address, network = 'mainnet') {
  const net = TRON_NETWORKS[network]
  if (!net || !isValidTronAddress(address)) return { trx: null, usdt: null }
  const [account, usdtCall] = await Promise.all([
    fetchJson(`${net.api}/v1/accounts/${address}`),
    postJson(`${net.api}/wallet/triggerconstantcontract`, {
      owner_address: address,
      contract_address: net.usdt,
      function_selector: 'balanceOf(address)',
      parameter: abiAddressParam(address),
      visible: true,
    }),
  ])
  return {
    trx: parseTronAccountBalance(account),
    usdt: parseTrc20Balance(usdtCall),
  }
}

// ── Solana balances ──────────────────────────────────────────────
async function solanaRpc(network, method, params) {
  const net = SOLANA_NETWORKS[network]
  const json = await postJson(net.rpc, { jsonrpc: '2.0', id: 1, method, params })
  if (!json || json.error) return null
  return json.result ?? null
}

export function parseSolanaTokenAccounts(result, decimals = 6) {
  if (!result || !Array.isArray(result.value)) return null
  let total = 0n
  for (const entry of result.value) {
    const amount = entry?.account?.data?.parsed?.info?.tokenAmount?.amount
    if (typeof amount !== 'string' || !/^\d+$/.test(amount)) return null
    total += BigInt(amount)
  }
  return Number(total) / 10 ** decimals
}

export async function fetchSolanaBalances(address, network = 'mainnet') {
  if (!SOLANA_NETWORKS[network] || !isValidSolanaAddress(address)) {
    return { sol: null, usdc: null, usdt: null }
  }
  const net = SOLANA_NETWORKS[network]
  const tokenAccounts = (mint) => solanaRpc(network, 'getTokenAccountsByOwner', [
    address, { mint }, { encoding: 'jsonParsed' },
  ])
  const [lamports, usdc, usdt] = await Promise.all([
    solanaRpc(network, 'getBalance', [address]),
    tokenAccounts(net.usdc),
    tokenAccounts(net.usdt),
  ])
  return {
    sol: typeof lamports?.value === 'number' ? lamports.value / 1e9 : null,
    usdc: parseSolanaTokenAccounts(usdc),
    usdt: parseSolanaTokenAccounts(usdt),
  }
}

// ── Gating ───────────────────────────────────────────────────────
// The one place mainnet broadcast is decided. Testnet/devnet is
// always allowed; mainnet throws until the mainnet phase opens.
export function assertSendNetworkAllowed(network) {
  if ((network === 'mainnet') && !MAINNET_SENDS_ENABLED) {
    throw new Error('Mainnet sending opens in the mainnet phase. This build sends on testnet only.')
  }
}

function sessionSeed() {
  const s = getSession()
  if (!s?.seedBytes) throw new Error('The wallet is locked. Unlock it before sending.')
  return s.seedBytes
}

// ── Tron sending ─────────────────────────────────────────────────
// The node builds the unsigned transaction (createtransaction /
// triggersmartcontract), Nuvra signs raw_data_hex locally with the
// derived secp256k1 key (sha256 digest, recoverable signature
// r+s+v with v 0/1, the Tron format), then broadcasts the signed
// transaction. The private key never leaves the device.
export function signTronTransaction(tx, privateKey) {
  const rawHex = tx?.raw_data_hex
  if (typeof rawHex !== 'string' || !/^[0-9a-fA-F]+$/.test(rawHex)) {
    throw new Error('The Tron node returned a transaction Nuvra cannot sign.')
  }
  const digest = sha256(hex.decode(rawHex))
  const recovered = secp256k1.sign(digest, privateKey, { prehash: false, format: 'recovered' })
  // noble puts the recovery byte first; Tron wants it last, as
  // recovery + 27 (verified byte-identical to TronWeb's signer).
  const signature = new Uint8Array(65)
  signature.set(recovered.slice(1), 0)
  signature[64] = recovered[0] + 27
  return { ...tx, signature: [hex.encode(signature)] }
}

function tronTransferParameter(toAddress, amountUnits) {
  const param = abiAddressParam(toAddress)
  if (!param) throw new Error('Enter a valid Tron address.')
  return param + amountUnits.toString(16).padStart(64, '0')
}

async function buildTronTx({ network, symbol, from, to, amountUnits }) {
  const net = TRON_NETWORKS[network]
  if (symbol === 'TRX') {
    const tx = await postJson(`${net.api}/wallet/createtransaction`, {
      owner_address: from, to_address: to, amount: Number(amountUnits), visible: true,
    })
    if (!tx?.raw_data_hex) throw new Error(tx?.Error || `Could not build this Tron transaction on ${net.label}.`)
    return tx
  }
  // USDT (TRC-20). fee_limit caps the TRX that can burn for energy
  // if the wallet has no staked energy: 100 TRX in sun.
  const res = await postJson(`${net.api}/wallet/triggersmartcontract`, {
    owner_address: from,
    contract_address: net.usdt,
    function_selector: 'transfer(address,uint256)',
    parameter: tronTransferParameter(to, amountUnits),
    fee_limit: 100_000_000,
    call_value: 0,
    visible: true,
  })
  if (!res?.transaction?.raw_data_hex) {
    throw new Error(res?.result?.message
      ? hexMessage(res.result.message)
      : `Could not build this USDT transaction on ${net.label}.`)
  }
  return res.transaction
}

// Fee reality, in plain words: a TRX transfer spends bandwidth
// (a free daily allowance, then TRX burns per byte). A USDT
// transfer spends energy; with no staked energy the wallet burns
// TRX, roughly 13-30 TRX depending on whether the recipient
// already holds USDT. estimateenergy gives the live figure.
async function estimateTronFee({ network, symbol, from, to, amountUnits }) {
  const net = TRON_NETWORKS[network]
  if (symbol === 'TRX') {
    return { feeUnits: 0n, feeText: 'Bandwidth (free daily allowance, then TRX burns)' }
  }
  const est = await postJson(`${net.api}/wallet/estimateenergy`, {
    owner_address: from,
    contract_address: net.usdt,
    function_selector: 'transfer(address,uint256)',
    parameter: tronTransferParameter(to, amountUnits),
    visible: true,
  })
  const energy = est?.energy_required
  if (typeof energy === 'number' && energy > 0) {
    // Energy burn price is a chain parameter (420 sun per energy
    // at the time of writing); read it live, fall back to 420.
    const params = await fetchJson(`${net.api}/wallet/getchainparameters`)
    const price = params?.chainParameter?.find((p) => p.key === 'getEnergyFee')?.value || 420
    const burnTrx = (energy * price) / 1e6
    return {
      feeUnits: BigInt(Math.round(burnTrx * 1e6)),
      feeText: `≈${burnTrx.toFixed(2)} TRX of energy if none is staked`,
    }
  }
  return { feeUnits: 0n, feeText: 'Energy: TRX burns if none is staked (roughly 13-30 TRX)' }
}

export async function estimateTronSend({ symbol, to, amountUnits, network = 'testnet' }) {
  assertSendNetworkAllowed(network)
  const net = TRON_NETWORKS[network]
  const from = getSession()?.addresses?.tron
  if (!from) throw new Error('The wallet is locked. Unlock it before sending.')
  const balances = await fetchTronBalances(from, network)
  const held = symbol === 'TRX' ? balances.trx : balances.usdt
  if (held === null) throw new Error(`Could not load this wallet’s ${net.label} balance. Check your connection and try again.`)
  const amount = Number(amountUnits) / 1e6
  if (held < amount) {
    throw new Error(`Not enough ${symbol} on ${net.label}. This send needs ${amount} ${symbol}, and the wallet holds ${held} ${symbol} there. Mainnet sending opens in the mainnet phase.`)
  }
  if (symbol === 'USDT' && balances.trx !== null && balances.trx <= 0) {
    throw new Error(`Sending USDT on Tron needs TRX for energy, and this wallet holds 0 TRX on ${net.label}. Top up TRX first.`)
  }
  // Building the transaction at estimate time proves the node
  // accepts the shape before the user slides to send.
  await buildTronTx({ network, symbol, from, to, amountUnits })
  return estimateTronFee({ network, symbol, from, to, amountUnits })
}

export async function sendTron({ symbol, to, amountUnits, network = 'testnet' }) {
  assertSendNetworkAllowed(network)
  const net = TRON_NETWORKS[network]
  const seedBytes = sessionSeed()
  const from = getSession().addresses.tron
  const tx = await buildTronTx({ network, symbol, from, to, amountUnits })
  const signed = signTronTransaction(tx, deriveTronPrivateKey(seedBytes))
  const res = await postJson(`${net.api}/wallet/broadcasttransaction`, signed)
  if (!res?.result) {
    const msg = res?.message ? hexMessage(res.message) : ''
    throw new Error(`${net.label} rejected this transaction. ${msg}`.trim())
  }
  const fee = await estimateTronFee({ network, symbol, from, to, amountUnits }).catch(() => null)
  return {
    txid: res.txid || tx.txID,
    explorerUrl: net.explorerTx(res.txid || tx.txID),
    networkLabel: net.label,
    feeText: fee?.feeText || '—',
  }
}

// ── Solana sending ───────────────────────────────────────────────
// Legacy transactions built and signed locally: System transfer
// for SOL, SPL transferChecked for USDC/USDT, with an idempotent
// create-associated-token-account instruction when the recipient
// has no token account yet (the sender pays the rent, ~0.002 SOL,
// and the confirm screen says so).
export const SOLANA_PROGRAMS = {
  system: '11111111111111111111111111111111',
  token: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
  ata: 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL',
}
export const SOLANA_FEE_LAMPORTS = 5000n
export const ATA_RENT_LAMPORTS = 2039280n

function isOnCurve(bytes) {
  try {
    ed25519.Point.fromHex(hex.encode(bytes))
    return true
  } catch {
    return false
  }
}

// Program-derived address: sha256(seeds || bump || programId ||
// "ProgramDerivedAddress"), first bump whose hash is off-curve.
export function findProgramAddress(seeds, programIdBase58) {
  const programId = solanaAddressToBytes(programIdBase58)
  const marker = new TextEncoder().encode('ProgramDerivedAddress')
  for (let bump = 255; bump >= 0; bump--) {
    const parts = [...seeds, new Uint8Array([bump]), programId, marker]
    const data = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
    let off = 0
    for (const p of parts) { data.set(p, off); off += p.length }
    const hash = sha256(data)
    if (!isOnCurve(hash)) return { address: base58.encode(hash), bump }
  }
  throw new Error('Could not derive a token account address.')
}

export function associatedTokenAddress(owner, mint) {
  return findProgramAddress(
    [solanaAddressToBytes(owner), solanaAddressToBytes(SOLANA_PROGRAMS.token), solanaAddressToBytes(mint)],
    SOLANA_PROGRAMS.ata,
  ).address
}

function compactU16(n) {
  const out = []
  let v = n
  for (;;) {
    const byte = v & 0x7f
    v >>= 7
    if (v === 0) { out.push(byte); break }
    out.push(byte | 0x80)
  }
  return new Uint8Array(out)
}

function u64le(n) {
  const out = new Uint8Array(8)
  let v = BigInt(n)
  for (let i = 0; i < 8; i++) { out[i] = Number(v & 0xffn); v >>= 8n }
  return out
}

function concatBytes(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let off = 0
  for (const p of parts) { out.set(p, off); off += p.length }
  return out
}

// Build a legacy message. instructions: [{ programId, keys:
// [{ pubkey, signer, writable }], data }]. Account ordering
// follows the runtime rules: fee payer first, then writable
// signers, readonly signers, writable non-signers, readonly
// non-signers; privileges merge across instructions.
export function buildSolanaMessage({ feePayer, instructions, recentBlockhash }) {
  const metas = new Map()
  const add = (pubkey, signer, writable) => {
    const cur = metas.get(pubkey) || { pubkey, signer: false, writable: false }
    cur.signer = cur.signer || signer
    cur.writable = cur.writable || writable
    metas.set(pubkey, cur)
  }
  add(feePayer, true, true)
  for (const ix of instructions) {
    add(ix.programId, false, false)
    for (const k of ix.keys) add(k.pubkey, k.signer, k.writable)
  }
  const payer = metas.get(feePayer)
  const rest = [...metas.values()].filter((m) => m.pubkey !== feePayer)
  const ordered = [
    payer,
    ...rest.filter((m) => m.signer && m.writable),
    ...rest.filter((m) => m.signer && !m.writable),
    ...rest.filter((m) => !m.signer && m.writable),
    ...rest.filter((m) => !m.signer && !m.writable),
  ]
  const indexOf = new Map(ordered.map((m, i) => [m.pubkey, i]))
  const header = new Uint8Array([
    ordered.filter((m) => m.signer).length,
    ordered.filter((m) => m.signer && !m.writable).length,
    ordered.filter((m) => !m.signer && !m.writable).length,
  ])
  const parts = [
    header,
    compactU16(ordered.length),
    ...ordered.map((m) => solanaAddressToBytes(m.pubkey)),
    solanaAddressToBytes(recentBlockhash),
    compactU16(instructions.length),
  ]
  for (const ix of instructions) {
    parts.push(new Uint8Array([indexOf.get(ix.programId)]))
    parts.push(compactU16(ix.keys.length))
    parts.push(new Uint8Array(ix.keys.map((k) => indexOf.get(k.pubkey))))
    parts.push(compactU16(ix.data.length))
    parts.push(ix.data)
  }
  return concatBytes(parts)
}

export function signSolanaTransaction(messageBytes, secretKey) {
  const signature = ed25519.sign(messageBytes, secretKey)
  return concatBytes([compactU16(1), signature, messageBytes])
}

function solTransferIx(from, to, lamports) {
  return {
    programId: SOLANA_PROGRAMS.system,
    keys: [
      { pubkey: from, signer: true, writable: true },
      { pubkey: to, signer: false, writable: true },
    ],
    data: concatBytes([new Uint8Array([2, 0, 0, 0]), u64le(lamports)]),
  }
}

function createAtaIdempotentIx(payer, owner, mint) {
  const ata = associatedTokenAddress(owner, mint)
  return {
    programId: SOLANA_PROGRAMS.ata,
    keys: [
      { pubkey: payer, signer: true, writable: true },
      { pubkey: ata, signer: false, writable: true },
      { pubkey: owner, signer: false, writable: false },
      { pubkey: mint, signer: false, writable: false },
      { pubkey: SOLANA_PROGRAMS.system, signer: false, writable: false },
      { pubkey: SOLANA_PROGRAMS.token, signer: false, writable: false },
    ],
    data: new Uint8Array([1]), // CreateIdempotent
  }
}

function splTransferCheckedIx({ from, to, owner, mint, amountUnits, decimals }) {
  return {
    programId: SOLANA_PROGRAMS.token,
    keys: [
      { pubkey: associatedTokenAddress(owner, mint), signer: false, writable: true },
      { pubkey: mint, signer: false, writable: false },
      { pubkey: associatedTokenAddress(to, mint), signer: false, writable: true },
      { pubkey: owner, signer: true, writable: false },
    ],
    // transferChecked = 12, amount u64 LE, decimals u8
    data: concatBytes([new Uint8Array([12]), u64le(amountUnits), new Uint8Array([decimals])]),
  }
}

async function solanaAccountExists(network, address) {
  const result = await solanaRpc(network, 'getAccountInfo', [address, { encoding: 'base64' }])
  if (result === null) return null
  return result.value !== null
}

async function prepareSolanaSend({ symbol, to, amountUnits, network }) {
  const net = SOLANA_NETWORKS[network]
  const from = getSession()?.addresses?.solana
  if (!from) throw new Error('The wallet is locked. Unlock it before sending.')
  const balances = await fetchSolanaBalances(from, network)
  const held = symbol === 'SOL' ? balances.sol : symbol === 'USDC' ? balances.usdc : balances.usdt
  if (held === null || balances.sol === null) {
    throw new Error(`Could not load this wallet’s ${net.label} balance. Check your connection and try again.`)
  }
  const decimals = symbol === 'SOL' ? 9 : 6
  const amount = Number(amountUnits) / 10 ** decimals
  if (held < amount) {
    throw new Error(`Not enough ${symbol} on ${net.label}. This send needs ${amount} ${symbol}, and the wallet holds ${held} ${symbol} there. Mainnet sending opens in the mainnet phase.`)
  }

  let instructions
  let rentLamports = 0n
  if (symbol === 'SOL') {
    instructions = [solTransferIx(from, to, amountUnits)]
    const needed = amountUnits + SOLANA_FEE_LAMPORTS
    if (BigInt(Math.round(balances.sol * 1e9)) < needed) {
      throw new Error(`Not enough SOL on ${net.label} to cover the amount plus the network fee.`)
    }
  } else {
    const mint = symbol === 'USDC' ? net.usdc : net.usdt
    const mintExists = await solanaAccountExists(network, mint)
    if (mintExists === null) throw new Error(`Could not reach ${net.label}. Check your connection and try again.`)
    if (!mintExists) {
      throw new Error(`${symbol} has no mint on ${net.label}, so this send cannot be made in the testnet build. Mainnet sending opens in the mainnet phase.`)
    }
    const recipientAta = associatedTokenAddress(to, mint)
    const ataExists = await solanaAccountExists(network, recipientAta)
    if (ataExists === null) throw new Error(`Could not reach ${net.label}. Check your connection and try again.`)
    instructions = []
    if (!ataExists) {
      instructions.push(createAtaIdempotentIx(from, to, mint))
      rentLamports = ATA_RENT_LAMPORTS
    }
    instructions.push(splTransferCheckedIx({ from, to, owner: from, mint, amountUnits, decimals: 6 }))
    const feeNeeded = SOLANA_FEE_LAMPORTS + rentLamports
    if (BigInt(Math.round(balances.sol * 1e9)) < feeNeeded) {
      throw new Error(`Sending ${symbol} on Solana needs SOL for the network fee${rentLamports ? ' and the recipient token account rent' : ''}, and this wallet does not hold enough SOL on ${net.label}.`)
    }
  }
  const feeLamports = SOLANA_FEE_LAMPORTS + rentLamports
  const feeText = rentLamports
    ? `${Number(feeLamports) / 1e9} SOL (network fee + recipient token account rent)`
    : `${Number(feeLamports) / 1e9} SOL`
  return { from, instructions, feeLamports, feeText }
}

export async function estimateSolanaSend({ symbol, to, amountUnits, network = 'devnet' }) {
  assertSendNetworkAllowed(network)
  const { feeLamports, feeText } = await prepareSolanaSend({ symbol, to, amountUnits, network })
  return { feeUnits: feeLamports, feeText }
}

export async function sendSolana({ symbol, to, amountUnits, network = 'devnet' }) {
  assertSendNetworkAllowed(network)
  const net = SOLANA_NETWORKS[network]
  const seedBytes = sessionSeed()
  const { from, instructions, feeText } = await prepareSolanaSend({ symbol, to, amountUnits, network })
  const blockhashResult = await solanaRpc(network, 'getLatestBlockhash', [{ commitment: 'finalized' }])
  const recentBlockhash = blockhashResult?.value?.blockhash
  if (!recentBlockhash) throw new Error(`Could not reach ${net.label}. Check your connection and try again.`)
  const message = buildSolanaMessage({ feePayer: from, instructions, recentBlockhash })
  const signed = signSolanaTransaction(message, deriveSolanaSecretKey(seedBytes))
  const base64Tx = btoa(String.fromCharCode(...signed))
  const signature = await solanaRpc(network, 'sendTransaction', [
    base64Tx, { encoding: 'base64', preflightCommitment: 'confirmed' },
  ])
  if (!signature) throw new Error(`${net.label} rejected this transaction.`)
  return {
    txid: signature,
    explorerUrl: net.explorerTx(signature),
    networkLabel: net.label,
    feeText,
  }
}
