// Hosted web build access: CORS allowlist and web hostname
// passkey RP ids. The tester site is the only website allowed
// to call the API; extension origins keep working for the
// unpacked installs; the dev any-extension flag must never
// become a way to register passkeys from arbitrary domains.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../src/app.js'
import { createStore } from '../src/store.js'
import { createDevMailer } from '../src/mailer.js'

const WEB_ORIGIN = 'https://nuvra-wallet-app.onrender.com'
const WEB_HOST = 'nuvra-wallet-app.onrender.com'
const EXT_ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop'
let server, base, mailer, accessToken

before(async () => {
  mailer = createDevMailer()
  const app = createApp({
    store: createStore(),
    mailer,
    config: { rpIDs: [WEB_HOST], origins: [WEB_ORIGIN], devAnyExtension: true },
  })
  await new Promise((resolve) => { server = app.listen(0, resolve) })
  base = `http://localhost:${server.address().port}`
  const email = 'web-tester@example.com'
  const password = 'correct horse battery'
  await fetch(`${base}/api/v1/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  const code = mailer.outbox[mailer.outbox.length - 1].code
  const res = await fetch(`${base}/api/v1/auth/verify-email`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, code }),
  })
  accessToken = (await res.json()).accessToken
  assert.ok(accessToken)
})
after(() => server.close())

test('listed web origin is reflected, unlisted website is not', async () => {
  const ok = await fetch(`${base}/health`, { headers: { Origin: WEB_ORIGIN } })
  assert.equal(ok.headers.get('access-control-allow-origin'), WEB_ORIGIN)
  const bad = await fetch(`${base}/health`, { headers: { Origin: 'https://evil.example.com' } })
  assert.equal(bad.headers.get('access-control-allow-origin'), null)
})

test('extension origin is reflected, preflight answers for allowed origins', async () => {
  const ext = await fetch(`${base}/health`, { headers: { Origin: EXT_ORIGIN } })
  assert.equal(ext.headers.get('access-control-allow-origin'), EXT_ORIGIN)
  const pre = await fetch(`${base}/api/v1/auth/login`, {
    method: 'OPTIONS',
    headers: { Origin: WEB_ORIGIN, 'Access-Control-Request-Method': 'POST' },
  })
  assert.equal(pre.status, 204)
  assert.equal(pre.headers.get('access-control-allow-origin'), WEB_ORIGIN)
  const preBad = await fetch(`${base}/api/v1/auth/login`, {
    method: 'OPTIONS',
    headers: { Origin: 'https://evil.example.com', 'Access-Control-Request-Method': 'POST' },
  })
  assert.equal(preBad.headers.get('access-control-allow-origin'), null)
})

test('web hostname RP id is honoured when listed', async () => {
  const res = await fetch(`${base}/api/v1/auth/passkey/register/options`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ rpId: WEB_HOST }),
  })
  assert.equal(res.status, 200)
  const options = await res.json()
  assert.equal(options.rp.id, WEB_HOST)
})

test('dev any-extension flag never accepts an unlisted hostname', async () => {
  const res = await fetch(`${base}/api/v1/auth/passkey/register/options`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ rpId: 'evil.example.com' }),
  })
  assert.equal(res.status, 400)
  assert.equal((await res.json()).error.code, 'RP_NOT_ALLOWED')
})
