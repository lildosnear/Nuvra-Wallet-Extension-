import React, { useState, useEffect, useRef } from 'react'
import { useWallet } from '../wallet/WalletContext'
import { fetchRoutes, cataloguePairs, fetchQuote, reversePair, walletAddressForChain } from '../wallet/gateway'

// Bridge slice 1 (2026-12-22): real BOB Gateway routes and live
// quotes. Execution is gated until the mainnet phase; nothing here
// signs or moves funds. Layout follows Dani's design; values are
// real, replacing the mock balances and demo PIN success.

function TokIcon({ t, size = 32 }) {
  const [broken, setBroken] = useState(false)
  if (!t.img || broken) {
    return (
      <div style={{ width: size, height: size, borderRadius: '50%', background: '#2A2A2A', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'DM Sans,sans-serif', fontWeight: 700, fontSize: size * 0.34, flexShrink: 0 }}>
        {t.symbol.slice(0, 2)}
      </div>
    )
  }
  return <img src={t.img} alt={t.symbol} onError={() => setBroken(true)} style={{ width: size, height: size, borderRadius: '50%', objectFit: 'contain', flexShrink: 0 }}/>
}

const fmt = (n, dp = 6) => n == null ? '—' : n.toLocaleString('en-US', { maximumFractionDigits: dp })
const fmtUsd = (n) => n == null ? '—' : `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const fmtEta = (s) => s == null ? '—' : s < 120 ? `~${Math.round(s)}s` : `~${Math.round(s / 60)} min`

function PairModal({ pairs, current, onSelect, onClose }) {
  const [query, setQuery] = useState('')
  const [chain, setChain] = useState('All')
  const chains = ['All', ...new Set(pairs.map((p) => p.to.chainLabel))]
  const q = query.trim().toLowerCase()
  const shown = pairs.filter((p) =>
    (chain === 'All' || p.to.chainLabel === chain) &&
    (!q || `${p.from.symbol} ${p.to.symbol} ${p.to.name || ''} ${p.from.chainLabel} ${p.to.chainLabel}`.toLowerCase().includes(q)))
  return (
    <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 80, display: 'flex', alignItems: 'flex-end', backdropFilter: 'blur(8px)' }} onClick={onClose}>
      <div style={{ width: '100%', maxHeight: '86%', display: 'flex', flexDirection: 'column', background: '#101010', borderRadius: '24px 24px 0 0', border: '1px solid rgba(255,255,255,0.1)', borderBottom: 'none', paddingBottom: 24, animation: 'slideUp 0.3s cubic-bezier(0.4,0,0.2,1)' }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '20px 20px 14px' }}>
          <div style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 18, fontWeight: 700, color: '#fff' }}>Bridge Route</div>
          <div onClick={onClose} style={{ width: 36, height: 36, borderRadius: '50%', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M2 2L12 12M12 2L2 12" stroke="#000" strokeWidth="2" strokeLinecap="round"/></svg>
          </div>
        </div>
        <div style={{ padding: '0 20px 10px' }}>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search token or chain"
            style={{ width: '100%', boxSizing: 'border-box', background: '#1F1F1F', border: 'none', outline: 'none', borderRadius: 24, padding: '12px 16px', color: '#fff', fontFamily: 'DM Sans,sans-serif', fontSize: 13 }}/>
        </div>
        <div style={{ display: 'flex', gap: 6, padding: '0 20px 12px', overflowX: 'auto', flexShrink: 0 }}>
          {chains.map((c) => (
            <button key={c} onClick={() => setChain(c)} style={{
              border: 'none', cursor: 'pointer', borderRadius: 8, padding: '6px 12px', flexShrink: 0,
              fontSize: 12, fontWeight: 600, fontFamily: 'DM Sans,sans-serif',
              background: chain === c ? '#2E2E2E' : '#1F1F1F', color: chain === c ? '#fff' : '#959595',
            }}>{c}</button>
          ))}
        </div>
        <div style={{ overflowY: 'auto', overflowX: 'hidden' }}>
          {shown.slice(0, 200).map((p) => (
            <div key={p.id} onClick={() => { onSelect(p); onClose() }}
              style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '12px 20px', cursor: 'pointer', borderBottom: '1px solid rgba(255,255,255,0.05)', background: p.id === current?.id ? 'rgba(236,100,29,0.08)' : 'transparent' }}>
              <TokIcon t={p.from} size={40}/>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: '#fff', fontFamily: 'DM Sans,sans-serif' }}>{p.from.symbol} to {p.to.symbol}</div>
                <div style={{ fontSize: 11, color: '#959595', fontFamily: 'DM Sans,sans-serif' }}>
                  {p.from.chainLabel} to {p.to.chainLabel} · into your wallet
                </div>
              </div>
              <TokIcon t={p.to} size={40}/>
            </div>
          ))}
          {shown.length === 0 && (
            <div style={{ padding: '24px 20px', textAlign: 'center', color: '#959595', fontSize: 13, fontFamily: 'DM Sans,sans-serif' }}>
              No routes match your search.
            </div>
          )}
          {shown.length > 200 && (
            <div style={{ padding: '14px 20px', textAlign: 'center', color: '#959595', fontSize: 12, fontFamily: 'DM Sans,sans-serif' }}>
              Showing 200 of {shown.length} routes. Search to narrow it down.
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function QuoteModal({ pair, amount, quote, onClose }) {
  const rows = [
    { label: `Bridge ${pair.from.symbol}`, val: `${amount} ${pair.from.symbol}${quote?.inputUsd != null ? ` · ${fmtUsd(quote.inputUsd)}` : ''}` },
    { label: `Receive ${pair.to.symbol}`, val: quote ? `~${fmt(quote.output)} ${pair.to.symbol}` : '—' },
    { label: 'Est. Fee:', val: fmtUsd(quote?.feesUsd), grey: true },
    { label: 'Est. Time:', val: fmtEta(quote?.etaSecs), grey: true },
    { label: 'Slippage:', val: quote?.slippageBps != null ? `${quote.slippageBps / 100}%` : '—', grey: true },
  ]
  return (
    <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 80, display: 'flex', alignItems: 'flex-end', backdropFilter: 'blur(8px)' }} onClick={onClose}>
      <div style={{ width: '100%', background: '#101010', borderRadius: '24px 24px 0 0', border: '1px solid rgba(255,255,255,0.1)', borderBottom: 'none', paddingBottom: 40, animation: 'slideUp 0.3s cubic-bezier(0.4,0,0.2,1)' }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '20px 20px 18px' }}>
          <div style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 18, fontWeight: 700, color: '#fff' }}>Bridge Token</div>
          <div onClick={onClose} style={{ width: 36, height: 36, borderRadius: '50%', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M2 2L12 12M12 2L2 12" stroke="#000" strokeWidth="2" strokeLinecap="round"/></svg>
          </div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', marginBottom: 16, position: 'relative', height: 72 }}>
          <div style={{ position: 'absolute', left: '50%', transform: 'translateX(-68px)', zIndex: 2 }}><TokIcon t={pair.from} size={64}/></div>
          <div style={{ position: 'absolute', left: '50%', transform: 'translateX(-12px)', zIndex: 3, width: 24, height: 24, borderRadius: '50%', background: '#000', border: '2px solid #101010', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2 6H10M7 3L10 6L7 9" stroke="rgba(255,255,255,0.6)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>
          </div>
          <div style={{ position: 'absolute', left: '50%', transform: 'translateX(4px)', zIndex: 2 }}><TokIcon t={pair.to} size={64}/></div>
        </div>
        <div style={{ textAlign: 'center', fontFamily: 'DM Sans,sans-serif', fontSize: 20, fontWeight: 700, color: '#fff', marginBottom: 6 }}>
          {pair.from.symbol}&nbsp; to &nbsp;{pair.to.symbol}
        </div>
        <div style={{ textAlign: 'center', fontSize: 13, color: '#959595', fontFamily: 'DM Sans,sans-serif', marginBottom: 22 }}>
          {pair.from.chainLabel} to {pair.to.chainLabel} via BOB Gateway
        </div>
        <div style={{ margin: '0 20px', background: '#1A1A1A', border: '1px solid rgba(255,255,255,0.06)', borderRadius: 16, marginBottom: 24 }}>
          {rows.map(({ label, val, grey }, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '13px 16px', borderBottom: i < rows.length - 1 ? '1px solid rgba(255,255,255,0.06)' : 'none' }}>
              <span style={{ fontSize: 14, color: grey ? '#959595' : '#fff', fontFamily: 'DM Sans,sans-serif' }}>{label}</span>
              <span style={{ fontSize: 14, fontWeight: 600, color: '#fff', fontFamily: 'DM Sans,sans-serif' }}>{val}</span>
            </div>
          ))}
        </div>
        <div style={{ margin: '0 20px', textAlign: 'center', fontSize: 13, color: '#959595', fontFamily: 'DM Sans,sans-serif', lineHeight: 1.5 }}>
          Live quote. Bridge execution opens in the mainnet phase.
        </div>
      </div>
    </div>
  )
}

const KEYPAD = [['1','2','3'],['4','5','6'],['7','8','9'],['.','0','←']]

export default function BridgeScreen() {
  const { addresses } = useWallet()
  const [pairs, setPairs] = useState(null) // null loading, [] none/error
  const [routesError, setRoutesError] = useState('')
  const [pair, setPair] = useState(null)
  const [amount, setAmount] = useState('')
  const [quote, setQuote] = useState(null)
  const [quoteState, setQuoteState] = useState('idle') // idle | loading | error
  const [quoteError, setQuoteError] = useState('')
  const [showPairs, setShowPairs] = useState(false)
  const [showModal, setShowModal] = useState(false)
  const quoteSeq = useRef(0)

  useEffect(() => {
    let live = true
    fetchRoutes()
      .then((routes) => {
        if (!live) return
        const available = cataloguePairs(routes)
        setPairs(available)
        setPair((p) => p || available.find((x) => x.from.chain === 'bitcoin' && x.to.symbol === 'USDC' && x.to.chain === 'base') || available[0] || null)
      })
      .catch((e) => { if (live) { setPairs([]); setRoutesError(e.message) } })
    return () => { live = false }
  }, [])

  const senderFor = (side) => walletAddressForChain(side.chain, addresses)
  const recipientFor = (side) => walletAddressForChain(side.chain, addresses)

  useEffect(() => {
    const value = parseFloat(amount)
    if (!pair || !amount || !(value > 0)) { setQuote(null); setQuoteState('idle'); return }
    const seq = ++quoteSeq.current
    setQuoteState('loading')
    const timer = setTimeout(() => {
      fetchQuote({
        pair,
        amount,
        sender: senderFor(pair.from),
        recipient: recipientFor(pair.to),
        refundAddress: senderFor(pair.from),
      })
        .then((q) => { if (quoteSeq.current === seq) { setQuote(q); setQuoteState('idle') } })
        .catch((e) => { if (quoteSeq.current === seq) { setQuote(null); setQuoteState('error'); setQuoteError(e.message) } })
    }, 600)
    return () => clearTimeout(timer)
  }, [pair, amount, addresses])

  const press = (k) => {
    if (k === '←') { setAmount(a => a.slice(0, -1)); return }
    if (k === '.' && amount.includes('.')) return
    if (amount === '0' && k !== '.') { setAmount(k); return }
    setAmount(a => a.length < 12 ? a + k : a)
  }

  const flip = () => {
    if (!pair) return
    const rev = pairs?.find((p) => p.from.chain === pair.to.chain && p.to.chain === pair.from.chain &&
      p.from.token.toLowerCase() === pair.to.token.toLowerCase())
    setPair(rev || reversePair(pair))
    setAmount('')
  }

  const canBridge = pair && amount && parseFloat(amount) > 0 && quoteState !== 'loading'

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: '#101010', position: 'relative' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px 0', flexShrink: 0 }}>
        <img src="/logo_nv_orange.png" alt="NV" style={{ width: 49, height: 22, objectFit: 'contain' }}/>
        <div style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 15, fontWeight: 700, color: '#fff' }}>Bridge Assets</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" style={{ opacity: 0.6 }}>
            <path d="M17 5C17 2.8 13.9 1 10 1C6.1 1 3 2.8 3 5C3 9 1 11 1 11H19C19 11 17 9 17 5Z" stroke="rgba(255,255,255,0.7)" strokeWidth="1.4" fill="none"/>
            <path d="M11.7 15C11.4 15.6 10.8 16 10 16C9.2 16 8.6 15.6 8.3 15" stroke="rgba(255,255,255,0.7)" strokeWidth="1.4" strokeLinecap="round"/>
          </svg>
          <img src="/home/avatar.png" alt="" style={{ width: 36, height: 36, borderRadius: '50%', objectFit: 'cover', border: '2px solid rgba(236,100,29,0.4)' }}/>
        </div>
      </div>

      {pairs === null && (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#959595', fontSize: 14, fontFamily: 'DM Sans,sans-serif' }}>
          Loading bridge routes…
        </div>
      )}

      {pairs !== null && !pair && (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '0 32px', textAlign: 'center' }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: '#fff', fontFamily: 'DM Sans,sans-serif', marginBottom: 8 }}>Bridge unavailable right now</div>
          <div style={{ fontSize: 13, color: '#959595', fontFamily: 'DM Sans,sans-serif', lineHeight: 1.5 }}>
            {routesError || 'No supported routes answered.'}
          </div>
        </div>
      )}

      {pair && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, padding: '16px 20px 0', flexShrink: 0 }}>
            <div onClick={() => setShowPairs(true)} style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#000', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 24, padding: '8px 14px 8px 10px', cursor: 'pointer' }}>
              <TokIcon t={pair.from} size={26}/>
              <span style={{ fontSize: 14, fontWeight: 700, color: '#fff', fontFamily: 'DM Sans,sans-serif' }}>{pair.from.symbol}</span>
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2 4L6 8L10 4" stroke="rgba(255,255,255,0.5)" strokeWidth="1.5" strokeLinecap="round"/></svg>
            </div>
            <div onClick={flip} style={{ width: 40, height: 40, borderRadius: '50%', background: 'linear-gradient(135deg,#F0834A,#EC641D)', border: '3px solid #101010', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', boxShadow: '0 4px 14px rgba(236,100,29,0.45)', flexShrink: 0 }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-label="flip">
                <path d="M4 8h15M19 8l-3-3M19 8l-3 3" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                <path d="M20 16H5M5 16l3-3M5 16l3 3" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </div>
            <div onClick={() => setShowPairs(true)} style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#000', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 24, padding: '8px 14px 8px 10px', cursor: 'pointer' }}>
              <TokIcon t={pair.to} size={26}/>
              <span style={{ fontSize: 14, fontWeight: 700, color: '#fff', fontFamily: 'DM Sans,sans-serif' }}>{pair.to.symbol}</span>
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2 4L6 8L10 4" stroke="rgba(255,255,255,0.5)" strokeWidth="1.5" strokeLinecap="round"/></svg>
            </div>
          </div>

          <div style={{ textAlign: 'center', padding: '22px 20px 4px', flexShrink: 0 }}>
            <div style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 36, fontWeight: 700, letterSpacing: -1, color: amount ? '#fff' : 'rgba(255,255,255,0.25)' }}>
              {amount || '0.0'} <span style={{ fontSize: 18 }}>{pair.from.symbol}</span>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0 24px 14px', flexShrink: 0 }}>
            <span style={{ fontSize: 12, color: '#959595', fontFamily: 'DM Sans,sans-serif' }}>{pair.from.chainLabel} to {pair.to.chainLabel}</span>
            <span style={{ fontSize: 12, color: '#959595', fontFamily: 'DM Sans,sans-serif' }}>
              {quoteState === 'loading' ? 'Getting quote…'
                : quoteState === 'error' ? quoteError
                : quote ? `≈ ${fmtUsd(quote.inputUsd)}` : 'BOB Gateway'}
            </span>
          </div>

          <div style={{ display: 'flex', gap: 10, padding: '0 16px 12px', flexShrink: 0 }}>
            {[{ label: 'From', tok: pair.from, val: amount || '0.00' },
              { label: 'To', tok: pair.to, val: quote ? `~${fmt(quote.output)}` : '—' }].map(({ label, tok, val }) => (
              <div key={label} style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 10, background: '#1A1A1A', border: '1px solid rgba(255,255,255,0.06)', borderRadius: 16, padding: '14px 12px', minHeight: 56, boxSizing: 'border-box' }}>
                <TokIcon t={tok} size={28}/>
                <span style={{ fontSize: 13, fontWeight: 600, color: '#fff', fontFamily: 'DM Sans,sans-serif' }}>{label}</span>
                <span style={{ marginLeft: 'auto', fontSize: 13, color: '#959595', fontFamily: 'DM Sans,sans-serif' }}>{val}</span>
              </div>
            ))}
          </div>

          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', padding: '0 16px 8px', justifyContent: 'flex-end' }}>
            {KEYPAD.map((row, ri) => (
              <div key={ri} style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', flex: 1 }}>
                {row.map((k, ci) => (
                  <div key={ci} onClick={() => press(k)}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', userSelect: 'none', minHeight: 48, borderRadius: 10 }}>
                    {k === '←' ? (
                      <svg width="24" height="18" viewBox="0 0 24 18" fill="none">
                        <path d="M8 1H22C22.6 1 23 1.4 23 2V16C23 16.6 22.6 17 22 17H8L1 9L8 1Z" stroke="rgba(255,255,255,0.5)" strokeWidth="1.5" fill="none"/>
                        <path d="M11 6L17 12M17 6L11 12" stroke="rgba(255,255,255,0.5)" strokeWidth="1.5" strokeLinecap="round"/>
                      </svg>
                    ) : (
                      <span style={{ fontSize: 28, fontWeight: 300, color: 'rgba(255,255,255,0.85)', fontFamily: 'DM Sans,sans-serif', lineHeight: 1 }}>{k}</span>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>

          <div style={{ padding: '0 16px 14px', flexShrink: 0 }}>
            <button onClick={() => canBridge && setShowModal(true)}
              style={{ width: '100%', height: 54, borderRadius: 30,
                background: canBridge ? 'linear-gradient(135deg,#F0834A,#EC641D)' : '#5E280C',
                border: 'none', color: canBridge ? '#fff' : 'rgba(0,0,0,0.55)',
                fontFamily: 'DM Sans,sans-serif', fontSize: 15, fontWeight: 700,
                cursor: canBridge ? 'pointer' : 'default',
                boxShadow: canBridge ? '0 8px 24px rgba(236,100,29,0.35)' : 'none' }}>
              Bridge {pair.from.symbol} to {pair.to.symbol}
            </button>
          </div>
        </>
      )}

      {showPairs && pairs && (
        <PairModal pairs={pairs} current={pair}
          onSelect={(p) => { setPair(p); setAmount('') }}
          onClose={() => setShowPairs(false)}/>
      )}
      {showModal && pair && (
        <QuoteModal pair={pair} amount={amount} quote={quote} onClose={() => setShowModal(false)}/>
      )}
    </div>
  )
}
