// Passkey RP id resolution, shared by the extension and the
// hosted web build. Inside the extension the RP id is the
// extension id, which Chrome accepts from an extension page.
// On the web it is the site hostname, the standard WebAuthn
// rule, so a passkey created on the hosted tester site is
// bound to that domain and not to the extension.
export function resolveRpId({ extensionId, hostname } = {}) {
  if (extensionId) return extensionId
  if (hostname) return hostname
  return undefined
}
