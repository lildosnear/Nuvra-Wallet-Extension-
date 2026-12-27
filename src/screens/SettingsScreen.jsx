import React, { useEffect, useState } from 'react'
import { hasSplitWallet, revealMnemonic, splitWalletEmail } from '../wallet/vault2.js'
import { loadAccount, syncProfile, updateDisplayName } from '../wallet/account.js'
import { greetingName } from '../wallet/displayName.js'

// Icon component — renders the row's icon in the Figma's style:
// white stroke glyphs centred in the disc. Manage Account, Preferences
// and Recovery Phrase use the supplied icon files; Connected Apps
// (stacked layers) and Log out (exit door) are drawn as stroke glyphs
// in the same style, from the Figma frame; the About row carries the
// white NV mark, wide and flat as in the design. A missing file falls
// back to a letter disc rather than a broken image.
function SettingIcon({ item }) {
  const [failed, setFailed] = useState(false)
  if (item.glyph === 'layers') {
    return (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
        <path d="M12 3L22 8L12 13L2 8L12 3Z" stroke="#fff" strokeWidth="1.8" strokeLinejoin="round"/>
        <path d="M2 12.5L12 17.5L22 12.5" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
        <path d="M2 17L12 22L22 17" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    )
  }
  if (item.glyph === 'logout') {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
        <path d="M9 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3" stroke="#FF5C5C" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
        <path d="M16 17l5-5-5-5" stroke="#FF5C5C" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
        <path d="M21 12H9" stroke="#FF5C5C" strokeWidth="1.8" strokeLinecap="round"/>
      </svg>
    )
  }
  const size = item.wide ? 27 : 20
  if (failed) {
    return (
      <div style={{ width: size, height: size, borderRadius: '50%', background: 'rgba(255,255,255,0.08)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: size * 0.55, fontWeight: 700, color: '#959595', fontFamily: 'DM Sans,sans-serif' }}>
        {item.label.charAt(0) || '?'}
      </div>
    )
  }
  return (
    <img
      src={item.icon}
      alt=""
      onError={() => setFailed(true)}
      style={{ width: size, height: size, objectFit: 'contain' }}
    />
  )
}

// Chevron right
function ChevronRight() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <path d="M6 4L10 8L6 12" stroke="#959595" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  )
}

// Menu — ONE grouped card:
// Manage Account; Preferences; Connected Apps;
// Recovery Phrase; About Nuvra; Log out
// (Active Networks was here; network switching is removed for now,
// Desmond 2026-11-16, so the row and its panel are gone.)
const MENU_ITEMS = [
  { id: 'account',     label: 'Manage Account',  icon: '/settings_manage_account.png', danger: false },
  { id: 'preferences', label: 'Preferences',     icon: '/settings_preferences.png',    danger: false },
  { id: 'apps',        label: 'Connected Apps',  glyph: 'layers',                        danger: false },
  { id: 'recovery',    label: 'Recovery Phrase', icon: '/settings_recovery.png',       danger: false },
  { id: 'about',       label: 'About Nuvra',     icon: '/settings_about.png', wide: true, danger: false },
  { id: 'logout',      label: 'Log out',         glyph: 'logout',                        danger: true  },
]

// The Figma menu is TWO cards: account + preferences, then the rest.
const MENU_GROUPS = [MENU_ITEMS.slice(0, 2), MENU_ITEMS.slice(2)]

