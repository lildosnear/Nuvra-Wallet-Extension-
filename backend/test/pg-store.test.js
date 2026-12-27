// Postgres store adapter tests against a fake pg pool that
// pattern-matches the exact SQL the adapter issues and keeps
// rows in memory. This proves the adapter's behaviour and
// statement shapes; live Neon proof happens once Desmond's
// account exists (see the Render + Neon setup note).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPgStore, poolConfigFor, PG_TABLES } from '../src/pgStore.js'
import { createStoreFromEnv } from '../src/store.js'

function fakePool() {
  const tables = new Map() // name -> [{seq, id, data}]
  const statements = []
  let seq = 0
  return {
    statements,
    tables,
    async query(sql, params = []) {
      const text = sql.replace(/\s+/g, ' ').trim()
      statements.push(text)
      let m
      if ((m = text.match(/^CREATE TABLE IF NOT EXISTS (nuvra_\w+)/))) {
        if (!tables.has(m[1])) tables.set(m[1], [])
        return { rows: [] }
      }
      if ((m = text.match(/^INSERT INTO (nuvra_\w+) \(id, data\)/))) {
        const rows = tables.get(m[1])
        const existing = rows.find((r) => r.id === params[0])
        if (existing) existing.data = params[1]
        else rows.push({ seq: ++seq, id: params[0], data: params[1] })
        return { rows: [] }
      }
      if ((m = text.match(/^INSERT INTO (nuvra_audit) \(data\)/))) {
        tables.get(m[1]).push({ seq: ++seq, id: null, data: params[0] })
        return { rows: [] }
      }
      if ((m = text.match(/^SELECT data FROM (nuvra_\w+) ORDER BY seq ASC/))) {
        return { rows: [...tables.get(m[1])].sort((a, b) => a.seq - b.seq).map((r) => ({ data: r.data })) }
      }
      if ((m = text.match(/^UPDATE (nuvra_\w+) SET data = \$2::jsonb WHERE id = \$1/))) {
        const row = tables.get(m[1]).find((r) => r.id === params[0])
        if (row) row.data = params[1]
        return { rows: [] }
      }
      if ((m = text.match(/^DELETE FROM (nuvra_\w+) WHERE id = ANY/))) {
        tables.set(m[1], tables.get(m[1]).filter((r) => !params[0].includes(r.id)))
        return { rows: [] }
      }
      throw new Error(`fake pool does not know this SQL: ${text}`)
    },
    async end() {},
  }
}

test('schema init creates every table idempotently', async () => {
  const pool = fakePool()
  const store = createPgStore(pool)
  await store.init()
  await store.init() // second boot must be a no-op, not an error
  for (const table of PG_TABLES) {
    assert.ok(pool.tables.has(`nuvra_${table}`), `missing nuvra_${table}`)
  }
  assert.ok(pool.statements.every((s) => s.startsWith('CREATE TABLE IF NOT EXISTS')))
})

test('insert, find and filter round-trip rows in insertion order', async () => {
  const store = createPgStore(fakePool())
  await store.init()
  await store.insert('users', { id: 'u1', email: 'a@example.com', emailVerified: false })
  await store.insert('users', { id: 'u2', email: 'b@example.com', emailVerified: true })
  await store.insert('wallets', { id: 'w1', userId: 'u1', accountShare: 'A', nuvraShare: 'B', addresses: { evm: '0x1' } })

  const found = await store.find('users', (u) => u.email === 'b@example.com')
  assert.equal(found.id, 'u2')
  assert.equal(await store.find('users', (u) => u.email === 'no@example.com'), null)
  const all = await store.filter('users', () => true)
  assert.deepEqual(all.map((u) => u.id), ['u1', 'u2'])
  const wallet = await store.find('wallets', (w) => w.userId === 'u1')
  assert.equal(wallet.addresses.evm, '0x1')
})

