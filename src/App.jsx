import React, { useState, useEffect, useRef } from 'react'
import BottomNav from './components/BottomNav'
import { WalletProvider } from './wallet/WalletContext'
import { vaultExists, isUnlocked, importVault, verifyLogin, unlockWithPin } from './wallet/vault.js'
import {
  hasSplitWallet, splitWalletEmail, createSplitWallet, unlockSplitWithPin,
} from './wallet/vault2.js'
import { getApi, saveAccount, registerPasskey, prewarmBackend } from './wallet/account.js'
import { registerFailure, loginFailure } from './wallet/authErrors.js'

// Screens
import OnboardingScreen from './screens/OnboardingScreen'
import SignUpScreen     from './screens/SignUpScreen'
import LoginScreen      from './screens/LoginScreen'
import PinScreen        from './screens/PinScreen'
import PasskeyScreen    from './screens/PasskeyScreen'
import RecoveryScreen   from './screens/RecoveryScreen'
import ImportScreen     from './screens/ImportScreen'
import HomeScreen       from './screens/HomeScreen'
import SendScreen       from './screens/SendScreen'
import SwapScreen       from './screens/SwapScreen'
import BridgeScreen     from './screens/BridgeScreen'
import DiscoverScreen   from './screens/DiscoverScreen'
import PerpsScreen      from './screens/PerpsScreen'
import TokenDetailScreen from './screens/TokenDetailScreen'
import ActivityScreen   from './screens/ActivityScreen'

// Pages that show bottom nav
const MAIN_PAGES = ['home', 'swap', 'bridge', 'discover', 'activity']