export default function SettingsScreen({ onClose, onLogout }) {
  const [hovered, setHovered] = useState(null)
  const [view, setView] = useState('menu') // menu | recovery
  const [split, setSplit] = useState(null)
  const [password, setPassword] = useState('')
  const [phrase, setPhrase] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [account, setAccount] = useState(null)
  const [nameInput, setNameInput] = useState('')
  const [nameError, setNameError] = useState('')
  const [nameBusy, setNameBusy] = useState(false)

  useEffect(() => { hasSplitWallet().then(setSplit) }, [])
  useEffect(() => {
    let live = true
    ;(async () => {
      const saved = await loadAccount()
      const email = (saved && saved.email) || await splitWalletEmail()
      if (live) setAccount({ ...(saved || {}), email })
      try {
        const fresh = await syncProfile()
        if (live) setAccount(fresh)
      } catch { /* offline or waking host: local fallback still greets correctly */ }
    })()
    return () => { live = false }
  }, [])

  const openNameEdit = () => {
    setNameInput(account && account.displayName ? account.displayName : '')
    setNameError('')
    setView('name')
  }
  const saveName = async () => {
    const trimmed = nameInput.trim()
    if (!trimmed || nameBusy) return
    setNameBusy(true); setNameError('')
    try {
      setAccount(await updateDisplayName(trimmed))
      setView('menu')
    } catch (e) {
      setNameError(e.message || 'Your name could not be saved. Check your connection and try again.')
    }
    setNameBusy(false)
  }

  const handleItem = (id) => {
    if (id === 'logout') {
      if (onLogout) onLogout()
      else onClose()
    }
    if (id === 'recovery') {
      setPassword(''); setPhrase(null); setError('')
      setView('recovery')
    }
    // Add navigation for other items as needed
  }

  const reveal = async () => {
    if (!password || busy) return
    setBusy(true); setError('')
    try {
      setPhrase(await revealMnemonic({ password }))
    } catch (e) {
      setError(e.message)
    }
    setBusy(false)
  }

  return (
    <>
      <style>{`
        @keyframes settingsSlideUp {
          from { transform: translateY(100%); opacity: 0; }
          to   { transform: translateY(0);    opacity: 1; }
        }
      `}</style>

      {/* Backdrop */}
      <div
        onClick={onClose}
        style={{
          position: 'absolute', inset: 0,
          background: 'rgba(0,0,0,0.78)',
          backdropFilter: 'blur(8px)',
          zIndex: 80,
          display: 'flex',
          alignItems: 'flex-end',
        }}
      >
        {/* Sheet */}
        <div
          onClick={e => e.stopPropagation()}
          style={{
            width: '100%',
            background: '#101010',
            borderRadius: '24px 24px 0 0',
            border: '1px solid rgba(255,255,255,0.08)',
            borderBottom: 'none',
            paddingBottom: 36,
            animation: 'settingsSlideUp 0.35s cubic-bezier(0.4,0,0.2,1)',
            maxHeight: '94%',
            overflowY: 'auto',
            scrollbarWidth: 'none',
          }}
        >
          {/* Header row */}
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            padding: '20px 20px 0',
          }}>
            <div style={{ fontFamily: 'DM Sans, sans-serif', fontSize: 20, fontWeight: 700, color: '#fff' }}>
              {view === 'recovery' ? 'Recovery Phrase' : view === 'name' ? 'Your name' : 'Settings'}
            </div>
            {/* White circle X close */}
            <div onClick={onClose} style={{
              width: 36, height: 36, borderRadius: '50%',
              background: '#fff',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: 'pointer', transition: 'background 0.2s',
            }}
              onMouseEnter={e => e.currentTarget.style.background = '#E8E8E8'}
              onMouseLeave={e => e.currentTarget.style.background = '#fff'}
            >
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path d="M2 2L12 12M12 2L2 12" stroke="#000" strokeWidth="2" strokeLinecap="round"/>
              </svg>
            </div>
          </div>

          {view === 'menu' && (<>
          {/* Profile */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '22px 20px 20px' }}>
            <div style={{ position: 'relative', marginBottom: 14 }}>
              <div style={{
                width: 110, height: 110, borderRadius: '50%',
                overflow: 'hidden',
                border: '2px solid rgba(236,100,29,0.35)',
              }}>
                <img src="/home/avatar.png" alt="Profile" style={{ width: '100%', height: '100%', objectFit: 'cover' }}/>
              </div>
              {/* Edit badge — small dark circle with pencil */}
              <div onClick={openNameEdit} title="Edit your name" style={{
                position: 'absolute', bottom: 4, right: 4,
                width: 28, height: 28, borderRadius: '50%',
                background: '#1F1F1F',
                border: '2px solid #101010',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                cursor: 'pointer',
              }}>
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <path d="M8 1.5L10.5 4L4 10.5H1.5V8L8 1.5Z" stroke="rgba(255,255,255,0.85)" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </div>
            </div>
            <div onClick={openNameEdit} title="Edit your name" style={{ fontFamily: 'DM Sans, sans-serif', fontSize: 18, fontWeight: 700, color: '#fff', textAlign: 'center', cursor: 'pointer' }}>
              Hi, {greetingName(account)} 👋
            </div>
          </div>

          {/* Menu — TWO cards, as in the Figma, with a gap between them */}
          <div style={{ padding: '0 16px' }}>
            {MENU_GROUPS.map((group, gi) => (
              <div key={gi} style={{
                background: '#1A1A1A',
                border: '1px solid rgba(255,255,255,0.06)',
                borderRadius: 20,
                overflow: 'hidden',
                marginTop: gi === 0 ? 0 : 14,
              }}>
                {group.map((item, ii) => (
                  <div
                    key={item.id}
                    onClick={() => handleItem(item.id)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 14,
                      padding: '6px 16px', minHeight: 56, boxSizing: 'border-box',
                      borderBottom: ii < group.length - 1 ? '1px solid rgba(255,255,255,0.06)' : 'none',
                      cursor: 'pointer',
                      background: hovered === item.id ? 'rgba(255,255,255,0.04)' : 'transparent',
                      transition: 'background 0.15s',
                    }}
                    onMouseEnter={() => setHovered(item.id)}
                    onMouseLeave={() => setHovered(null)}
                  >
                    {/* Icon disc — black; solid dark maroon for Log out */}
                    <div style={{
                      width: 44, height: 44, borderRadius: '50%',
                      background: item.danger ? '#3D130E' : '#000',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      flexShrink: 0,
                    }}>
                      <SettingIcon item={item}/>
                    </div>

                    {/* Label — white, including Log out */}
                    <div style={{
                      flex: 1,
                      fontSize: 15, fontWeight: 500,
                      color: '#fff',
                      fontFamily: 'DM Sans, sans-serif',
                    }}>
                      {item.label}
                    </div>

                    <ChevronRight/>
                  </div>
                ))}
              </div>
            ))}
          </div>
          </>)}

          {view === 'name' && (
            <div style={{ padding: '22px 20px 0' }}>
              <div style={{ fontFamily: 'DM Sans, sans-serif', fontSize: 13, lineHeight: 1.6,
                color: 'rgba(255,255,255,0.55)', marginBottom: 18 }}>
                This is the name Nuvra greets you with. It stays on your account, so it
                follows you to a new device.
              </div>
              <label style={{ fontSize: 12, fontWeight: 500, color: 'rgba(255,255,255,0.55)',
                marginBottom: 6, display: 'block', fontFamily: 'DM Sans, sans-serif' }}>
                Display name
              </label>
              <input
                style={{
                  width: '100%', height: 48, boxSizing: 'border-box',
                  background: 'rgba(255,255,255,0.06)',
                  border: '1px solid rgba(255,255,255,0.09)',
                  borderRadius: 14, color: '#fff', outline: 'none',
                  fontFamily: 'DM Sans, sans-serif', fontSize: 13, padding: '0 14px',
                }}
                type="text"
                maxLength={40}
                placeholder="Your name"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') saveName() }}
              />
              {nameError && (
                <div style={{ marginTop: 14, fontSize: 12.5, lineHeight: 1.5, color: '#FF8A5C',
                  fontFamily: 'DM Sans, sans-serif' }}>{nameError}</div>
              )}
              <button
                onClick={saveName}
                disabled={!nameInput.trim() || nameBusy}
                style={{
                  width: '100%', height: 54, borderRadius: 30, marginTop: 18,
                  background: nameInput.trim() ? 'linear-gradient(135deg,#F0834A,#EC641D)' : '#5E280C',
                  border: 'none', color: nameInput.trim() ? '#fff' : 'rgba(0,0,0,0.55)',
                  fontFamily: 'DM Sans, sans-serif', fontSize: 15, fontWeight: 700,
                  cursor: nameInput.trim() ? 'pointer' : 'default',
                  boxShadow: nameInput.trim() ? '0 8px 24px rgba(236,100,29,0.35)' : 'none',
                }}
              >
                {nameBusy ? 'Saving…' : 'Save name'}
              </button>
              <div onClick={() => setView('menu')}
                style={{ textAlign: 'center', fontSize: 13, color: 'rgba(255,255,255,0.6)',
                  fontFamily: 'DM Sans, sans-serif', cursor: 'pointer', marginTop: 16 }}>
                Back to Settings
              </div>
            </div>
          )}

          {view === 'recovery' && (
            <div style={{ padding: '22px 20px 0' }}>
              {split === false && (
                <div style={{ fontFamily: 'DM Sans, sans-serif', fontSize: 13, lineHeight: 1.6,
                  color: 'rgba(255,255,255,0.55)' }}>
                  This device holds a wallet from before Nuvra accounts. Its phrase was shown
                  when the wallet was created. Create a Nuvra account wallet to view the phrase
                  here at any time.
                </div>
              )}
              {split && !phrase && (
                <>
                  <div style={{ fontFamily: 'DM Sans, sans-serif', fontSize: 13, lineHeight: 1.6,
                    color: 'rgba(255,255,255,0.55)', marginBottom: 18 }}>
                    Enter your password to view your seed phrase. Anyone with these words
                    controls your funds, so keep them somewhere only you can reach.
                  </div>
                  <label style={{ fontSize: 12, fontWeight: 500, color: 'rgba(255,255,255,0.55)',
                    marginBottom: 6, display: 'block', fontFamily: 'DM Sans, sans-serif' }}>
                    Password
                  </label>
                  <input
                    style={{
                      width: '100%', height: 48, boxSizing: 'border-box',
                      background: 'rgba(255,255,255,0.06)',
                      border: '1px solid rgba(255,255,255,0.09)',
                      borderRadius: 14, color: '#fff', outline: 'none',
                      fontFamily: 'DM Sans, sans-serif', fontSize: 13, padding: '0 14px',
                    }}
                    type="password"
                    placeholder="8-16 Character"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  {error && (
                    <div style={{ marginTop: 14, fontSize: 12.5, lineHeight: 1.5, color: '#FF8A5C',
                      fontFamily: 'DM Sans, sans-serif' }}>{error}</div>
                  )}
                  <button
                    onClick={reveal}
                    disabled={!password || busy}
                    style={{
                      width: '100%', height: 54, borderRadius: 30, marginTop: 18,
                      background: password ? 'linear-gradient(135deg,#F0834A,#EC641D)' : '#5E280C',
                      border: 'none', color: password ? '#fff' : 'rgba(0,0,0,0.55)',
                      fontFamily: 'DM Sans, sans-serif', fontSize: 15, fontWeight: 700,
                      cursor: password ? 'pointer' : 'default',
                      boxShadow: password ? '0 8px 24px rgba(236,100,29,0.35)' : 'none',
                    }}
                  >
                    {busy ? 'Checking…' : 'View seed phrase'}
                  </button>
                </>
              )}
              {split && phrase && (
                <>
                  <div style={{ fontFamily: 'DM Sans, sans-serif', fontSize: 13, lineHeight: 1.6,
                    color: 'rgba(255,255,255,0.55)', marginBottom: 18 }}>
                    Write these words down in order and keep them offline. Nuvra will never
                    ask for them.
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                    {phrase.split(' ').map((word, i) => (
                      <div key={i} style={{
                        background: '#1A1A1A', border: '1px solid rgba(255,255,255,0.06)',
                        borderRadius: 12, padding: '10px 12px',
                        fontFamily: 'DM Sans, sans-serif', fontSize: 13, color: '#fff',
                      }}>
                        <span style={{ color: '#EC641D', fontWeight: 700, marginRight: 6 }}>{i + 1}</span>
                        {word}
                      </div>
                    ))}
                  </div>
                  <button
                    onClick={() => { setPhrase(null); setPassword(''); setView('menu') }}
                    style={{
                      width: '100%', height: 54, borderRadius: 30, marginTop: 20,
                      background: 'linear-gradient(135deg,#F0834A,#EC641D)',
                      border: 'none', color: '#fff',
                      fontFamily: 'DM Sans, sans-serif', fontSize: 15, fontWeight: 700,
                      cursor: 'pointer',
                      boxShadow: '0 8px 24px rgba(236,100,29,0.35)',
                    }}
                  >
                    I have written it down
                  </button>
                </>
              )}
              <div onClick={() => setView('menu')}
                style={{ textAlign: 'center', fontSize: 13, color: 'rgba(255,255,255,0.6)',
                  fontFamily: 'DM Sans, sans-serif', cursor: 'pointer', marginTop: 16 }}>
                Back to Settings
              </div>
            </div>
          )}


        </div>
      </div>
    </>
  )
}
