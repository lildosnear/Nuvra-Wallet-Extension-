// Nuvra backend API: accounts, email verification, passkeys,
// sessions, and split seed share coordination.
//
// Non-custodial contract, enforced by what this server can see:
// it stores an account share the client encrypted (opaque here),
// one Shamir share (useless alone, below the two of three
// threshold), and public addresses. It never receives the device
// share, a seed, or a private key, so it can never rebuild a
// wallet or sign anything.
import express from 'express'
import { randomUUID } from 'node:crypto'
import {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
} from '@simplewebauthn/server'
import { hashPassword, verifyPassword, newCode, hashCode, newToken, hashToken } from './security.js'
import { createGatewayProxy } from './gatewayProxy.js'

const ACCESS_MS = 15 * 60 * 1000
const REFRESH_MS = 30 * 24 * 60 * 60 * 1000
const CODE_MS = 10 * 60 * 1000
const PASSKEY_FRESH_MS = 5 * 60 * 1000
const EMAIL_FRESH_MS = 10 * 60 * 1000
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function createApp({ store, mailer, config = {} }) {
  const cfg = {
    // Passkeys from the extension carry the extension id as their
    // RP id, and an unpacked dev install has a different id from
    // the published one, so the server accepts an allowlist. The
    // client names its RP id when asking for options; the server
    // only honours ids on this list.
    rpIDs: config.rpIDs || [config.rpID || 'localhost'],
    rpName: config.rpName || 'Nuvra Wallet',
    // Web origins allowed to call this API and to complete
    // passkey ceremonies: the hosted web build's origin, set
    // through NUVRA_ORIGINS. Default is local development only;
    // no website is allowed until it is named here.
    origins: config.origins || ['http://localhost:8787'],
    // Local development only: accept any unpacked extension id so
    // a tester does not have to configure their id by hand. Never
    // enable outside a dev machine.
    devAnyExtension: Boolean(config.devAnyExtension),
  }

  const EXT_ID_RE = /^[a-p]{32}$/
  // The hosted web build names its hostname as RP id; that
  // hostname must be listed in NUVRA_RP_IDS. The dev flag
  // below only ever accepts extension ids, never hostnames,
  // so web passkeys stay pinned to the one tester domain.
  function pickRpId(req) {
    const asked = (req.body || {}).rpId
    if (!asked) return cfg.rpIDs[0]
    if (cfg.rpIDs.includes(asked)) return asked
    if (cfg.devAnyExtension && EXT_ID_RE.test(asked)) return asked
    return null
  }
  // Chrome quirk, verified against a real ceremony: when the RP
  // id is an extension id, the browser hashes the full origin
  // string chrome-extension://<id> into the authenticator data,
  // not the bare id. Options still carry the bare id; only the
  // verification expectation takes the origin form.
  function expectedRpId(rpId) {
    if (Array.isArray(rpId)) return rpId.map(expectedRpId)
    return EXT_ID_RE.test(rpId || '') ? `chrome-extension://${rpId}` : rpId
  }
  function expectedOrigins(response) {
    if (!cfg.devAnyExtension) return cfg.origins
    try {
      const cdj = JSON.parse(Buffer.from(response.response.clientDataJSON, 'base64url').toString('utf8'))
      if (typeof cdj.origin === 'string' && cdj.origin.startsWith('chrome-extension://')) {
        return [cdj.origin, ...cfg.origins]
      }
    } catch { /* fall through to the configured list */ }
    return cfg.origins
  }
  const app = express()
  app.use(express.json({ limit: '256kb' }))
  // CORS allowlist. A web origin is reflected only when it is
  // named in cfg.origins (NUVRA_ORIGINS), so a random website
  // cannot drive this API from a visitor's browser. Extension
  // origins are always reflected: an extension page is not a
  // website, unpacked tester installs each have their own id,
  // and every call still needs a bearer session token (there
  // are no cookies to ride). Requests with no Origin header
  // (curl, health checks) pass through untouched.
  function corsAllowed(origin) {
    if (!origin) return false
    if (cfg.origins.includes(origin)) return true
    return /^chrome-extension:\/\/[a-p]{32}$/.test(origin)
  }
  app.use((req, res, next) => {
    const origin = req.headers.origin
    if (origin && corsAllowed(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS')
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204)
    next()
  })

  // Express 4 does not catch rejected promises from async
  // handlers; wrap every route so a store or mailer failure
  // becomes a clean 500 instead of a hung request or a crash.
  for (const method of ['get', 'post', 'put']) {
    const register = app[method].bind(app)
    app[method] = (path, ...handlers) => register(path, ...handlers.map(
      (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next),
    ))
  }

  const fail = (res, status, code, message) => res.status(status).json({ error: { code, message } })
  const now = () => Date.now()

  async function createSession(userId, marks = {}) {
    const accessToken = newToken()
    const refreshToken = newToken()
    const session = {
      id: randomUUID(), userId,
      accessHash: hashToken(accessToken), refreshHash: hashToken(refreshToken),
      createdAt: now(), accessExpiresAt: now() + ACCESS_MS, refreshExpiresAt: now() + REFRESH_MS,
      passkeyVerifiedAt: marks.passkey ? now() : null,
      emailVerifiedAt: marks.email ? now() : null,
    }
    await store.insert('sessions', session)
    return { accessToken, refreshToken, expiresIn: ACCESS_MS / 1000 }
  }

  async function requireAuth(req, res, next) {
    const header = req.headers.authorization || ''
    const token = header.startsWith('Bearer ') ? header.slice(7) : null
    if (!token) return fail(res, 401, 'NO_SESSION', 'An authenticated session is required.')
    const session = await store.find('sessions', (s) => s.accessHash === hashToken(token))
    if (!session || session.accessExpiresAt < now()) return fail(res, 401, 'SESSION_EXPIRED', 'The session has expired. Log in again.')
    req.session = session
    req.user = await store.find('users', (u) => u.id === session.userId)
    if (!req.user) return fail(res, 401, 'NO_USER', 'The account no longer exists.')
    next()
  }

  async function issueCode(user, purpose) {
    await store.remove('codes', (c) => c.userId === user.id && c.purpose === purpose)
    const code = newCode()
    await store.insert('codes', {
      id: randomUUID(), userId: user.id, purpose,
      codeHash: hashCode(user.id, code), expiresAt: now() + CODE_MS, attempts: 0,
    })
    await mailer.sendVerification(user.email, code)
  }

  // Issue a code, surfacing a mail failure as a clear 502
  // instead of a hung request or a silent no-show in the inbox.
  // Returns true when the code went out.
  async function tryIssueCode(res, user, purpose) {
    try {
      await issueCode(user, purpose)
      return true
    } catch {
      fail(res, 502, 'EMAIL_SEND_FAILED', 'Your account was created, but the verification email could not be sent. Use "Send the code again" to retry.')
      return false
    }
  }

  async function checkCode(user, purpose, code) {
    const row = await store.find('codes', (c) => c.userId === user.id && c.purpose === purpose)
    if (!row || row.expiresAt < now()) return 'That code has expired. Request a new one.'
    if (row.attempts >= 5) return 'Too many attempts with that code. Request a new one.'
    if (row.codeHash !== hashCode(user.id, String(code))) {
      await store.update('codes', (c) => c.id === row.id, { attempts: row.attempts + 1 })
      return 'That code is not correct.'
    }
    await store.remove('codes', (c) => c.id === row.id)
    return null
  }

  app.get('/health', (req, res) => res.json({ ok: true, service: 'nuvra-backend' }))

  // ── Bridge reads (BOB Gateway proxy) ─────────────────────────
  // Public reads, rate limited and briefly cached in the
  // proxy; the Gateway key stays server side. See
  // gatewayProxy.js for why direct browser calls stopped
  // working and what is deliberately not proxied.
  const gateway = createGatewayProxy(config.gateway || {})
  app.get('/api/v1/bridge/routes', (req, res) => gateway.routes(req, res, fail))
  app.get('/api/v1/bridge/quote', (req, res) => gateway.quote(req, res, fail))

  // ── Accounts ──────────────────────────────────────────────────
  app.post('/api/v1/auth/register', async (req, res) => {
    const { email, password } = req.body || {}
    if (!EMAIL_RE.test(String(email || ''))) return fail(res, 400, 'BAD_EMAIL', 'Enter a valid email address.')
    if (typeof password !== 'string' || password.length < 8) return fail(res, 400, 'WEAK_PASSWORD', 'The password must be at least 8 characters.')
    const clean = String(email).trim().toLowerCase()
    if (await store.find('users', (u) => u.email === clean)) return fail(res, 409, 'EMAIL_TAKEN', 'An account with this email already exists. Log in instead.')
    const pw = await hashPassword(password)
    const user = { id: randomUUID(), email: clean, passwordHash: pw, emailVerified: false, displayName: null, createdAt: now(), currentChallenge: null }
    await store.insert('users', user)
    // The account exists even if the email fails, so resend can
    // recover it once mail works; the client hears the truth.
    if (!(await tryIssueCode(res, user, 'verify-email'))) return
    await store.audit('USER_REGISTERED', { userId: user.id })
    res.status(201).json({ userId: user.id, emailVerified: false })
  })

  app.post('/api/v1/auth/verify-email', async (req, res) => {
    const { email, code } = req.body || {}
    const user = await store.find('users', (u) => u.email === String(email || '').trim().toLowerCase())
    if (!user) return fail(res, 404, 'NO_USER', 'No account exists for this email.')
    const problem = await checkCode(user, 'verify-email', code)
    if (problem) return fail(res, 400, 'BAD_CODE', problem)
    await store.update('users', (u) => u.id === user.id, { emailVerified: true })
    await store.audit('EMAIL_VERIFIED', { userId: user.id })
    const tokens = await createSession(user.id, { email: true })
    res.json({ userId: user.id, email: user.email, displayName: user.displayName || null, emailVerified: true, ...tokens })
  })

  app.post('/api/v1/auth/verify-email/resend', async (req, res) => {
    const user = await store.find('users', (u) => u.email === String((req.body || {}).email || '').trim().toLowerCase())
    // Always answer the same way, so the endpoint does not reveal
    // which emails have accounts. A fresh code goes out only when
    // the account exists and is still unverified.
    if (user && !user.emailVerified) {
      // Failure stays server side here: answering differently
      // would reveal which emails have accounts. The mailer
      // logs the Brevo status for whoever runs the host.
      try { await issueCode(user, 'verify-email') } catch { /* logged by mailer */ }
    }
    res.json({ sent: true })
  })

  app.post('/api/v1/auth/login', async (req, res) => {
    const { email, password } = req.body || {}
    const user = await store.find('users', (u) => u.email === String(email || '').trim().toLowerCase())
    if (!user || !(await verifyPassword(password || '', user.passwordHash))) {
      return fail(res, 401, 'BAD_CREDENTIALS', 'That email and password do not match.')
    }
    if (!user.emailVerified) return fail(res, 403, 'EMAIL_UNVERIFIED', 'Verify the email address before logging in.')
    await store.audit('USER_AUTHENTICATED', { userId: user.id })
    res.json({ userId: user.id, email: user.email, displayName: user.displayName || null, ...await createSession(user.id) })
  })

  app.post('/api/v1/auth/refresh', async (req, res) => {
    const { refreshToken } = req.body || {}
    const session = refreshToken && await store.find('sessions', (s) => s.refreshHash === hashToken(refreshToken))
    if (!session || session.refreshExpiresAt < now()) return fail(res, 401, 'SESSION_EXPIRED', 'The session has expired. Log in again.')
    await store.remove('sessions', (s) => s.id === session.id)
    const user = await store.find('users', (u) => u.id === session.userId)
    res.json({ userId: session.userId, email: user ? user.email : null, displayName: user ? (user.displayName || null) : null, ...await createSession(session.userId) })
  })

  app.post('/api/v1/auth/logout', requireAuth, async (req, res) => {
    await store.remove('sessions', (s) => s.id === req.session.id)
    res.json({ ok: true })
  })

  // Fresh email proof inside a session (used by the share gate).
  app.post('/api/v1/auth/email-code', requireAuth, async (req, res) => {
    if (!(await tryIssueCode(res, req.user, 'gate'))) return
    res.json({ sent: true })
  })

  app.post('/api/v1/auth/email-code/verify', requireAuth, async (req, res) => {
    const problem = await checkCode(req.user, 'gate', (req.body || {}).code)
    if (problem) return fail(res, 400, 'BAD_CODE', problem)
    await store.update('sessions', (s) => s.id === req.session.id, { emailVerifiedAt: now() })
    res.json({ verified: true })
  })

  // ── Profile ───────────────────────────────────────────────────
  app.get('/api/v1/account/profile', requireAuth, async (req, res) => {
    res.json({ userId: req.user.id, email: req.user.email, displayName: req.user.displayName || null })
  })

  app.put('/api/v1/account/display-name', requireAuth, async (req, res) => {
    const raw = (req.body || {}).displayName
    if (typeof raw !== 'string') return fail(res, 400, 'BAD_NAME', 'Enter a name between 1 and 40 characters.')
    const displayName = raw.trim().replace(/\s+/g, ' ')
    if (displayName.length < 1 || displayName.length > 40 || /[<>{}\u0000-\u001f\u007f]/.test(displayName)) {
      return fail(res, 400, 'BAD_NAME', 'Enter a name between 1 and 40 characters.')
    }
    await store.update('users', (u) => u.id === req.user.id, { displayName })
    await store.audit('DISPLAY_NAME_SET', { userId: req.user.id })
    res.json({ userId: req.user.id, email: req.user.email, displayName })
  })

  // ── Passkeys ──────────────────────────────────────────────────
  app.post('/api/v1/auth/passkey/register/options', requireAuth, async (req, res) => {
    const rpId = pickRpId(req)
    if (!rpId) return fail(res, 400, 'RP_NOT_ALLOWED', 'This app origin is not allowed to register passkeys.')
    const existing = await store.filter('passkeys', (p) => p.userId === req.user.id)
    const options = await generateRegistrationOptions({
      rpName: cfg.rpName, rpID: rpId,
      userID: new TextEncoder().encode(req.user.id),
      userName: req.user.email,
      attestationType: 'none',
      excludeCredentials: existing.map((p) => ({ id: p.credentialId })),
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' },
    })
    await store.update('users', (u) => u.id === req.user.id, { currentChallenge: options.challenge, currentRpId: rpId })
    res.json(options)
  })

  app.post('/api/v1/auth/passkey/register/verify', requireAuth, async (req, res) => {
    let verification
    try {
      verification = await verifyRegistrationResponse({
        response: req.body.response,
        expectedChallenge: req.user.currentChallenge,
        expectedOrigin: expectedOrigins(req.body.response),
        expectedRPID: expectedRpId(req.user.currentRpId || cfg.rpIDs),
      })
    } catch (e) {
      return fail(res, 400, 'PASSKEY_INVALID', `The passkey could not be verified. ${e.message}`)
    }
    if (!verification.verified) return fail(res, 400, 'PASSKEY_INVALID', 'The passkey could not be verified.')
    const cred = verification.registrationInfo.credential
    await store.insert('passkeys', {
      id: randomUUID(), userId: req.user.id, credentialId: cred.id,
      publicKey: Buffer.from(cred.publicKey).toString('base64'),
      counter: cred.counter, createdAt: now(),
    })
    await store.update('users', (u) => u.id === req.user.id, { currentChallenge: null })
    await store.update('sessions', (s) => s.id === req.session.id, { passkeyVerifiedAt: now() })
    await store.audit('PASSKEY_REGISTERED', { userId: req.user.id })
    res.json({ verified: true })
  })

  const loginChallenges = new Map()
  app.post('/api/v1/auth/passkey/login/options', async (req, res) => {
    const user = await store.find('users', (u) => u.email === String((req.body || {}).email || '').trim().toLowerCase())
    if (!user) return fail(res, 404, 'NO_USER', 'No account exists for this email.')
    const creds = await store.filter('passkeys', (p) => p.userId === user.id)
    if (!creds.length) return fail(res, 400, 'NO_PASSKEY', 'This account has no passkey. Log in with the password.')
    const rpId = pickRpId(req)
    if (!rpId) return fail(res, 400, 'RP_NOT_ALLOWED', 'This app origin is not allowed to use passkeys.')
    const options = await generateAuthenticationOptions({
      rpID: rpId,
      allowCredentials: creds.map((p) => ({ id: p.credentialId })),
      userVerification: 'preferred',
    })
    const challengeId = randomUUID()
    loginChallenges.set(challengeId, { userId: user.id, challenge: options.challenge, rpId, expiresAt: now() + 5 * 60 * 1000 })
    res.json({ challengeId, options })
  })

  async function verifyAssertion(user, response, challenge, rpId) {
    const cred = await store.find('passkeys', (p) => p.userId === user.id && p.credentialId === response.id)
    if (!cred) throw new Error('This passkey is not registered on this account.')
    const verification = await verifyAuthenticationResponse({
      response, expectedChallenge: challenge,
      expectedOrigin: expectedOrigins(response), expectedRPID: expectedRpId(rpId || cfg.rpIDs),
      credential: {
        id: cred.credentialId,
        publicKey: new Uint8Array(Buffer.from(cred.publicKey, 'base64')),
        counter: cred.counter,
      },
    })
    if (!verification.verified) throw new Error('The passkey could not be verified.')
    await store.update('passkeys', (p) => p.id === cred.id, { counter: verification.authenticationInfo.newCounter })
    return true
  }

  app.post('/api/v1/auth/passkey/login/verify', async (req, res) => {
    const { challengeId, response } = req.body || {}
    const pending = loginChallenges.get(challengeId)
    if (!pending || pending.expiresAt < now()) return fail(res, 400, 'CHALLENGE_EXPIRED', 'That passkey request has expired. Try again.')
    loginChallenges.delete(challengeId)
    const user = await store.find('users', (u) => u.id === pending.userId)
    try {
      await verifyAssertion(user, response, pending.challenge, pending.rpId)
    } catch (e) {
      return fail(res, 400, 'PASSKEY_INVALID', e.message)
    }
    await store.audit('USER_AUTHENTICATED', { userId: user.id, via: 'passkey' })
    res.json({ userId: user.id, email: user.email, displayName: user.displayName || null, ...await createSession(user.id, { passkey: true }) })
  })

  // Step up passkey proof inside an existing session (share gate).
  app.post('/api/v1/auth/passkey/verify/options', requireAuth, async (req, res) => {
    const creds = await store.filter('passkeys', (p) => p.userId === req.user.id)
    if (!creds.length) return fail(res, 400, 'NO_PASSKEY', 'This account has no passkey.')
    const rpId = pickRpId(req)
    if (!rpId) return fail(res, 400, 'RP_NOT_ALLOWED', 'This app origin is not allowed to use passkeys.')
    const options = await generateAuthenticationOptions({
      rpID: rpId,
      allowCredentials: creds.map((p) => ({ id: p.credentialId })),
      userVerification: 'preferred',
    })
    await store.update('sessions', (s) => s.id === req.session.id, { pendingChallenge: options.challenge, pendingRpId: rpId })
    res.json(options)
  })

  app.post('/api/v1/auth/passkey/verify', requireAuth, async (req, res) => {
    try {
      await verifyAssertion(req.user, req.body.response, req.session.pendingChallenge, req.session.pendingRpId)
    } catch (e) {
      return fail(res, 400, 'PASSKEY_INVALID', e.message)
    }
    await store.update('sessions', (s) => s.id === req.session.id, { passkeyVerifiedAt: now(), pendingChallenge: null })
    res.json({ verified: true })
  })

  // ── Wallets and shares ────────────────────────────────────────
  app.post('/api/v1/wallets', requireAuth, async (req, res) => {
    const { accountShare, nuvraShare, addresses } = req.body || {}
    if (typeof accountShare !== 'string' || !accountShare) return fail(res, 400, 'BAD_SHARE', 'The encrypted account share is required.')
    if (typeof nuvraShare !== 'string' || !nuvraShare) return fail(res, 400, 'BAD_SHARE', 'The Nuvra share is required.')
    if (!addresses || typeof addresses !== 'object') return fail(res, 400, 'BAD_ADDRESSES', 'The wallet addresses are required.')
    if (await store.find('wallets', (w) => w.userId === req.user.id)) return fail(res, 409, 'WALLET_EXISTS', 'This account already has a wallet.')
    const wallet = {
      id: randomUUID(), userId: req.user.id, accountShare, nuvraShare,
      addresses, shareVersion: 1, createdAt: now(),
    }
    await store.insert('wallets', wallet)
    await store.audit('WALLET_CREATED', { userId: req.user.id, walletId: wallet.id })
    res.status(201).json({ walletId: wallet.id, addresses: wallet.addresses, shareVersion: 1 })
  })

  app.get('/api/v1/wallets/mine', requireAuth, async (req, res) => {
    const wallet = await store.find('wallets', (w) => w.userId === req.user.id)
    if (!wallet) return fail(res, 404, 'NO_WALLET', 'This account has no wallet yet.')
    res.json({ walletId: wallet.id, addresses: wallet.addresses, shareVersion: wallet.shareVersion, createdAt: wallet.createdAt })
  })

  app.post('/api/v1/wallets/shares/account', requireAuth, async (req, res) => {
    const wallet = await store.find('wallets', (w) => w.userId === req.user.id)
    if (!wallet) return fail(res, 404, 'NO_WALLET', 'This account has no wallet yet.')
    await store.audit('SHARE_A_RELEASED', { userId: req.user.id, walletId: wallet.id })
    res.json({ accountShare: wallet.accountShare, shareVersion: wallet.shareVersion })
  })

  app.post('/api/v1/wallets/shares/nuvra/release', requireAuth, async (req, res) => {
    const wallet = await store.find('wallets', (w) => w.userId === req.user.id)
    if (!wallet) return fail(res, 404, 'NO_WALLET', 'This account has no wallet yet.')
    const missing = []
    if (!req.session.passkeyVerifiedAt || req.session.passkeyVerifiedAt < now() - PASSKEY_FRESH_MS) missing.push('passkey')
    if (!req.session.emailVerifiedAt || req.session.emailVerifiedAt < now() - EMAIL_FRESH_MS) missing.push('email')
    if (missing.length) {
      await store.audit('SHARE_B_RELEASE_DENIED', { userId: req.user.id, walletId: wallet.id, missing })
      return fail(res, 403, 'GATE_INCOMPLETE', `The Nuvra share needs a fresh ${missing.join(' and ')} verification before it can be released.`)
    }
    await store.audit('SHARE_B_RELEASED', { userId: req.user.id, walletId: wallet.id })
    res.json({ nuvraShare: wallet.nuvraShare, shareVersion: wallet.shareVersion })
  })

  app.put('/api/v1/wallets/shares', requireAuth, async (req, res) => {
    const { accountShare, nuvraShare } = req.body || {}
    const wallet = await store.find('wallets', (w) => w.userId === req.user.id)
    if (!wallet) return fail(res, 404, 'NO_WALLET', 'This account has no wallet yet.')
    if (!req.session.passkeyVerifiedAt || req.session.passkeyVerifiedAt < now() - PASSKEY_FRESH_MS) {
      return fail(res, 403, 'GATE_INCOMPLETE', 'Rotating shares needs a fresh passkey verification.')
    }
    if (typeof accountShare !== 'string' || !accountShare || typeof nuvraShare !== 'string' || !nuvraShare) {
      return fail(res, 400, 'BAD_SHARE', 'Both replacement shares are required.')
    }
    const version = wallet.shareVersion + 1
    await store.update('wallets', (w) => w.id === wallet.id, { accountShare, nuvraShare, shareVersion: version })
    await store.audit('SHARES_ROTATED', { userId: req.user.id, walletId: wallet.id, shareVersion: version })
    res.json({ shareVersion: version })
  })

  app.use((err, req, res, next) => {
    console.error(`[backend] ${req.method} ${req.path} failed: ${err && err.message}`)
    if (!res.headersSent) fail(res, 500, 'SERVER_ERROR', 'Something went wrong on the server. Try again in a moment.')
  })
  app.use((req, res) => fail(res, 404, 'NOT_FOUND', 'No such endpoint.'))
  return app
}