export default function App() {
  const [page,   setPage]   = useState('onboarding')
  const [booted, setBooted] = useState(false)
  const [pinMode, setPinMode] = useState('create') // create | unlock
  const [flowError, setFlowError] = useState('')
  const pendingCreds = useRef(null)   // { email, pw }
  const pendingTokens = useRef(null)  // backend session tokens
  const vaultKind = useRef(null)      // 'split' | 'legacy'
  const walletCreated = useRef(false)
  const pageRef = useRef('onboarding')
  const [navTab, setNavTab] = useState('home')
  const [selectedAsset, setSelectedAsset] = useState(null)
  // Track previous page for back navigation on sub-flows
  const [prevPage, setPrevPage] = useState(null)
  // Signup entered from login's unverified route starts at the
  // code step with a fresh code already requested.
  const [signupAtCode, setSignupAtCode] = useState(false)
  // Full-screen success views (Send/Swap/Bridge) hide the bottom nav,
  // per the Figma design. Screens report via onSuccessView.
  const [navHidden, setNavHidden] = useState(false)

  // Boot: a device holding a wallet goes straight to PIN unlock.
  // The split seed wallet is the current model; a device only
  // vault from before accounts still unlocks the same way.
  useEffect(() => {
    let live = true
    Promise.all([hasSplitWallet(), vaultExists()]).then(([split, legacy]) => {
      if (!live) return
      if (split || legacy) {
        vaultKind.current = split ? 'split' : 'legacy'
        setPinMode('unlock'); setPage('pin'); pageRef.current = 'pin'
      }
      setBooted(true)
    })
    // When the vault locks (Log out or auto-lock) while the user is
    // inside the wallet, return to the PIN unlock screen.
    const onSession = () => {
      if (!isUnlocked() && (MAIN_PAGES.includes(pageRef.current) || pageRef.current === 'perps' || pageRef.current === 'token')) {
        setPinMode('unlock')
        setPage('pin')
        pageRef.current = 'pin'
      }
    }
    window.addEventListener('nuvra:session-changed', onSession)
    return () => { live = false; window.removeEventListener('nuvra:session-changed', onSession) }
  }, [])

  // Wake the hosted backend as soon as an auth screen opens, so
  // the sleep wake overlaps with typing, not the submit.
  useEffect(() => {
    if (page === 'onboarding' || page === 'signup' || page === 'login') prewarmBackend()
  }, [page])

  const navigate = (dest) => {
    setPrevPage(page)
    pageRef.current = dest
    setPage(dest)
    setNavHidden(false)
    if (MAIN_PAGES.includes(dest)) setNavTab(dest)
  }

  const goBack = () => {
    if (prevPage) { setPage(prevPage); setPrevPage(null) }
    else navigate('home')
  }

  const showBottomNav = (MAIN_PAGES.includes(page) || page === 'send' || page === 'perps' || page === 'token') && !navHidden

  if (!booted) {
    return (
      <WalletProvider>
        <div className="app-shell" style={{ background: '#101010' }} />
      </WalletProvider>
    )
  }

  return (
    <WalletProvider>
    <div className="app-shell">

      {/* ── Page area ── */}
      <div className="page-container">

        {/* Onboarding */}
        {page === 'onboarding' && (
          <div className="screen active" style={{ background: '#101010' }}>
            <OnboardingScreen
              onDone={() => { setSignupAtCode(false); navigate('signup') }}
              onHaveWallet={() => navigate('login')}
            />
          </div>
        )}

        {/* Sign Up: account, email code, referral, then PIN creates
            the wallet automatically */}
        {page === 'signup' && (
          <div className="screen active" style={{ background: '#101010' }}>
            <SignUpScreen
              email={pendingCreds.current?.email || ''}
              startAtCode={signupAtCode}
              initialNotice={signupAtCode ? 'A new code is on its way. If it does not arrive, tap "Send the code again" below.' : ''}
              onRegister={async (creds) => {
                pendingCreds.current = creds
                try {
                  const api = await getApi()
                  await api.register(creds.email, creds.pw)
                  return { ok: true }
                } catch (e) {
                  if (e.code === 'EMAIL_TAKEN') {
                    // An earlier signup may have stopped before the
                    // email was verified. If the password matches
                    // that account, send a fresh code and continue.
                    try {
                      const api = await getApi()
                      await api.login(creds.email, creds.pw)
                    } catch (loginError) {
                      if (loginError.code === 'EMAIL_UNVERIFIED') {
                        try {
                          const api = await getApi()
                          await api.resendVerifyEmail(creds.email)
                          return { ok: true, notice: 'This account was started earlier and still needs verifying. A new code is on its way.' }
                        } catch (resendError) {
                          return { ok: false, ...registerFailure(resendError) }
                        }
                      }
                    }
                    return { ok: false, ...registerFailure(e) }
                  }
                  const failure = registerFailure(e)
                  // Account created, email failed: go to the code
                  // screen where resend is one tap, with the
                  // reason stated there.
                  if (failure.action === 'code') return { ok: true, notice: failure.error }
                  return { ok: false, ...failure }
                }
              }}
              onVerifyCode={async (code) => {
                const c = pendingCreds.current
                try {
                  const api = await getApi()
                  const tokens = await api.verifyEmail(c.email, code)
                  pendingTokens.current = tokens
                  await saveAccount({ email: c.email, displayName: tokens.displayName || null, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken })
                  return { ok: true }
                } catch (e) {
                  return { ok: false, error: e.message }
                }
              }}
              onResendCode={async () => {
                const api = await getApi()
                await api.resendVerifyEmail(pendingCreds.current.email)
              }}
              onDone={() => { setPinMode('create'); navigate('pin') }}
              onBack={() => navigate('onboarding')}
              onLogin={() => navigate('login')}
            />
          </div>
        )}

        {/* Login: backend account first. A device already holding
            this account's wallet goes to PIN unlock; any other
            device goes through recovery. */}
        {page === 'login' && (
          <div className="screen active" style={{ background: '#101010' }}>
            <LoginScreen
              onLogin={async (email, pw) => {
                try {
                  const api = await getApi()
                  const tokens = await api.login(email, pw)
                  pendingCreds.current = { email, pw }
                  pendingTokens.current = tokens
                  await saveAccount({ email, displayName: tokens.displayName || null, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken })
                  const localEmail = await splitWalletEmail()
                  if (localEmail && localEmail.toLowerCase() === email.trim().toLowerCase()) {
                    vaultKind.current = 'split'
                    return { ok: true, next: 'pin' }
                  }
                  return { ok: true, next: 'recovery' }
                } catch (e) {
                  // A wallet from before accounts lives only on this
                  // device; its login is the local check.
                  if (await vaultExists()) {
                    try {
                      await verifyLogin(email, pw)
                      vaultKind.current = 'legacy'
                      return { ok: true, next: 'pin' }
                    } catch { /* fall through to the backend error */ }
                  }
                  return { ok: false, ...loginFailure(e) }
                }
              }}
              onVerifyEmail={async (email, pw) => {
                pendingCreds.current = { email, pw }
                try {
                  const api = await getApi()
                  await api.resendVerifyEmail(email)
                } catch { /* code screen resend remains available */ }
                setSignupAtCode(true)
                navigate('signup')
              }}
              onDone={(next) => {
                if (next === 'recovery') navigate('recovery')
                else { setPinMode('unlock'); navigate('pin') }
              }}
              onCreateAccount={() => { setSignupAtCode(false); navigate('signup') }}
              onImport={() => navigate('import')}
            />
          </div>
        )}

        {/* New device recovery: passkey proof, email proof, PIN */}
        {page === 'recovery' && (
          <div className="screen active" style={{ background: '#101010' }}>
            <RecoveryScreen
              email={pendingCreds.current?.email || ''}
              password={pendingCreds.current?.pw || ''}
              tokens={pendingTokens.current}
              onDone={() => { vaultKind.current = 'split'; navigate('home') }}
              onImport={() => navigate('import')}
            />
          </div>
        )}

        {/* PIN: create finishes signup by creating the wallet
            automatically; unlock opens the wallet on this device */}
        {page === 'pin' && (
          <div className="screen active" style={{ background: '#101010' }}>
            <PinScreen
              mode={pinMode}
              onComplete={async (pin) => {
                const c = pendingCreds.current
                const api = await getApi()
                await createSplitWallet({
                  email: c.email, password: c.pw, pin, api, tokens: pendingTokens.current,
                })
                vaultKind.current = 'split'
                walletCreated.current = true
              }}
              onUnlock={async (pin) => {
                if (vaultKind.current === 'split') {
                  return (await unlockSplitWithPin(pin)) !== null
                }
                try { await unlockWithPin(pin); return true } catch { return false }
              }}
              onDone={() => {
                if (pinMode !== 'create') { navigate('home'); return }
                if (walletCreated.current) { walletCreated.current = false; navigate('passkey') }
                else {
                  setFlowError('Your account is ready, but the wallet could not be created. Check the connection to the Nuvra server, then log in to finish setting up.')
                  navigate('flow-error')
                }
              }}
            />
          </div>
        )}

        {/* Passkey prompt, right after the wallet is created */}
        {page === 'passkey' && (
          <div className="screen active" style={{ background: '#101010' }}>
            <PasskeyScreen
              mode="create"
              onAction={async () => {
                try {
                  await registerPasskey(pendingTokens.current)
                  return { ok: true }
                } catch (e) {
                  return { ok: false, error: e.message }
                }
              }}
              onSkip={() => navigate('home')}
              onDone={() => navigate('home')}
            />
          </div>
        )}

        {/* A flow that could not finish, stated plainly */}
        {page === 'flow-error' && (
          <div className="screen active" style={{ background: '#101010' }}>
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: '#101010' }}>
              <div style={{ flex: 1, padding: '48px 22px 0' }}>
                <div style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 20, fontWeight: 700, color: '#fff', marginBottom: 12 }}>
                  Something did not finish
                </div>
                <div style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 13, lineHeight: 1.6,
                  color: 'rgba(255,255,255,0.55)' }}>
                  {flowError}
                </div>
              </div>
              <div style={{ padding: '16px 22px 32px', flexShrink: 0 }}>
                <button
                  onClick={() => navigate('login')}
                  style={{
                    width: '100%', height: 54, borderRadius: 30,
                    background: 'linear-gradient(135deg,#F0834A,#EC641D)',
                    border: 'none', color: '#fff',
                    fontFamily: 'DM Sans,sans-serif', fontSize: 15, fontWeight: 700,
                    cursor: 'pointer', boxShadow: '0 8px 24px rgba(236,100,29,0.35)',
                  }}
                >
                  Go to Login
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Import an existing wallet from its seed phrase */}
        {page === 'import' && (
          <div className="screen active" style={{ background: '#101010' }}>
            <ImportScreen
              onImport={async (creds) => {
                try { await importVault(creds); vaultKind.current = 'legacy'; navigate('home'); return { ok: true } }
                catch (e) { return { ok: false, error: e.message } }
              }}
              onBack={() => navigate('login')}
            />
          </div>
        )}

        {/* Home */}
        {page === 'home' && (
          <div className="screen active" style={{ background: '#101010' }}>
            <HomeScreen onNav={navigate} onOpenToken={(a) => { setSelectedAsset(a); navigate('token') }}/>
          </div>
        )}

        {/* Send */}
        {page === 'send' && (
          <div className="screen active" style={{ background: '#101010' }}>
            <SendScreen onBack={() => navigate('home')} onSuccessView={setNavHidden}/>
          </div>
        )}

        {/* Swap */}
        {page === 'swap' && (
          <div className="screen active" style={{ background: '#101010' }}>
            <SwapScreen onBack={() => navigate('home')} onSuccessView={setNavHidden}/>
          </div>
        )}

        {/* Bridge */}
        {page === 'bridge' && (
          <div className="screen active" style={{ background: '#101010' }}>
            <BridgeScreen onSuccessView={setNavHidden}/>
          </div>
        )}

        {/* Token detail (chart, Send/Receive/Buy) */}
        {page === 'token' && selectedAsset && (
          <div className="screen active" style={{ background: '#101010' }}>
            <TokenDetailScreen asset={selectedAsset} onBack={goBack} onNav={navigate}/>
          </div>
        )}

        {/* Discover */}
        {page === 'discover' && (
          <div className="screen active" style={{ background: '#101010' }}>
            <DiscoverScreen onOpenPerps={() => navigate('perps')}/>
          </div>
        )}

        {/* Arch Prime perps (native, read-only slice) */}
        {page === 'perps' && (
          <div className="screen active" style={{ background: '#101010' }}>
            <PerpsScreen onBack={goBack}/>
          </div>
        )}

        {/* Activity */}
        {page === 'activity' && (
          <div className="screen active" style={{ background: '#101010' }}>
            <ActivityScreen/>
          </div>
        )}

      </div>

      {/* ── Bottom Navigation — shown on all main pages ── */}
      {showBottomNav && (
        <BottomNav
          active={navTab}
          onNav={(id) => {
            setNavTab(id)
            navigate(id)
          }}
        />
      )}

    </div>
    </WalletProvider>
  )
}
