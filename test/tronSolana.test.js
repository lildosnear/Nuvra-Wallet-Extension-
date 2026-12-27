import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { importVault, deriveAddresses, deriveTronPrivateKey } from '../src/wallet/vault.js'
import { mnemonicToSeedSync } from '@scure/bip39'
import {
  isValidTronAddress, isValidSolanaAddress,
  parseTronAccountBalance, parseTrc20Balance, parseSolanaTokenAccounts,
  fetchTronBalances, fetchSolanaBalances,
  associatedTokenAddress, buildSolanaMessage, signSolanaTransaction,
  signTronTransaction, assertSendNetworkAllowed,
  estimateTronSend, estimateSolanaSend, sendTron, sendSolana,
  SOLANA_PROGRAMS, ATA_RENT_LAMPORTS, SOLANA_FEE_LAMPORTS,
  TRON_NETWORKS,
} from '../src/wallet/tronSolana.js'
import { getSendRoute, validateSendAddress } from '../src/wallet/send.js'
import { validateAddress, detectAddressFamily } from '../src/chains/adapter.js'

const FAST = { memoryKiB: 1024, iterations: 1, parallelism: 1, hashLength: 32 }
const MNEMONIC = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
// Published vectors for the abandon phrase (TronWeb / Phantom path).
const TRON_ADDR = 'TUEZSdKsoDHQMeZwihtdoBiN46zxhGWYdH'
const SOL_ADDR = 'HAgk14JpMQLgt6rVgv7cBQFJWFto5Dqxi472uT3DKpqk'
const OTHER_TRON = 'TBvYV4gvmB73zNhGdMW12bxxmPkpibcrRt'
const OTHER_SOL = 'GP15R7r2MMb2e58DQRVBY6pjBERkfEaw16tHwEUmG95g'

function stubFetch(routes) {
  globalThis.fetch = async (url, options = {}) => {
    const u = String(url)
    for (const [needle, handler] of routes) {
      if (u.includes(needle)) {
        const value = typeof handler === 'function' ? await handler(u, options) : handler
        if (value === 'FAIL') throw new Error('network down')
        return {
          ok: true, status: 200, headers: new Headers(),
          json: async () => value,
          text: async () => JSON.stringify(value),
        }
      }
    }
    throw new Error('unstubbed URL: ' + u)
  }
}

before(async () => {
  await importVault({ email: 'tron-sol@example.com', password: 'correct horse 9', pin: '1234', mnemonic: MNEMONIC, kdf: FAST })
})

