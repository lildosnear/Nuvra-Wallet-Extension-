// BOB Gateway read proxy (2026-12-29).
//
// The extension used to call gateway-api-mainnet.gobob.xyz
// directly. That host now answers direct browser calls with a
// Cloudflare 403 (it worked from Desmond's PC on 2026-12-25,
// then stopped), so routes and quotes go through this backend
// instead. The Gateway API key lives here, server side only,
// in BOB_GATEWAY_API_KEY; it never reaches the extension
// bundle, the repo, or chat. The proxy also works keyless:
// the key only unlocks integrator pricing and rate limits.
//
// Reads only. Bridge execution stays gated until the mainnet
// phase, so there is deliberately no order endpoint here.
// Quotes are approved mainnet public reads that move no funds.
// Affiliate parameters are not accepted from the client and
// not added here: Desmond's payout address and rate are still
// pending, and nothing is invented in the meantime.

const DEFAULT_BASE = 'https://gateway-api-mainnet.gobob.xyz'
const CHAINS = new Set([
  'bitcoin', 'ethereum', 'base', 'arbitrum', 'polygon', 'bsc',
  'avalanche', 'unichain', 'robinhood', 'tron', 'solana',
  'hyperevm', 'bob', 'plasma',
])
// Token ids are 0x hex on EVM chains and base58 on Tron and
// Solana. Addresses are the same families plus bech32 Bitcoin.
// One conservative alphabet covers all of them and nothing
// that could smuggle a path or a second parameter upstream.
const TOKEN_RE = /^[A-Za-z0-9]{8,64}$/
const ADDRESS_RE = /^[A-Za-z0-9:_-]{8,128}$/
const AMOUNT_RE = /^[0-9]{1,30}$/
const QUOTE_PARAMS = new Set([
  'srcChain', 'dstChain', 'srcToken', 'dstToken',
  'recipient', 'amount', 'sender', 'refundAddress',
])

export function createGatewayProxy({
  apiKey = '',
  baseUrl = DEFAULT_BASE,
  fetchImpl = globalThis.fetch,
  timeoutMs = 15000,
  routesCacheMs = 5 * 60 * 1000,
  routesStaleMs = 60 * 60 * 1000,
  rateLimit = { windowMs: 60 * 1000, max: 120 },
} = {}) {
  let routesCache = null // { at, body }
  const hits = new Map() // ip -> { windowStart, count }

  function rateLimited(req) {
    const now = Date.now()
    const ip = String(req.headers['x-forwarded-for'] || req.ip || 'unknown')
      .split(',')[0].trim()
    let row = hits.get(ip)
    if (!row || now - row.windowStart >= rateLimit.windowMs) {
      row = { windowStart: now, count: 0 }
      hits.set(ip, row)
      if (hits.size > 10000) hits.clear()
    }
    row.count += 1
    return row.count > rateLimit.max
  }

  async function upstream(path) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const headers = { Accept: 'application/json' }
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`
      const res = await fetchImpl(`${baseUrl}${path}`, {
        headers,
        signal: controller.signal,
        redirect: 'error',
      })
      const text = await res.text()
      let body = null
      try { body = JSON.parse(text) } catch { /* Cloudflare HTML etc. */ }
      return { status: res.status, ok: res.ok, body }
    } finally {
      clearTimeout(timer)
    }
  }

  // Honest, clean failure: our error shape, upstream status
  // named, upstream JSON message kept when it is short and
  // plain (a quote refusal reason helps the user), raw HTML
  // challenge pages never forwarded.
  function upstreamFail(res, fail, status, body, what) {
    const detail = typeof body?.message === 'string' && body.message.length <= 200
      && !/[<>]/.test(body.message) ? `: ${body.message}` : ''
    return fail(res, 502, 'GATEWAY_UPSTREAM',
      `The bridge ${what} could not be read right now (Gateway answered ${status})${detail}. Try again in a moment.`)
  }

  function guard(req, res, fail) {
    if (!rateLimited(req)) return false
    fail(res, 429, 'RATE_LIMITED', 'Too many bridge requests. Wait a moment and try again.')
    return true
  }

  async function routes(req, res, fail) {
    if (guard(req, res, fail)) return
    const now = Date.now()
    if (routesCache && now - routesCache.at < routesCacheMs) {
      res.setHeader('X-Nuvra-Cache', 'hit')
      return res.json(routesCache.body)
    }
    let out
    try {
      out = await upstream('/v4/get-routes')
    } catch (e) {
      if (routesCache && now - routesCache.at < routesStaleMs) {
        res.setHeader('X-Nuvra-Cache', 'stale')
        return res.json(routesCache.body)
      }
      if (e.name === 'AbortError') {
        return fail(res, 504, 'GATEWAY_TIMEOUT', 'The bridge routes took too long to load. Try again in a moment.')
      }
      return fail(res, 502, 'GATEWAY_UPSTREAM', 'The bridge routes could not be read right now. Try again in a moment.')
    }
    if (!out.ok || !Array.isArray(out.body)) {
      if (routesCache && now - routesCache.at < routesStaleMs) {
        res.setHeader('X-Nuvra-Cache', 'stale')
        return res.json(routesCache.body)
      }
      return upstreamFail(res, fail, out.status, out.body, 'routes')
    }
    routesCache = { at: now, body: out.body }
    res.setHeader('X-Nuvra-Cache', 'miss')
    return res.json(out.body)
  }

  async function quote(req, res, fail) {
    if (guard(req, res, fail)) return
    const q = req.query || {}
    for (const key of Object.keys(q)) {
      if (!QUOTE_PARAMS.has(key)) {
        return fail(res, 400, 'BAD_QUOTE', `Unexpected bridge quote parameter: ${key}.`)
      }
    }
    const bad = (msg) => fail(res, 400, 'BAD_QUOTE', msg)
    if (!CHAINS.has(q.srcChain) || !CHAINS.has(q.dstChain)) return bad('That bridge route is not supported.')
    if (!TOKEN_RE.test(q.srcToken || '') || !TOKEN_RE.test(q.dstToken || '')) return bad('That bridge token is not recognised.')
    if (!AMOUNT_RE.test(q.amount || '') || BigInt(q.amount) <= 0n) return bad('Enter an amount above zero.')
    if (!ADDRESS_RE.test(q.recipient || '')) return bad('The receiving address is not valid.')
    if (q.sender && !ADDRESS_RE.test(q.sender)) return bad('The sending address is not valid.')
    if (q.refundAddress && !ADDRESS_RE.test(q.refundAddress)) return bad('The refund address is not valid.')

    const params = new URLSearchParams({
      srcChain: q.srcChain, dstChain: q.dstChain,
      srcToken: q.srcToken, dstToken: q.dstToken,
      recipient: q.recipient, amount: q.amount,
    })
    if (q.sender) params.set('sender', q.sender)
    if (q.refundAddress) params.set('refundAddress', q.refundAddress)

    let out
    try {
      out = await upstream(`/v4/get-quote?${params}`)
    } catch (e) {
      if (e.name === 'AbortError') {
        return fail(res, 504, 'GATEWAY_TIMEOUT', 'The bridge quote took too long. Try again in a moment.')
      }
      return fail(res, 502, 'GATEWAY_UPSTREAM', 'The bridge quote could not be read right now. Try again in a moment.')
    }
    const kind = out.body?.onramp || out.body?.offramp || out.body?.tokenSwap
    if (!out.ok || !kind) return upstreamFail(res, fail, out.status, out.body, 'quote')
    return res.json(out.body)
  }

  return { routes, quote, keyConfigured: Boolean(apiKey) }
}
