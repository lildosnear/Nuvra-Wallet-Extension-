// Store selection and the local dev store.
//
// DATABASE_URL set means PostgreSQL (pgStore.js): Render runs
// the backend, Neon holds the data, and accounts survive
// restarts and spin-downs. Without it, behaviour is exactly
// what local development has always had: in-memory tables with
// optional JSON file persistence via NUVRA_STORE_FILE.
//
// Both stores expose the same async interface (insert, find,
// filter, update, remove, audit) with the same semantics, so
// app.js awaits every call and cannot tell them apart. The
// table shapes mirror the backend spec (users, passkeys,
// sessions, wallets, verification codes, audit logs).
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createPgStoreFromUrl } from './pgStore.js'

const TABLES = ['users', 'passkeys', 'sessions', 'wallets', 'codes', 'audit']

export function createStore(file = null) {
  const data = Object.fromEntries(TABLES.map((t) => [t, []]))
  if (file && existsSync(file)) {
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    for (const t of TABLES) if (Array.isArray(parsed[t])) data[t] = parsed[t]
  }
  const save = () => { if (file) writeFileSync(file, JSON.stringify(data, null, 2)) }
  return {
    kind: file ? 'file' : 'memory',
    data,
    save,
    async init() {},
    async insert(table, row) { data[table].push(structuredClone(row)); save(); return structuredClone(row) },
    async find(table, pred) {
      const row = data[table].find(pred)
      return row ? structuredClone(row) : null
    },
    async filter(table, pred) { return data[table].filter(pred).map((r) => structuredClone(r)) },
    async update(table, pred, patch) {
      const row = data[table].find(pred)
      if (!row) return null
      Object.assign(row, structuredClone(patch))
      save()
      return structuredClone(row)
    },
    async remove(table, pred) {
      data[table] = data[table].filter((r) => !pred(structuredClone(r)))
      save()
    },
    async audit(event, details = {}) {
      const row = { at: new Date().toISOString(), event, ...details }
      data.audit.push(row)
      save()
      return structuredClone(row)
    },
    async close() {},
  }
}

// Env-selected store for server.js. Postgres wins when
// DATABASE_URL is present; the file store is the local path.
export function createStoreFromEnv(env = process.env) {
  if (env.DATABASE_URL) return createPgStoreFromUrl(env.DATABASE_URL)
  return createStore(env.NUVRA_STORE_FILE || null)
}