test('update persists the merged row; missing row returns null', async () => {
  const store = createPgStore(fakePool())
  await store.init()
  await store.insert('codes', { id: 'c1', userId: 'u1', purpose: 'gate', attempts: 0 })
  const updated = await store.update('codes', (c) => c.id === 'c1', { attempts: 1 })
  assert.equal(updated.attempts, 1)
  assert.equal((await store.find('codes', (c) => c.id === 'c1')).attempts, 1)
  assert.equal(await store.update('codes', (c) => c.id === 'nope', { attempts: 9 }), null)
})

test('remove deletes only matching rows', async () => {
  const store = createPgStore(fakePool())
  await store.init()
  await store.insert('sessions', { id: 's1', userId: 'u1' })
  await store.insert('sessions', { id: 's2', userId: 'u1' })
  await store.insert('sessions', { id: 's3', userId: 'u2' })
  await store.remove('sessions', (s) => s.userId === 'u1')
  const left = await store.filter('sessions', () => true)
  assert.deepEqual(left.map((s) => s.id), ['s3'])
  await store.remove('sessions', (s) => s.userId === 'nobody') // no-op, no error
})

test('audit rows append with timestamp and details', async () => {
  const store = createPgStore(fakePool())
  await store.init()
  await store.audit('USER_REGISTERED', { userId: 'u1' })
  await store.audit('SHARE_B_RELEASE_DENIED', { userId: 'u1', missing: ['email'] })
  const rows = await store.filter('audit', () => true)
  assert.deepEqual(rows.map((r) => r.event), ['USER_REGISTERED', 'SHARE_B_RELEASE_DENIED'])
  assert.equal(rows[1].missing[0], 'email')
  assert.ok(rows[0].at)
})

test('returned rows are snapshots: caller mutation never persists', async () => {
  const store = createPgStore(fakePool())
  await store.init()
  const inserted = await store.insert('users', { id: 'u1', email: 'a@example.com', currentChallenge: null })
  inserted.currentChallenge = 'hacked'
  const found = await store.find('users', (u) => u.id === 'u1')
  found.email = 'hacked@example.com'
  const again = await store.find('users', (u) => u.id === 'u1')
  assert.equal(again.email, 'a@example.com')
  assert.equal(again.currentChallenge, null)
})

test('re-inserting an id replaces the row instead of duplicating it', async () => {
  const store = createPgStore(fakePool())
  await store.init()
  await store.insert('wallets', { id: 'w1', userId: 'u1', shareVersion: 1 })
  await store.insert('wallets', { id: 'w1', userId: 'u1', shareVersion: 2 })
  const rows = await store.filter('wallets', () => true)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].shareVersion, 2)
})

test('env selection: DATABASE_URL means postgres, otherwise local store', async () => {
  const pg = createStoreFromEnv({ DATABASE_URL: 'postgres://u:p@ep-x.neon.tech/db?sslmode=require' })
  assert.equal(pg.kind, 'postgres')
  await pg.close()
  assert.equal(createStoreFromEnv({}).kind, 'memory')
  assert.equal(createStoreFromEnv({ NUVRA_STORE_FILE: '/tmp/nuvra-test-store.json' }).kind, 'file')
})

test('pool config: Neon gets TLS and a small idle-closing pool', () => {
  const neon = poolConfigFor('postgres://u:p@ep-cool-123.eu-central-1.aws.neon.tech/neondb?sslmode=require')
  assert.deepEqual(neon.ssl, { rejectUnauthorized: true })
  assert.equal(neon.max, 3)
  assert.ok(neon.idleTimeoutMillis <= 30_000)
  const neonNoMode = poolConfigFor('postgres://u:p@ep-cool-123.neon.tech/neondb')
  assert.deepEqual(neonNoMode.ssl, { rejectUnauthorized: true })
  const local = poolConfigFor('postgres://u:p@localhost:5432/nuvra')
  assert.equal(local.ssl, false)
})
