import { createApp } from './app.js'
import { createStore } from './store.js'
import { createDevMailer } from './mailer.js'

const port = Number(process.env.PORT || 8787)
const store = createStore(process.env.NUVRA_STORE_FILE || null)
const mailer = createDevMailer()
const app = createApp({
  store,
  mailer,
  config: {
    // Passkey RP ids this server accepts: the published extension
    // id in production. NUVRA_RP_IDS is a comma separated list.
    rpIDs: (process.env.NUVRA_RP_IDS || process.env.NUVRA_RP_ID || 'localhost').split(','),
    origins: (process.env.NUVRA_ORIGINS || 'http://localhost:8787').split(','),
    // Local development only: accept any unpacked extension id.
    devAnyExtension: process.env.NUVRA_DEV_ANY_EXTENSION === '1',
  },
})

app.listen(port, () => {
  console.log(`nuvra-backend listening on http://localhost:${port}`)
})