test('network config: Nile USDT is the official faucet contract', () => {
  // The Nile faucet (nileex.io) pays test USDT from this contract;
  // pointing at any other Nile USDT namesake hides faucet funds.
  assert.equal(TRON_NETWORKS.testnet.usdt, 'TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf')
  assert.equal(TRON_NETWORKS.mainnet.usdt, 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t')
})

test('address validation: Tron base58check and Solana 32-byte base58', () => {
  assert.equal(isValidTronAddress(TRON_ADDR), true)
  assert.equal(isValidTronAddress(OTHER_TRON), true)
  assert.equal(isValidTronAddress(TRON_ADDR.slice(0, -1) + 'X'), false) // bad checksum
  assert.equal(isValidTronAddress(SOL_ADDR), false)
  assert.equal(isValidTronAddress('0x742d35Cc6634C0532925a3b844Bc454e4438f44e'), false)
  assert.equal(isValidTronAddress(''), false)
  assert.equal(isValidSolanaAddress(SOL_ADDR), true)
  assert.equal(isValidSolanaAddress(OTHER_SOL), true)
  assert.equal(isValidSolanaAddress(TRON_ADDR), false)
  assert.equal(isValidSolanaAddress('11111111111111111111111111111111'), true) // system program, 32 zero bytes
  assert.equal(isValidSolanaAddress('not base58!!'), false)
  assert.equal(validateAddress('tron', TRON_ADDR), true)
  assert.equal(validateAddress('solana', SOL_ADDR), true)
  assert.equal(detectAddressFamily(TRON_ADDR), 'tron')
})

test('routes: Tron/Solana tokens send on testnet/devnet, validation follows', () => {
  assert.equal(getSendRoute({ symbol: 'USDT', chain: 'tron' }).networkLabel, 'Tron Nile Testnet')
  assert.equal(getSendRoute({ symbol: 'TRX', chain: 'tron' }).kind, 'tron-testnet')
  assert.equal(getSendRoute({ symbol: 'USDC', chain: 'solana' }).networkLabel, 'Solana Devnet')
  assert.equal(getSendRoute({ symbol: 'SOL', chain: 'solana' }).decimals, 9)
  assert.equal(getSendRoute({ symbol: 'USDT', chain: 'bob' }), null)
  assert.equal(validateSendAddress(getSendRoute({ symbol: 'USDT', chain: 'tron' }), OTHER_TRON), true)
  assert.equal(validateSendAddress(getSendRoute({ symbol: 'USDT', chain: 'tron' }), OTHER_SOL), false)
  assert.equal(validateSendAddress(getSendRoute({ symbol: 'USDC', chain: 'solana' }), OTHER_SOL), true)
})

test('balance parsing: zero, missing account, and failure are distinct', () => {
  assert.equal(parseTronAccountBalance({ data: [{ balance: 2500000 }] }), 2.5)
  assert.equal(parseTronAccountBalance({ data: [] }), 0) // account not created yet
  assert.equal(parseTronAccountBalance({ data: [{}] }), 0)
  assert.equal(parseTronAccountBalance(null), null)
  assert.equal(parseTrc20Balance({ constant_result: [(12345678).toString(16).padStart(64, '0')] }), 12.345678)
  assert.equal(parseTrc20Balance({ constant_result: ['0'.repeat(64)] }), 0)
  assert.equal(parseTrc20Balance({}), null)
  const tokenResult = { value: [{ account: { data: { parsed: { info: { tokenAmount: { amount: '5000000' } } } } } }] }
  assert.equal(parseSolanaTokenAccounts(tokenResult), 5)
  assert.equal(parseSolanaTokenAccounts({ value: [] }), 0) // no token account = true zero
  assert.equal(parseSolanaTokenAccounts(null), null)
})

test('balance reads: mainnet shapes, failed read is null', async () => {
  stubFetch([
    ['api.trongrid.io/v1/accounts', { data: [{ balance: 3000000 }] }],
    ['api.trongrid.io/wallet/triggerconstantcontract', { constant_result: [(42000000).toString(16).padStart(64, '0')] }],
  ])
  assert.deepEqual(await fetchTronBalances(TRON_ADDR), { trx: 3, usdt: 42 })

  stubFetch([['api.trongrid.io', 'FAIL']])
  assert.deepEqual(await fetchTronBalances(TRON_ADDR), { trx: null, usdt: null })

  stubFetch([['api.mainnet-beta.solana.com', (u, options) => {
    const body = JSON.parse(options.body)
    if (body.method === 'getBalance') return { jsonrpc: '2.0', result: { value: 1500000000 } }
    if (body.method === 'getTokenAccountsByOwner') {
      const mint = body.params[1].mint
      const amount = mint.startsWith('EPj') ? '250000000' : '0'
      return { jsonrpc: '2.0', result: { value: amount === '0' ? [] : [{ account: { data: { parsed: { info: { tokenAmount: { amount } } } } } }] } }
    }
    throw new Error('unexpected method')
  }]])
  assert.deepEqual(await fetchSolanaBalances(SOL_ADDR), { sol: 1.5, usdc: 250, usdt: 0 })

  stubFetch([['api.mainnet-beta.solana.com', { jsonrpc: '2.0', error: { code: -32000, message: 'down' } }]])
  assert.deepEqual(await fetchSolanaBalances(SOL_ADDR), { sol: null, usdc: null, usdt: null })
})

test('associated token address matches the spl-token derivation', () => {
  // Verified against @solana/spl-token getAssociatedTokenAddressSync.
  assert.equal(
    associatedTokenAddress(SOL_ADDR, 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'),
    '5N3f1tj9v1vc5TUZ8S7mCAnVmjVKrfnzXWhxLaxyZAgt')
  assert.equal(
    associatedTokenAddress(OTHER_SOL, 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'),
    'BjGGuHt4nC2p167rQ4zkTgDHMQnDzkyaHNs1UomsuJTd')
})

test('solana message: header, key order and instruction encoding', () => {
  const data = new Uint8Array(12)
  data[0] = 2 // system transfer
  let v = 1234567n
  for (let i = 0; i < 8; i++) { data[4 + i] = Number(v & 0xffn); v >>= 8n }
  const msg = buildSolanaMessage({
    feePayer: SOL_ADDR,
    recentBlockhash: 'EETubP5AKHgjPAhzPAFcb8BAY1hMH639CWCFTqi3hq1k',
    instructions: [{
      programId: SOLANA_PROGRAMS.system,
      keys: [
        { pubkey: SOL_ADDR, signer: true, writable: true },
        { pubkey: '11111111111111111111111111111112', signer: false, writable: true },
      ],
      data,
    }],
  })
  // Byte-identical to @solana/web3.js serializeMessage for this tx.
  assert.equal(Buffer.from(msg).toString('hex'),
    '01000103f036276246a75b9de3349ed42b15e232f6518fc20f5fcd4f1d64e81f9bd258f700000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000000c49ae77603782054f17a9decea43b444eba0edb12c6f1d31c6e0e4a84bf052eb01020200010c0200000087d6120000000000')
  const signed = signSolanaTransaction(msg, new Uint8Array(32).fill(7))
  assert.equal(signed[0], 1) // one signature
  assert.equal(signed.length, 1 + 64 + msg.length)
})

test('tron signing: signature shape and recovery byte', () => {
  const seed = mnemonicToSeedSync(MNEMONIC)
  const rawDataHex = '0a02643622089b1981c825d0308f40e89ae3ebaa345a67080112630a2d747970652e676f6f676c65617069732e636f6d2f70726f746f636f6c2e5472616e73666572436f6e747261637412320a1541c8599111f29c1e1e061265b4af93ea1f274ad78a121541156f4463ce90ac11e1855ff99e4273806ad847cf18c0843d70cedbdfebaa34'
  const signed = signTronTransaction({ raw_data_hex: rawDataHex }, deriveTronPrivateKey(seed))
  // Byte-identical to TronWeb's signer for this transaction.
  assert.equal(signed.signature[0],
    '60240d4f4c832a813e2403434550d0f2534edcd353154d431dfc03f3c945c6892520228f0295dd647b4146bedab6d6ae5af109ad0689a42d47e07d668d5109cb1b')
})

test('gating: mainnet broadcast cannot happen in this build', async () => {
  assert.throws(() => assertSendNetworkAllowed('mainnet'), /mainnet phase/)
  assert.doesNotThrow(() => assertSendNetworkAllowed('testnet'))
  assert.doesNotThrow(() => assertSendNetworkAllowed('devnet'))
  await assert.rejects(
    () => sendTron({ symbol: 'USDT', to: OTHER_TRON, amountUnits: 1000000n, network: 'mainnet' }),
    /mainnet phase/)
  await assert.rejects(
    () => sendSolana({ symbol: 'USDC', to: OTHER_SOL, amountUnits: 1000000n, network: 'mainnet' }),
    /mainnet phase/)
  await assert.rejects(
    () => estimateTronSend({ symbol: 'TRX', to: OTHER_TRON, amountUnits: 1000000n, network: 'mainnet' }),
    /mainnet phase/)
})

test('estimate: insufficient testnet balance is honest, fee reality shown', async () => {
  stubFetch([
    ['nile.trongrid.io/v1/accounts', { data: [{ balance: 5000000 }] }], // 5 TRX
    ['nile.trongrid.io/wallet/triggerconstantcontract', { constant_result: ['0'.repeat(64)] }],
  ])
  await assert.rejects(
    () => estimateTronSend({ symbol: 'USDT', to: OTHER_TRON, amountUnits: 10000000n }),
    /Not enough USDT on Tron Nile Testnet/)

  // Funded USDT, node builds the tx, energy estimate prices the fee.
  stubFetch([
    ['nile.trongrid.io/v1/accounts', { data: [{ balance: 50000000 }] }],
    ['nile.trongrid.io/wallet/triggerconstantcontract',
      { constant_result: [(100000000).toString(16).padStart(64, '0')] }],
    ['nile.trongrid.io/wallet/triggersmartcontract',
      { transaction: { raw_data_hex: '0a02', txID: 'ab'.repeat(32) } }],
    ['nile.trongrid.io/wallet/estimateenergy', { energy_required: 64500 }],
    ['nile.trongrid.io/wallet/getchainparameters', { chainParameter: [{ key: 'getEnergyFee', value: 420 }] }],
  ])
  const fee = await estimateTronSend({ symbol: 'USDT', to: OTHER_TRON, amountUnits: 10000000n })
  assert.match(fee.feeText, /27\.09 TRX of energy/)
})

test('estimate: solana ATA rent is added when recipient has no token account', async () => {
  stubFetch([['api.devnet.solana.com', (u, options) => {
    const body = JSON.parse(options.body)
    if (body.method === 'getBalance') return { jsonrpc: '2.0', result: { value: 1000000000 } }
    if (body.method === 'getTokenAccountsByOwner') {
      return { jsonrpc: '2.0', result: { value: [{ account: { data: { parsed: { info: { tokenAmount: { amount: '50000000' } } } } } }] } }
    }
    if (body.method === 'getAccountInfo') {
      // Mint exists; recipient ATA does not.
      const isMint = body.params[0] === '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU'
      return { jsonrpc: '2.0', result: { value: isMint ? { lamports: 1 } : null } }
    }
    throw new Error('unexpected method ' + body.method)
  }]])
  const fee = await estimateSolanaSend({ symbol: 'USDC', to: OTHER_SOL, amountUnits: 10000000n })
  assert.equal(fee.feeUnits, SOLANA_FEE_LAMPORTS + ATA_RENT_LAMPORTS)
  assert.match(fee.feeText, /recipient token account rent/)
})

test('estimate: solana USDT on devnet fails honestly (no devnet mint)', async () => {
  stubFetch([['api.devnet.solana.com', (u, options) => {
    const body = JSON.parse(options.body)
    if (body.method === 'getBalance') return { jsonrpc: '2.0', result: { value: 1000000000 } }
    if (body.method === 'getTokenAccountsByOwner') {
      return { jsonrpc: '2.0', result: { value: [{ account: { data: { parsed: { info: { tokenAmount: { amount: '50000000' } } } } } }] } }
    }
    if (body.method === 'getAccountInfo') return { jsonrpc: '2.0', result: { value: null } }
    throw new Error('unexpected method')
  }]])
  await assert.rejects(
    () => estimateSolanaSend({ symbol: 'USDT', to: OTHER_SOL, amountUnits: 1000000n }),
    /no mint on Solana Devnet/)
})

test('derived addresses still match the published vectors', () => {
  const addresses = deriveAddresses(mnemonicToSeedSync(MNEMONIC))
  assert.equal(addresses.tron, TRON_ADDR)
  assert.equal(addresses.solana, SOL_ADDR)
})
