// Mailer interface: sendVerification(email, code) and
// sendNotice(email, subject, body). Two transports behind it:
//
// - Dev: records messages in an outbox and logs them. Local
//   development only; codes never leave the machine.
// - Brevo: real transactional email via
//   POST https://api.brevo.com/v3/smtp/email with an api-key
//   header. Selected only when BREVO_API_KEY and MAIL_FROM are
//   both set, so local dev keeps the dev transport untouched.
//
// The sender is configuration only. Today MAIL_FROM is a
// verified personal address on Brevo's free plan; when the
// nuvra.io domain exists, verify it in Brevo, set
// MAIL_FROM=hello@nuvra.io, restart, done. No code change.
//
// Secrets: the API key comes from the host environment, never
// the repo, and is never logged. Verification codes are never
// logged when the real transport is active.

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email'
// Must match CODE_MS in app.js (10 minutes).
const CODE_TTL_MINUTES = 10

export function createDevMailer() {
  const outbox = []
  return {
    kind: 'dev',
    outbox,
    async sendVerification(email, code) {
      outbox.push({ email, code, at: new Date().toISOString() })
      console.log(`[mailer:dev] verification code for ${email}: ${code}`)
    },
    async sendNotice(email, subject, body) {
      outbox.push({ email, subject, body, at: new Date().toISOString() })
      console.log(`[mailer:dev] notice for ${email}: ${subject}`)
    },
  }
}

export function createBrevoMailer({ apiKey, from, fromName = 'Nuvra', fetchImpl = fetch }) {
  async function send(email, subject, textContent) {
    let res
    try {
      res = await fetchImpl(BREVO_URL, {
        method: 'POST',
        headers: {
          'api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          sender: { name: fromName, email: from },
          to: [{ email }],
          subject,
          textContent,
        }),
        signal: AbortSignal.timeout(10_000),
      })
    } catch (e) {
      // Network failure or timeout. Log the kind only: never the
      // code, the key, or the request body.
      console.error(`[mailer:brevo] send to ${email} failed before a response: ${e.name}`)
      throw new Error('Email could not be sent. Try again in a moment.')
    }
    if (!res.ok) {
      // Brevo rejected it: unverified sender, bad key, quota.
      // Status is safe to log; the response body is not needed
      // and the code must never reach the logs.
      console.error(`[mailer:brevo] Brevo rejected send to ${email}: HTTP ${res.status}`)
      throw new Error('Email could not be sent. Try again in a moment.')
    }
  }
  return {
    kind: 'brevo',
    async sendVerification(email, code) {
      await send(
        email,
        'Your Nuvra verification code',
        [
          `Your Nuvra verification code is ${code}.`,
          '',
          `It expires in ${CODE_TTL_MINUTES} minutes. Enter it in the app to continue.`,
          '',
          'If you did not ask for this code, ignore this email. Nobody at Nuvra will ever ask you for it.',
        ].join('\n'),
      )
    },
    async sendNotice(email, subject, body) {
      await send(email, subject, body)
    },
  }
}

// Env-selected transport. Both variables must be present for
// real email; a half configured host falls back to dev and says
// so loudly, rather than silently eating tester codes.
export function createMailer(env = process.env) {
  const apiKey = env.BREVO_API_KEY
  const from = env.MAIL_FROM
  if (apiKey && from) {
    return createBrevoMailer({ apiKey, from, fromName: env.MAIL_FROM_NAME || 'Nuvra' })
  }
  if (apiKey || from) {
    console.warn('[mailer] BREVO_API_KEY and MAIL_FROM must both be set for real email; using the dev mailer, codes will only appear in this log.')
  }
  return createDevMailer()
}
