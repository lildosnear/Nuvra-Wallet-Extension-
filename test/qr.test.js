import { test } from 'node:test'
import assert from 'node:assert/strict'
import { qrMatrix } from '../src/wallet/qr.js'

const EVM = '0x742d35Cc6634C0532925a3b844Bc454e4438f44e'
const TAPROOT = 'tb1pvzyqx37q02veshf6q4sk24q8ne4xc88r26j0lmgmwma4xjhnja3spz5wct'

test('qr matrix is square, sized to the address, deterministic', () => {
  const a = qrMatrix(EVM)
  assert.equal(a.length, a[0].length)
  assert.ok(a.length >= 21 && (a.length - 17) % 4 === 0)
  assert.deepEqual(qrMatrix(EVM), a)
  // A longer address needs a bigger code.
  assert.ok(qrMatrix(TAPROOT).length > a.length)
})

test('different addresses give different codes', () => {
  const other = '0x0000000000000000000000000000000000000001'
  assert.notDeepEqual(qrMatrix(other), qrMatrix(EVM))
})

test('finder patterns sit in the three corners', () => {
  const m = qrMatrix(EVM)
  const n = m.length
  for (const [r0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    assert.equal(m[r0][c0], true)
    assert.equal(m[r0 + 3][c0 + 3], true)
    assert.equal(m[r0 + 1][c0 + 1], false)
  }
})
