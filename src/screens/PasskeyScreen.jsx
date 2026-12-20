import React, { useState } from 'react'
import { FlowStyles, TopLogo, ProgressDots } from '../components/FlowChrome'

/* Passkey step. Two modes:
   create — offered right after the wallet is created. Skippable,
     with the cost stated plainly: without a passkey, a lost
     device cannot be recovered through Nuvra.
   verify — the passkey proof in the recovery gate. Not skippable. */
export default function PasskeyScreen({ mode = 'create', onAction, onSkip, onDone, progress }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const attempt = async () => {
    if (busy) return
    setBusy(true); setError('')
    const res = await onAction()
    setBusy(false)
    if (res && res.ok) { if (onDone) onDone() }
    else setError((res && res.error) || 'The passkey step did not finish. Try again.')
  }

  const isCreate = mode === 'create'

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: '#101010', overflow: 'hidden' }}>
      <FlowStyles />
      <TopLogo />
      <ProgressDots step={progress?.step} total={progress?.total} />

      <div className="flow-rise" style={{ flex: 1, overflowY: 'auto', scrollbarWidth: 'none', padding: '0 22px' }}>
        <div style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 20, fontWeight: 700, color: '#fff', marginBottom: 10 }}>
          {isCreate ? 'Secure your recovery' : 'Verify it is you'}
        </div>
        <div style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 13, lineHeight: 1.6,
          color: 'rgba(255,255,255,0.55)' }}>
          {isCreate
            ? 'Your wallet is ready. A passkey lets you recover it on a new device if this one is lost.'
            : 'Recovering this wallet needs your passkey.'}
        </div>
        <div style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 13, lineHeight: 1.6,
          color: 'rgba(255,255,255,0.55)', marginTop: 8 }}>
          Your device will ask for your face, fingerprint or device PIN. That check stays on your device and never reaches Nuvra.
        </div>

        {/* Fingerprint mark in a dark disc, gently pulsing */}
        <div style={{ display: 'flex', justifyContent: 'center', padding: '30px 0 10px' }}>
          <div style={{
            width: 118, height: 118, borderRadius: '50%', background: '#1A1A1A',
            border: '1px solid rgba(236,100,29,0.25)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            animation: 'flow_pulse 2.6s ease-in-out infinite',
          }}>
            <svg width="62" height="62" viewBox="0 0 24 24" fill="none">
              <path d="M12 11a3 3 0 0 1 3 3c0 2.5-.5 4.5-1 6" stroke="#EC641D" strokeWidth="1.4" strokeLinecap="round"/>
              <path d="M9 14c0 2-.2 3.8-.8 5.5" stroke="#EC641D" strokeWidth="1.4" strokeLinecap="round"/>
              <path d="M12 8a6 6 0 0 1 6 6c0 1.8-.1 3.4-.4 5" stroke="#EC641D" strokeWidth="1.4" strokeLinecap="round"/>
              <path d="M6.3 10.2A6 6 0 0 1 12 8" stroke="#EC641D" strokeWidth="1.4" strokeLinecap="round"/>
              <path d="M5.6 18.6c.3-1.5.4-3 .4-4.6" stroke="#EC641D" strokeWidth="1.4" strokeLinecap="round"/>
              <path d="M4.2 9.5A9 9 0 0 1 12 5a9 9 0 0 1 8.6 6.5" stroke="#EC641D" strokeWidth="1.4" strokeLinecap="round"/>
              <path d="M3.6 15.5c-.1-.5-.1-1-.1-1.5" stroke="#EC641D" strokeWidth="1.4" strokeLinecap="round"/>
            </svg>
          </div>
        </div>

        {error && (
          <div style={{ marginTop: 14, fontSize: 12.5, lineHeight: 1.5, color: '#FF8A5C',
            fontFamily: 'DM Sans,sans-serif' }}>{error}</div>
        )}
      </div>

      <div style={{ padding: '16px 22px 32px', flexShrink: 0 }}>
        <button
          onClick={attempt}
          disabled={busy}
          style={{
            width: '100%', height: 54, borderRadius: 30,
            background: 'linear-gradient(135deg,#F0834A,#EC641D)',
            border: 'none', color: '#fff',
            fontFamily: 'DM Sans,sans-serif', fontSize: 15, fontWeight: 700,
            cursor: busy ? 'default' : 'pointer', marginBottom: 6,
            boxShadow: '0 8px 24px rgba(236,100,29,0.35)',
            transition: 'all 0.2s', opacity: busy ? 0.7 : 1,
          }}
        >
          {busy ? 'Waiting for your device…' : isCreate ? 'Create passkey' : 'Verify with passkey'}
        </button>

        {isCreate && onSkip && (
          <>
            <div onClick={onSkip}
              style={{ textAlign: 'center', fontSize: 13, padding: '10px 0 6px',
                color: 'rgba(255,255,255,0.6)',
                fontFamily: 'DM Sans,sans-serif', cursor: 'pointer' }}>
              Skip for now
            </div>
            <div style={{ textAlign: 'center', fontSize: 11, lineHeight: 1.5,
              color: 'rgba(255,255,255,0.3)', fontFamily: 'DM Sans,sans-serif' }}>
              Without a passkey, a lost device can only be recovered with your seed phrase.
            </div>
          </>
        )}
      </div>
    </div>
  )
}
