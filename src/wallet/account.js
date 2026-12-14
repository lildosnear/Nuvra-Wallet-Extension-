// ═══════════════════════════════════════════════════════════════════
//   Account session and passkey ceremonies.
//
//   Holds the backend session tokens on this device and runs the
//   WebAuthn ceremonies. The passkey's RP id is this extension's
//   own id, which Chrome accepts from an extension page; the
//   backend only honours RP ids on its allowlist. The biometric
//   check (face, fingerprint, device PIN) happens on the device
//   and never reaches Nuvra: the server sees a signature only.
// ═══════════════════════════════════════════════════════════════════
import { startRegistration, startAuthentication } from '@simplewebauthn/browser'
import { createApi, DEFAULT_API_URL } from './vault2.js'
import { storage } from './vault.js'

const ACCOUNT_KEY = 'nuvra:account:v1'
const API_URL_KEY = 'nuvra:apiUrl'

// The API base URL can be pointed at a staging backend without a
// rebuild by setting the nuvra:apiUrl storage key.
export async function getApi() {
  const override = await storage.get(API_URL_KEY)
  return createApi(override || DEFAULT_API_URL)
}

export async function saveAccount(account) {
  await storage.set(ACCOUNT_KEY, account)
}

export async function loadAccount() {
  return (await storage.get(ACCOUNT_KEY)) || null
}

export function extensionRpId() {
  try {
    return chrome.runtime.id
  } catch {
    return undefined
  }
}

export async function registerPasskey(tokens) {
  const api = await getApi()
  const options = await api.passkeyRegisterOptions(tokens.accessToken, extensionRpId())
  const response = await startRegistration({ optionsJSON: options })
  return api.passkeyRegisterVerify(tokens.accessToken, response)
}

export async function passkeyStepUp(tokens) {
  const api = await getApi()
  const options = await api.passkeyStepUpOptions(tokens.accessToken, extensionRpId())
  const response = await startAuthentication({ optionsJSON: options })
  return api.passkeyStepUpVerify(tokens.accessToken, response)
}
