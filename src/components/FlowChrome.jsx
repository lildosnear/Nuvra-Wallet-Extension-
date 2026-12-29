import React, { useEffect, useState } from 'react'

/* Shared pieces for the screens that are not in the Figma design
   (email code, passkey, recovery), built from the design's own
   patterns: the onboarding progress dots, the logo header from
   signup and login, and the PIN screen's error shake. */

export function FlowStyles() {
  return (
    <style>{`
      @keyframes flow_rise {
        from { opacity: 0; transform: translateY(14px); }
        to   { opacity: 1; transform: translateY(0); }
      }
      @keyframes flow_shake {
        0%,100% { transform: translateX(0); }
        15%      { transform: translateX(-7px); }
        30%      { transform: translateX(7px); }
        45%      { transform: translateX(-5px); }
        60%      { transform: translateX(5px); }
        75%      { transform: translateX(-3px); }
        90%      { transform: translateX(3px); }
      }
      @keyframes flow_pulse {
        0%,100% { transform: scale(1);    box-shadow: 0 0 0 0 rgba(236,100,29,0.35); }
        50%      { transform: scale(1.04); box-shadow: 0 0 0 14px rgba(236,100,29,0); }
      }
      .flow-rise { animation: flow_rise 0.45s cubic-bezier(0.22,1,0.36,1) both; }
    `}</style>
  )
}

export function TopLogo() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center',
      paddingTop: 24, paddingBottom: 20, flexShrink: 0, gap: 5 }}>
      <img src="/logo_nv_orange.png" alt="NV" style={{ height: 36, objectFit: 'contain' }} />
      <img src="/onboarding/nuvra_wordmark.png" alt="NUVRA" style={{ height: 16, objectFit: 'contain' }} />
    </div>
  )
}

/* Onboarding's dots: active is a peach pill, the rest small white
   pills. Step is 1 based. */
export function ProgressDots({ step, total }) {
  if (!step || !total) return null
  return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 6,
      paddingBottom: 18, flexShrink: 0 }}>
      {Array.from({ length: total }, (_, i) => (
        <div key={i} style={{
          width: i + 1 === step ? 25 : 10,
          height: 6,
          borderRadius: 3,
          background: i + 1 === step ? '#FF9D69' : 'rgba(255,255,255,0.85)',
          opacity: i + 1 < step ? 0.45 : 1,
          transition: 'width 0.35s cubic-bezier(0.22,1,0.36,1), background 0.35s',
        }} />
      ))}
    </div>
  )
}

/* True once a request has been running long enough that the
   hosted backend is probably waking from sleep. */
export function useSlowWait(busy, afterMs = 4000) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!busy) { setSlow(false); return }
    const t = setTimeout(() => setSlow(true), afterMs)
    return () => clearTimeout(t)
  }, [busy, afterMs])
  return slow
}

/* Honest waiting copy for a waking server. Closing the popup
   kills the in-flight request, so the copy says to keep it open
   and names what closing would stop. */
export function SlowWaitNotice({ show, stops }) {
  if (!show) return null
  return (
    <div style={{ marginTop: 14, fontSize: 12.5, lineHeight: 1.5,
      color: 'rgba(255,255,255,0.55)', fontFamily: 'DM Sans,sans-serif' }}>
      The server is waking up. This can take up to a minute.
      Keep this popup open, closing it stops {stops}.
    </div>
  )
}
