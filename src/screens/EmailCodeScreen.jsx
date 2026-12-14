import React, { useState } from 'react'

/* Email verification code entry. Same visual language as the
   signup and login screens. Used twice: verifying the email at
   account creation, and the email proof in the recovery gate. */
export default function EmailCodeScreen({ email, title, subtitle, onVerify, onResend }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [resent, setResent] = useState(false)
  const [focused, setFocused] = useState(false)

  const valid = /^\d{6}$/.test(code)

  const attempt = async () => {
    if (!valid || busy) return
    setBusy(true); setError('')
    const res = await onVerify(code)
    setBusy(false)
    if (!res || !res.ok) setError((res && res.error) || 'That code is not correct.')
  }

  const resend = async () => {
    if (!onResend || busy) return
    setError(''); setResent(false)
    try {
      await onResend()
      setResent(true)
    } catch {
      setError('The code could not be sent again. Check the connection and try once more.')
    }
  }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: '#101010', overflow: 'hidden' }}>
      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center',
        paddingTop: 24, paddingBottom: 20, flexShrink: 0, gap: 5 }}>
        <img src="/logo_nv_orange.png" alt="NV" style={{ height: 36, objectFit: 'contain' }} />
        <img src="/onboarding/nuvra_wordmark.png" alt="NUVRA" style={{ height: 16, objectFit: 'contain' }} />
      </div>

      <div style={{ flex: 1, overflowY: 'auto', scrollbarWidth: 'none', padding: '0 22px' }}>
        <div style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 20, fontWeight: 700, color: '#fff', marginBottom: 10 }}>
          {title || 'Verify your email'}
        </div>
        <div style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 13, lineHeight: 1.55,
          color: 'rgba(255,255,255,0.55)', marginBottom: 22 }}>
          {subtitle || `We sent a 6 digit code to ${email}. Enter it here to continue.`}
        </div>

        <label style={{ fontSize: 12, fontWeight: 500, color: 'rgba(255,255,255,0.55)',
          marginBottom: 6, display: 'block', fontFamily: 'DM Sans,sans-serif' }}>
          Verification Code
        </label>
        <input
          style={{
            width: '100%', height: 56, boxSizing: 'border-box',
            background: focused ? 'rgba(236,100,29,0.07)' : 'rgba(255,255,255,0.06)',
            border: `1px solid ${focused ? '#EC641D' : 'rgba(255,255,255,0.09)'}`,
            borderRadius: 14, color: '#fff', outline: 'none',
            fontFamily: 'DM Sans,sans-serif', fontSize: 22, fontWeight: 600,
            letterSpacing: 10, textAlign: 'center', paddingLeft: 10,
            transition: 'border-color 0.2s, background 0.2s',
          }}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="000000"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />

        {error && (
          <div style={{ marginTop: 14, fontSize: 12.5, lineHeight: 1.5, color: '#FF8A5C',
            fontFamily: 'DM Sans,sans-serif' }}>{error}</div>
        )}
        {resent && !error && (
          <div style={{ marginTop: 14, fontSize: 12.5, lineHeight: 1.5, color: '#1FD090',
            fontFamily: 'DM Sans,sans-serif' }}>A new code is on its way to {email}.</div>
        )}
      </div>

      <div style={{ padding: '16px 22px 32px', flexShrink: 0 }}>
        <button
          onClick={attempt}
          disabled={!valid || busy}
          style={{
            width: '100%', height: 54, borderRadius: 30,
            background: valid ? 'linear-gradient(135deg,#F0834A,#EC641D)' : '#5E280C',
            border: 'none', color: valid ? '#fff' : 'rgba(0,0,0,0.55)',
            fontFamily: 'DM Sans,sans-serif', fontSize: 15, fontWeight: 700,
            cursor: valid ? 'pointer' : 'default', marginBottom: 12,
            transition: 'all 0.2s',
            boxShadow: valid ? '0 8px 24px rgba(236,100,29,0.35)' : 'none',
          }}
        >
          {busy ? 'Checking…' : 'Verify'}
        </button>

        <div onClick={resend}
          style={{ textAlign: 'center', fontSize: 13, color: '#EC641D',
            fontFamily: 'DM Sans,sans-serif', cursor: 'pointer', marginBottom: 14 }}>
          Send the code again
        </div>

        <div style={{ textAlign: 'center', fontSize: 11, color: 'rgba(255,255,255,0.3)',
          fontFamily: 'DM Sans,sans-serif' }}>
          Do not sell or share my personal info
        </div>
      </div>
    </div>
  )
}
