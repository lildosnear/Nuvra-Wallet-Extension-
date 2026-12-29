import React, { useEffect, useRef, useState } from 'react'
import { FlowStyles, TopLogo, ProgressDots, useSlowWait, SlowWaitNotice } from '../components/FlowChrome'

/* Email verification code entry. Same visual language as the
   signup and login screens. Used twice: verifying the email at
   account creation, and the email proof in the recovery gate.
   Six boxes with auto submit, a shake on a wrong code, and a
   resend cooldown, matching the PIN screen's feel. */
export default function EmailCodeScreen({ email, title, subtitle, onVerify, onResend, onBack, progress, initialNotice }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [resent, setResent] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const [focused, setFocused] = useState(false)
  const boxesRef = useRef(null)
  const inputRef = useRef(null)
  const slow = useSlowWait(busy)

  useEffect(() => {
    if (cooldown <= 0) return
    const t = setTimeout(() => setCooldown(cooldown - 1), 1000)
    return () => clearTimeout(t)
  }, [cooldown])

  const valid = /^\d{6}$/.test(code)

  const attempt = async (value) => {
    const entered = value ?? code
    if (!/^\d{6}$/.test(entered) || busy) return
    setBusy(true); setError('')
    const res = await onVerify(entered)
    setBusy(false)
    if (!res || !res.ok) {
      setError((res && res.error) || 'That code is not correct.')
      setCode('')
      if (boxesRef.current) {
        boxesRef.current.style.animation = 'flow_shake 0.45s ease'
        setTimeout(() => { if (boxesRef.current) boxesRef.current.style.animation = '' }, 460)
      }
      if (inputRef.current) inputRef.current.focus()
    }
  }

  const onChange = (e) => {
    const next = e.target.value.replace(/\D/g, '').slice(0, 6)
    setCode(next)
    setError('')
    if (next.length === 6) attempt(next)
  }

  const resend = async () => {
    if (!onResend || busy || cooldown > 0) return
    setError(''); setResent(false)
    try {
      await onResend()
      setResent(true)
      setCooldown(30)
    } catch {
      setError('The code could not be sent again. Check the connection and try once more.')
    }
  }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: '#101010', overflow: 'hidden' }}>
      <FlowStyles />
      <TopLogo />
      <ProgressDots step={progress?.step} total={progress?.total} />

      <div className="flow-rise" style={{ flex: 1, overflowY: 'auto', scrollbarWidth: 'none', padding: '0 22px' }}>
        <div style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 20, fontWeight: 700, color: '#fff', marginBottom: 10 }}>
          {title || 'Verify your email'}
        </div>
        <div style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 13, lineHeight: 1.55,
          color: 'rgba(255,255,255,0.55)', marginBottom: 22 }}>
          {subtitle || `We sent a 6 digit code to ${email}. Enter it here to continue.`}
        </div>

        {/* Six boxes over one real input, so paste and autofill work */}
        <div
          ref={boxesRef}
          onClick={() => inputRef.current && inputRef.current.focus()}
          style={{ position: 'relative', display: 'flex', gap: 8, cursor: 'text' }}
        >
          {[0, 1, 2, 3, 4, 5].map((i) => {
            const filled = i < code.length
            const active = focused && i === Math.min(code.length, 5)
            return (
              <div key={i} style={{
                flex: 1, height: 56, boxSizing: 'border-box',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: filled ? 'rgba(236,100,29,0.10)' : 'rgba(255,255,255,0.06)',
                border: `1px solid ${active ? '#EC641D' : filled ? 'rgba(236,100,29,0.45)' : 'rgba(255,255,255,0.09)'}`,
                borderRadius: 14,
                fontFamily: 'DM Sans,sans-serif', fontSize: 22, fontWeight: 600, color: '#fff',
                transition: 'border-color 0.2s, background 0.2s',
              }}>
                {code[i] || ''}
              </div>
            )
          })}
          <input
            ref={inputRef}
            style={{
              position: 'absolute', inset: 0, width: '100%', height: '100%',
              opacity: 0, border: 'none', outline: 'none', background: 'transparent',
              color: 'transparent', caretColor: 'transparent', fontSize: 22,
            }}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="000000"
            maxLength={6}
            value={code}
            onChange={onChange}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
          />
        </div>

        {error && (
          <div style={{ marginTop: 14, fontSize: 12.5, lineHeight: 1.5, color: '#FF8A5C',
            fontFamily: 'DM Sans,sans-serif' }}>{error}</div>
        )}
        {initialNotice && !error && !resent && (
          <div style={{ marginTop: 14, fontSize: 12.5, lineHeight: 1.5, color: '#FF8A5C',
            fontFamily: 'DM Sans,sans-serif' }}>{initialNotice}</div>
        )}
        <SlowWaitNotice show={slow && !error} stops="verification" />
        {resent && !error && (
          <div style={{ marginTop: 14, fontSize: 12.5, lineHeight: 1.5, color: '#1FD090',
            fontFamily: 'DM Sans,sans-serif' }}>A new code is on its way to {email}.</div>
        )}
      </div>

      <div style={{ padding: '16px 22px 32px', flexShrink: 0 }}>
        <button
          onClick={() => attempt()}
          disabled={!valid || busy}
          style={{
            width: '100%', height: 54, borderRadius: 30,
            background: valid ? 'linear-gradient(135deg,#F0834A,#EC641D)' : '#5E280C',
            border: 'none', color: valid ? '#fff' : 'rgba(0,0,0,0.55)',
            fontFamily: 'DM Sans,sans-serif', fontSize: 15, fontWeight: 700,
            cursor: valid ? 'pointer' : 'default', marginBottom: 6,
            transition: 'all 0.2s',
            boxShadow: valid ? '0 8px 24px rgba(236,100,29,0.35)' : 'none',
          }}
        >
          {busy ? 'Checking…' : 'Verify'}
        </button>

        <div onClick={resend}
          style={{ textAlign: 'center', fontSize: 13, padding: '10px 0',
            color: cooldown > 0 ? 'rgba(255,255,255,0.35)' : '#EC641D',
            fontFamily: 'DM Sans,sans-serif', cursor: cooldown > 0 ? 'default' : 'pointer' }}>
          {cooldown > 0 ? `Send the code again in ${cooldown}s` : 'Send the code again'}
        </div>

        {onBack && (
          <div onClick={onBack}
            style={{ textAlign: 'center', fontSize: 13, padding: '4px 0 10px',
              color: 'rgba(255,255,255,0.6)',
              fontFamily: 'DM Sans,sans-serif', cursor: 'pointer' }}>
            Wrong email? Go back
          </div>
        )}

        <div style={{ textAlign: 'center', fontSize: 11, color: 'rgba(255,255,255,0.3)',
          fontFamily: 'DM Sans,sans-serif' }}>
          Do not sell or share my personal info
        </div>
      </div>
    </div>
  )
}
