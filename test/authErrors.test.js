import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerFailure, loginFailure, isNetworkError } from '../src/wallet/authErrors.js'

test('mail failure at register routes to the code screen resend', () => {
  const f = registerFailure({ code: 'EMAIL_SEND_FAILED', status: 502, message: 'raw server text' })
  assert.equal(f.action, 'code')
  assert.match(f.error, /account was created/)
  assert.match(f.error, /Send the code again/)
})

test('duplicate verified account routes to login', () => {
  const f = registerFailure({ code: 'EMAIL_TAKEN', status: 409 })
  assert.equal(f.action, 'login')
  assert.match(f.error, /Log in instead/)
})

test('dropped request at register explains the wake and retry', () => {
  const f = registerFailure(new TypeError('Failed to fetch'))
  assert.equal(f.action, null)
  assert.match(f.error, /waking up/)
  assert.match(f.error, /keep this popup open/)
})

test('unverified login routes to a fresh code', () => {
  const f = loginFailure({ code: 'EMAIL_UNVERIFIED', status: 403 })
  assert.equal(f.action, 'verify')
  assert.match(f.error, /new code/)
})

test('wrong password keeps the server message, no route', () => {
  const f = loginFailure({ code: 'BAD_CREDENTIALS', status: 401, message: 'That email and password do not match.' })
  assert.equal(f.action, null)
  assert.equal(f.error, 'That email and password do not match.')
})

test('network error detection', () => {
  assert.equal(isNetworkError(new TypeError('Failed to fetch')), true)
  assert.equal(isNetworkError({ status: 502 }), false)
  assert.equal(isNetworkError({ code: 'EMAIL_TAKEN' }), false)
})
