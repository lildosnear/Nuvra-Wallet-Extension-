import { createApp } from './app.js'
import { createStoreFromEnv } from './store.js'
import { createMailer } from './mailer.js'

// Render (and most hosts) inject PORT; 8787 is the local dev
// default. Bind all interfaces so the host can route to us.
const port = Number(process.env.PORT || 8787)
// DATABASE_URL set means Postgres (Neon); otherwise the local
// file or in-memory store, unchanged for development.
const store = createStoreFromEnv()
// Real email when BREVO_API_KEY and MAIL_FROM are set in the
// host environment; dev mailer (codes in this log) otherwise.
const mailer = createMailer()
const app = createApp({
  store,
  mailer,
  config: {
    // Passkey RP ids this server accepts, comma separated:
    // the published extension id in production, plus the
    // hosted web build's hostname for the tester round, for
    // example NUVRA_RP_IDS=nuvra-wallet-app.onrender.com
    rpIDs: (process.env.NUVRA_RP_IDS || process.env.NUVRA_RP_ID || 'localhost')
      .split(',').map((s) => s.trim()).filter(Boolean),
    // Web origins allowed by CORS and passkey verification,
    // comma separated, for example
    // NUVRA_ORIGINS=https://nuvra-wallet-app.onrender.com
    origins: (process.env.NUVRA_ORIGINS || 'http://localhost:8787')
      .split(',').map((s) => s.trim()).filter(Boolean),
    // Tester round only: accept any unpacked extension id until
    // the testers' ids are known and pinned in NUVRA_RP_IDS.
    devAnyExtension: process.env.NUVRA_DEV_ANY_EXTENSION === '1',
  },
})

// Create tables if needed before accepting traffic. If the
// database is unreachable, fail loudly at boot: the host
// restarts us and the log says why, instead of every request
// failing one by one.
try {
  await store.init()
} catch (err) {
  console.error(`nuvra-backend could not reach its store (${store.kind}): ${err.message}`)
  process.exit(1)
}

app.listen(port, '0.0.0.0', () => {
  console.log(`nuvra-backend listening on port ${port} (store: ${store.kind}, mailer: ${mailer.kind})`)
})
