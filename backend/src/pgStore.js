// PostgreSQL store (Neon in the tester round, any Postgres
// later). Same interface and semantics as the file store in
// store.js, so app.js cannot tell them apart.
//
// Rows are stored whole as JSONB in one table per entity. The
// app's predicates run in JS over the table's rows exactly as
// they do over the in-memory arrays; at tester scale (and far
// beyond) these tables hold accounts, shares and sessions, not
// traffic. Every mutation is written through before the call
// returns, so a restart or a Render spin-down loses nothing
// that was acknowledged. Returned rows are fresh parses, never
// aliases into stored state, so in-place mutation by a caller
// cannot silently change what is persisted: only insert,
// update, remove and audit write.
import pg from 'pg'

export const PG_TABLES = ['users', 'passkeys', 'sessions', 'wallets', 'codes', 'audit']

const tableName = (table) => {
  if (!PG_TABLES.includes(table)) throw new Error(`Unknown store table: ${table}`)
  return `nuvra_${table}`
}

// Neon requires TLS; a local Postgres usually has none. Decide
// from the URL the host gave us, never guess a credential.
export function poolConfigFor(databaseUrl) {
  let ssl = false
  try {
    const url = new URL(databaseUrl)
    const mode = url.searchParams.get('sslmode')
    if (mode && mode !== 'disable') ssl = { rejectUnauthorized: true }
    else if (/\.neon\.tech$/i.test(url.hostname)) ssl = { rejectUnauthorized: true }
  } catch { /* let pg surface a malformed URL at connect time */ }
  return {
    connectionString: databaseUrl,
    // Small pool: Render free is one small instance and Neon
    // free compute is shared. Idle clients close quickly so
    // Neon can scale to zero between tester sessions.
    max: 3,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 15_000,
    allowExitOnIdle: true,
    ssl,
  }
}

export function createPgStore(pool) {
  const rowsOf = async (table) => {
    const { rows } = await pool.query(
      `SELECT data FROM ${tableName(table)} ORDER BY seq ASC`,
    )
    return rows.map((r) => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data))
  }

  return {
    kind: 'postgres',

    // Idempotent: safe on every boot, no migration framework.
    async init() {
      for (const table of PG_TABLES) {
        if (table === 'audit') {
          await pool.query(
            `CREATE TABLE IF NOT EXISTS ${tableName(table)} (
               seq BIGSERIAL PRIMARY KEY,
               data JSONB NOT NULL
             )`,
          )
        } else {
          await pool.query(
            `CREATE TABLE IF NOT EXISTS ${tableName(table)} (
               seq BIGSERIAL,
               id TEXT PRIMARY KEY,
               data JSONB NOT NULL
             )`,
          )
        }
      }
    },

    async insert(table, row) {
      if (table === 'audit') {
        await pool.query(
          `INSERT INTO ${tableName(table)} (data) VALUES ($1::jsonb)`,
          [JSON.stringify(row)],
        )
      } else {
        await pool.query(
          `INSERT INTO ${tableName(table)} (id, data) VALUES ($1, $2::jsonb)
           ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`,
          [row.id, JSON.stringify(row)],
        )
      }
      return structuredClone(row)
    },

    async find(table, pred) {
      const rows = await rowsOf(table)
      return rows.find(pred) || null
    },

    async filter(table, pred) {
      const rows = await rowsOf(table)
      return rows.filter(pred)
    },

    async update(table, pred, patch) {
      const rows = await rowsOf(table)
      const row = rows.find(pred)
      if (!row) return null
      const merged = { ...row, ...patch }
      await pool.query(
        `UPDATE ${tableName(table)} SET data = $2::jsonb WHERE id = $1`,
        [row.id, JSON.stringify(merged)],
      )
      return merged
    },

    async remove(table, pred) {
      const rows = await rowsOf(table)
      const ids = rows.filter(pred).map((r) => r.id)
      if (!ids.length) return
      await pool.query(
        `DELETE FROM ${tableName(table)} WHERE id = ANY($1::text[])`,
        [ids],
      )
    },

    async audit(event, details = {}) {
      const row = { at: new Date().toISOString(), event, ...details }
      await pool.query(
        `INSERT INTO ${tableName('audit')} (data) VALUES ($1::jsonb)`,
        [JSON.stringify(row)],
      )
      return row
    },

    async close() { await pool.end() },
  }
}

export function createPgStoreFromUrl(databaseUrl) {
  return createPgStore(new pg.Pool(poolConfigFor(databaseUrl)))
}
