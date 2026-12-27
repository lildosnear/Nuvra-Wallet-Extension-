import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fallbackNameFromEmail, greetingName } from '../src/wallet/displayName.js'

test('fallback derives a friendly name from the email prefix', () => {
  assert.equal(fallbackNameFromEmail('uzordesmond400@gmail.com'), 'Uzordesmond')
  assert.equal(fallbackNameFromEmail('daniel.james@gmail.com'), 'Daniel James')
  assert.equal(fallbackNameFromEmail('mary_ann-99@example.com'), 'Mary Ann')
  assert.equal(fallbackNameFromEmail('400@gmail.com'), 'there')
  assert.equal(fallbackNameFromEmail(''), 'there')
  assert.equal(fallbackNameFromEmail(null), 'there')
})

test('greeting prefers the chosen display name, else the fallback', () => {
  assert.equal(greetingName({ displayName: 'Desmond', email: 'uzordesmond400@gmail.com' }), 'Desmond')
  assert.equal(greetingName({ displayName: '  ', email: 'daniel.james@gmail.com' }), 'Daniel James')
  assert.equal(greetingName({ displayName: null, email: 'ada@example.com' }), 'Ada')
  assert.equal(greetingName(null), 'there')
})
