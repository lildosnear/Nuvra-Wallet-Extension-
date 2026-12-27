// Mailer selection, Brevo request shape, and failure honesty.
// Fetch is mocked throughout: no real email, no real key.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createMailer, createBrevoMailer, createDevMailer } from '../src/mailer.js'
import { createApp } from '../src/app.js'
import { createStore } from '../src/store.js'

test('mailer selection: dev unless both Brevo vars are set', () => {
  assert.equal(createMailer({}).kind, 'dev')
  assert.equal(createMailer({ BREVO_API_KEY: 'k' }).kind, 'dev')
  assert.equal(createMailer({ MAIL_FROM: 'a@example.com' }).kind, 'dev')
  assert.equal(createMailer({ BREVO_API_KEY: 'k', MAIL_FROM: 'a@example.com' }).kind, 'brevo')
})

test('brevo verification email: request shape, code and expiry in body', async () => {
  const calls = []
  const mailer = createBrevoMailer({
    apiKey: 'test-key',
    from: 'sender@example.com',
    fetchImpl: async (url, opts) => { calls.push({ url, opts }); return { ok: true, status: 201 } },
  })
  await mailer.sendVerification('tester@example.com', '123456')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'https://api.brevo.com/v3/smtp/email')
  assert.equal(calls[0].opts.method, 'POST')
  assert.equal(calls[0].opts.headers['api-key'], 'test-key')
  const body = JSON.parse(calls[0].opts.body)
  assert.deepEqual(body.sender, { name: 'Nuvra', email: 'sender@example.com' })
  assert.deepEqual(body.to, [{ email: 'tester@example.com' }])
  assert.match(body.subject, /verification code/i)
  assert.match(body.textContent, /123456/)
  assert.match(body.textContent, /expires in 10 minutes/)
})

test('brevo sender name is configurable, notice passes through', async () => {
  let body
  const mailer = createBrevoMailer({
    apiKey: 'k', from: 'hello@nuvra.io', fromName: 'Nuvra Wallet',
    fetchImpl: async (url, opts) => { body = JSON.parse(opts.body); return { ok: true, status: 201 } },
  })
  await mailer.sendNotice('tester@example.com', 'Subject here', 'Body here')
  assert.deepEqual(body.sender, { name: 'Nuvra Wallet', email: 'hello@nuvra.io' })
  assert.equal(body.subject, 'Subject here')
  assert.equal(body.textContent, 'Body here')
})

test('brevo rejection throws without leaking code or key', async () => {
  const logged = []
  const origError = console.error
  console.error = (...args) => logged.push(args.join(' '))
  try {
    const mailer = createBrevoMailer({
      apiKey: 'secret-key-value', from: 'unverified@example.com',
      fetchImpl: async () => ({ ok: false, status: 400 }),
    })
    await assert.rejects(
      () => mailer.sendVerification('tester@example.com', '654321'),
      /could not be sent/i,
    )
  } finally {
    console.error = origError
  }
  assert.match(logged.join('\n'), /HTTP 400/)
  assert.doesNotMatch(logged.join('\n'), /654321|secret-key-value/)
})

test('brevo network failure throws the same clear error', async () => {
  const origError = console.error
  console.error = () => {}
  try {
    const mailer = createBrevoMailer({
      apiKey: 'k', from: 'a@example.com',
      fetchImpl: async () => { throw new TypeError('fetch failed') },
    })
    await assert.rejects(() => mailer.sendVerification('t@example.com', '111111'), /could not be sent/i)
  } finally {
    console.error = origError
  }
})

test('dev mailer still records the outbox for local flows', async () => {
  const mailer = createDevMailer()
  const origLog = console.log
  console.log = () => {}
  try {
    await mailer.sendVerification('t@example.com', '222222')
  } finally {
    console.log = origLog
  }
  assert.equal(mailer.outbox[0].code, '222222')
})

test('register surfaces a mail failure as 502, account recoverable by resend', async () => {
  let failMail = true
  const sent = []
  const mailer = {
    kind: 'brevo',
    async sendVerification(email, code) {
      if (failMail) throw new Error('Email could not be sent. Try again in a moment.')
      sent.push({ email, code })
    },
    async sendNotice() {},
  }
  const app = createApp({ store: createStore(), mailer, config: { rpID: 'localhost', origins: ['http://localhost:8787'] } })
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)) })
  const base = `http://localhost:${server.address().port}`
  const post = async (path, body) => {
    const res = await fetch(`${base}${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
    return { status: res.status, data: await res.json().catch(() => ({})) }
  }
  try {
    const reg = await post('/api/v1/auth/register', { email: 'tester@example.com', password: 'correct horse battery' })
    assert.equal(reg.status, 502)
    assert.equal(reg.data.error.code, 'EMAIL_SEND_FAILED')
    failMail = false
    const resend = await post('/api/v1/auth/verify-email/resend', { email: 'tester@example.com' })
    assert.equal(resend.status, 200)
    assert.equal(sent.length, 1)
    const verify = await post('/api/v1/auth/verify-email', { email: 'tester@example.com', code: sent[0].code })
    assert.equal(verify.status, 200)
    assert.equal(verify.data.emailVerified, true)
  } finally {
    server.close()
  }
})
