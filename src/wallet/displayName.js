// Friendly greeting name: the user's chosen display name when
// set, otherwise a readable name derived from the email prefix
// so Settings never greets a tester with a placeholder or a raw
// email address.
export function fallbackNameFromEmail(email) {
  const prefix = String(email || '').split('@')[0] || ''
  const cleaned = prefix
    .replace(/[._\-+]+/g, ' ')
    .replace(/\d+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) return 'there'
  return cleaned
    .split(' ')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
}

export function greetingName(account) {
  const chosen = account && typeof account.displayName === 'string'
    ? account.displayName.trim()
    : ''
  if (chosen) return chosen
  return fallbackNameFromEmail(account ? account.email : '')
}
