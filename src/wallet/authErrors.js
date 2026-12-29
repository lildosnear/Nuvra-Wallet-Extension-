// Turning backend auth failures into a clear next step for the
// person holding the popup. The hosted backend sleeps between
// uses, so a slow or dropped first request is expected behaviour,
// not a dead end: every message here says what to do next.

export function isNetworkError(e) {
  // fetch rejects with a TypeError when the request never lands:
  // server still waking, connection dropped, popup host offline.
  return !e || (!e.code && !e.status)
}

// Register failed. Returns { error, action } where action is
// 'login' (account exists and is verified), 'code' (account
// exists, go to the code screen and resend), or null (retry here).
export function registerFailure(e) {
  if (e && e.code === 'EMAIL_SEND_FAILED') {
    return {
      action: 'code',
      error: 'Your account was created, but the verification email could not be sent. Tap "Send the code again" below.',
    }
  }
  if (e && e.code === 'EMAIL_TAKEN') {
    return {
      action: 'login',
      error: 'An account with this email already exists. Log in instead.',
    }
  }
  if (isNetworkError(e)) {
    return {
      action: null,
      error: 'The server did not answer. It may still be waking up. Wait a few seconds, keep this popup open, and tap Create Account again.',
    }
  }
  return { action: null, error: (e && e.message) || 'The account could not be created. Try again.' }
}

// Login failed. action 'verify' means the account exists but the
// email was never verified: route to the code screen with a
// fresh code instead of leaving the person stuck.
export function loginFailure(e) {
  if (e && e.code === 'EMAIL_UNVERIFIED') {
    return {
      action: 'verify',
      error: 'This account still needs its email verified. We can send a new code now.',
    }
  }
  if (isNetworkError(e)) {
    return {
      action: null,
      error: 'The server did not answer. It may still be waking up. Wait a few seconds, keep this popup open, and tap Login again.',
    }
  }
  return { action: null, error: (e && e.message) || 'That email or password is not correct.' }
}
