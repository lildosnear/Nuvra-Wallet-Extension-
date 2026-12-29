// ═══════════════════════════════════════════════════════════════════
//   Account session and passkey ceremonies.
//
//   Holds the backend session tokens on this device and runs the
//   WebAuthn ceremonies. The passkey's RP id is this extension's
//   own id inside the extension, and the site hostname in the
//   hosted web build; the backend only honours RP ids on its
//   allowlist. The biometric
//   check (face, fingerprint, device PIN) happens on the device
//   and never reaches Nuvra: the server sees a signature only.
// ═══════════════════════════════════════════════════════════════════
import { startRegistration, startAuthentication } from '@simplewebauthn/browser'
import { createApi, DEFAULT_API_URL } from './vault2.js'
import { storage } from './vault.js'
import { resolveRpId } from './rpId.js'

const ACCOUNT_KEY = 'nuvra:account:v1'
const API_URL_KEY = 'nuvra:apiUrl'

// The API base URL can be pointed at a staging backend without a
// rebuild by setting the nuvra:apiUrl storage key.
export async function getApi() {
  const override = await storage.get(API_URL_KEY)
  return createApi(override || DEFAULT_API_URL)
}

// The hosted backend sleeps between uses and can take the best
// part of a minute to wake. Fire a silent health ping as soon as
// an auth screen opens so the wake overlaps with typing instead
// of the submit. Failure is fine: the real request will surface
// any real problem with copy that explains the wait.
let prewarmInFlight = null
export function prewarmBackend() {
  if (prewarmInFlight) return prewarmInFlight
  prewarmInFlight = getApi()
    .then((api) => api.health())
    .catch(() => {})
    .finally(() => { prewarmInFlight = null })
  return prewarmInFlight
}

export async function saveAccount(account) {
  await storage.set(ACCOUNT_KEY, account)
}

export async function loadAccount() {
  return (await storage.get(ACCOUNT_KEY)) || null
}

export function passkeyRpId() {
  let extensionId
  try { extensionId = chrome.runtime.id } catch { /* web build: no extension */ }
  const hostname = typeof window !== 'undefined' ? window.location.hostname : undefined
  return resolveRpId({ extensionId, hostname })
}

export async function registerPasskey(tokens) {
  const api = await getApi()
  const options = await api.passkeyRegisterOptions(tokens.accessToken, passkeyRpId())
  const response = await startRegistration({ optionsJSON: options })
  return api.passkeyRegisterVerify(tokens.accessToken, response)
}

export async function passkeyStepUp(tokens) {
  const api = await getApi()
  const options = await api.passkeyStepUpOptions(tokens.accessToken, passkeyRpId())
  const response = await startAuthentication({ optionsJSON: options })
  return api.passkeyStepUpVerify(tokens.accessToken, response)
}

// Run an authenticated call, refreshing the session once when the
// short lived access token has expired, and persist any new
// tokens and profile fields back to the saved account.
async function withFreshSession(fn) {
  const account = await loadAccount()
  if (!account || !account.accessToken) throw new Error('Log in again to change your name.')
  const api = await getApi()
  try {
    return { account, result: await fn(api, account.accessToken) }
  } catch (e) {
    if (e.status !== 401 || !account.refreshToken) throw e
    const tokens = await api.refresh(account.refreshToken)
    const next = {
      ...account,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      displayName: tokens.displayName !== undefined ? tokens.displayName : account.displayName,
    }
    await saveAccount(next)
    return { account: next, result: await fn(api, next.accessToken) }
  }
}

export async function syncProfile() {
  const { account, result } = await withFreshSession((api, token) => api.getProfile(token))
  const next = { ...account, email: result.email || account.email, displayName: result.displayName || null }
  await saveAccount(next)
  return next
}

export async function updateDisplayName(displayName) {
  const { account, result } = await withFreshSession((api, token) => api.setDisplayName(token, displayName))
  const next = { ...account, displayName: result.displayName }
  await saveAccount(next)
  return next
}
