import React, { useEffect, useRef, useState } from 'react'
import PasskeyScreen from './PasskeyScreen'
import EmailCodeScreen from './EmailCodeScreen'
import PinScreen from './PinScreen'
import { getApi, passkeyStepUp } from '../wallet/account.js'
import { recoverSplitWallet } from '../wallet/vault2.js'

/* New device recovery, in the plan's order:
   passkey proof, then email proof, then a fresh PIN while the
   wallet is rebuilt and every share rotates. The session behind
   tokens must collect both proofs before the Nuvra share will
   release; the backend enforces that, this screen just walks
   the user through it. */
export default function RecoveryScreen({ email, password, tokens, onDone, onImport }) {
  const [step, setStep] = useState('passkey') // passkey | code | pin | error
  const [error, setError] = useState('')
  const [noPasskey, setNoPasskey] = useState(false)
  const recovered = useRef(false)
  const codeRequested = useRef(false)

  useEffect(() => {
    if (step === 'code' && !codeRequested.current) {
      codeRequested.current = true
      getApi().then((api) => api.requestGateCode(tokens.accessToken)).catch(() => {})
    }
  }, [step, tokens])

  if (step === 'passkey') {
    return (
      <PasskeyScreen
        mode="verify"
        onAction={async () => {
          try {
            await passkeyStepUp(tokens)
            return { ok: true }
          } catch (e) {
            if (e.code === 'NO_PASSKEY') {
              setNoPasskey(true)
              setError('This account has no passkey, so it cannot be recovered this way. Your seed phrase is the remaining path: import it to regain the wallet.')
              setStep('error')
              return { ok: false, error: 'This account has no passkey.' }
            }
            return { ok: false, error: e.message }
          }
        }}
        onDone={() => setStep('code')}
      />
    )
  }

  if (step === 'code') {
    return (
      <EmailCodeScreen
        email={email}
        title="One more check"
        subtitle={`We sent a 6 digit code to ${email}. Together with your passkey, it releases your wallet for recovery.`}
        onVerify={async (code) => {
          try {
            const api = await getApi()
            await api.verifyGateCode(tokens.accessToken, code)
            setStep('pin')
            return { ok: true }
          } catch (e) {
            return { ok: false, error: e.message }
          }
        }}
        onResend={async () => {
          const api = await getApi()
          await api.requestGateCode(tokens.accessToken)
        }}
      />
    )
  }

  if (step === 'pin') {
    return (
      <PinScreen
        mode="create"
        onComplete={async (pin) => {
          const api = await getApi()
          await recoverSplitWallet({ email, password, pin, api, tokens })
          recovered.current = true
        }}
        onDone={() => {
          if (recovered.current) onDone()
          else {
            setError('The wallet could not be rebuilt. The proofs may have expired, or the connection dropped. Run through the checks once more.')
            setStep('error')
          }
        }}
      />
    )
  }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: '#101010', overflow: 'hidden' }}>
      <div style={{ flex: 1, padding: '48px 22px 0' }}>
        <div style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 20, fontWeight: 700, color: '#fff', marginBottom: 12 }}>
          Recovery did not finish
        </div>
        <div style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 13, lineHeight: 1.6,
          color: 'rgba(255,255,255,0.55)' }}>
          {error}
        </div>
      </div>
      <div style={{ padding: '16px 22px 32px', flexShrink: 0 }}>
        {!noPasskey && (
        <button
          onClick={() => { codeRequested.current = false; setStep('passkey') }}
          style={{
            width: '100%', height: 54, borderRadius: 30,
            background: 'linear-gradient(135deg,#F0834A,#EC641D)',
            border: 'none', color: '#fff',
            fontFamily: 'DM Sans,sans-serif', fontSize: 15, fontWeight: 700,
            cursor: 'pointer', marginBottom: 12,
            boxShadow: '0 8px 24px rgba(236,100,29,0.35)',
          }}
        >
          Try again
        </button>
        )}
        {onImport && (
          <div onClick={onImport}
            style={{ textAlign: 'center', fontSize: 13, color: '#EC641D',
              fontFamily: 'DM Sans,sans-serif', cursor: 'pointer' }}>
            Import with seed phrase instead
          </div>
        )}
      </div>
    </div>
  )
}
