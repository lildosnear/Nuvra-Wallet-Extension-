import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveRpId } from '../src/wallet/rpId.js'

test('extension id wins inside the extension', () => {
  assert.equal(resolveRpId({ extensionId: 'abcdefghijklmnopabcdefghijklmnop', hostname: 'example.com' }),
    'abcdefghijklmnopabcdefghijklmnop')
})

test('web build falls back to the site hostname', () => {
  assert.equal(resolveRpId({ extensionId: undefined, hostname: 'nuvra-wallet-app.onrender.com' }),
    'nuvra-wallet-app.onrender.com')
  assert.equal(resolveRpId({ hostname: 'localhost' }), 'localhost')
})

test('no extension and no hostname means no RP id', () => {
  assert.equal(resolveRpId({}), undefined)
  assert.equal(resolveRpId(), undefined)
})
