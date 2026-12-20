import React, { useState } from 'react'
import SettingsScreen from './SettingsScreen'
import PromoBanner from '../components/PromoBanner'
import ReceiveModal from '../components/ReceiveModal'
import { useWallet } from '../wallet/WalletContext'
import { ASSETS } from '../data/constants'
import { getChain, MOCK_ADDRESSES } from '../chains/registry'
import { lockVault } from '../wallet/vault.js'

// ── Token icons ───────────────────────────────────────────────────────────────
const TOKEN_IMG = {
  BTC:  '/bridge/token_btc.png',
  WBTC: '/bridge/token_btc.png',
  ETH:  '/swap/token_eth.png',
  USDC: '/home/token_usdc.png',
  BOB:  '/home/token_bob.png',
  ARCH: '/home/token_arch.png',
}

// ── Main HomeScreen ───────────────────────────────────────────────────────────
export default function HomeScreen({ onNav, onOpenToken }) {
  const [showReceive,  setShowReceive]  = useState(false)
  const [receiveChainId, setReceiveChainId] = useState(null)
  const [showSettings, setShowSettings] = useState(false)
  const { selectedChainId, setSelectedChain, liveBalances } = useWallet()

  // 'all' aggregates every live chain (Arch rows stay hidden until live).
  const shownAssets = ASSETS.filter(a =>
    selectedChainId === 'all' ? a.chain !== 'arch' : a.chain === selectedChainId)
  // Step 2 live reads: where the vault's real balance has loaded,
  // the row shows it (priced with the app's static price table —
  // a live price feed is still to come). Rows without a verified
  // read keep the design's figures.
  const PRICES = { BTC: 67647.62, ETH: 3225, ARCH: 1.48 }
  const fmtAmt = (n) => n.toLocaleString(undefined, {
    minimumFractionDigits: 0, maximumFractionDigits: n !== 0 && Math.abs(n) < 0.01 ? 6 : 4,
  })
  const liveRow = (a) => {
    if (!liveBalances) return a
    let n = null
    let liveLabel = null
    // Testnet phase: the live figures are Bitcoin testnet and BOB
    // Sepolia figures, and the row label says so — a testnet number
    // never sits under a mainnet label.
    if (a.symbol === 'BTC' && a.chain === 'bitcoin') { n = liveBalances.btc; liveLabel = 'Bitcoin Testnet' }
    if (a.symbol === 'ETH' && a.chain === 'bob') { n = liveBalances.eth; liveLabel = 'BOB Sepolia' }
    if (a.symbol === 'ARCH' && a.chain === 'arch-testnet') { n = liveBalances.arch; liveLabel = 'Arch Testnet' }
    if (n === null || n === undefined) return a
    return {
      ...a,
      chainLabel: liveLabel,
      balance: `${fmtAmt(n)} ${a.symbol}`,
      fiat: '$' + (n * PRICES[a.symbol]).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    }
  }
  const effectiveAssets = shownAssets.map(liveRow)
  const assets = effectiveAssets.map(a => ({
    symbol: a.symbol, name: a.symbol, fullName: a.name, sub: a.chainLabel, balance: a.balance, fiat: a.fiat, chain: a.chain, color: a.color,
  }))
  const totalFiat = effectiveAssets.reduce(
    (sum, a) => sum + parseFloat(a.fiat.replace(/[$,]/g, '')), 0)
  const totalStr = '$' + totalFiat.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

  const actions = [
    { label:'Send',    img:'/home/icon_action_send.png',    action: () => onNav('send') },
    { label:'Receive', img:'/home/icon_action_receive.png', action: () => { setReceiveChainId(null); setShowReceive(true) } },
    { label:'Swap',    img:'/home/icon_action_swap.png',    action: () => onNav('swap') },
    { label:'Buy',     img:'/home/icon_action_buy.png',     action: null },
  ]

  return (
    <div style={{ flex:1, display:'flex', flexDirection:'column', background:'#101010', overflow:'hidden', position:'relative' }}>

      {/* ── TOP BAR ── */}
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'14px 20px 0', flexShrink:0 }}>
        <img src="/logo_nv_orange.png" alt="NV" style={{ width:49, height:22, objectFit:'contain' }}/>
        <div style={{ display:'flex', alignItems:'center', gap:20 }}>
          {/* QR scan icon — outline glyph in the receive-icon style, 22px per the design */}
          <div onClick={() => { setReceiveChainId(null); setShowReceive(true) }} style={{ cursor:'pointer', opacity:0.8, display:'flex' }}>
            <svg width="20" height="20" viewBox="0 0 22 22" fill="none">
              <rect x="2.5" y="2.5" width="7" height="7" rx="1.2" stroke="rgba(255,255,255,0.8)" strokeWidth="1.4"/>
              <rect x="12.5" y="2.5" width="7" height="7" rx="1.2" stroke="rgba(255,255,255,0.8)" strokeWidth="1.4"/>
              <rect x="2.5" y="12.5" width="7" height="7" rx="1.2" stroke="rgba(255,255,255,0.8)" strokeWidth="1.4"/>
              <rect x="14" y="14" width="2" height="2" fill="rgba(255,255,255,0.8)"/>
              <path d="M18 12.5V18H12.5" stroke="rgba(255,255,255,0.8)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </div>
          {/* Notification bell — outline glyph, 20px per the design */}
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" style={{ cursor:'pointer', opacity:0.8 }}>
            <path d="M16 6C16 3.8 13.3 2 10 2C6.7 2 4 3.8 4 6C4 10 2 11.5 2 11.5H18C18 11.5 16 10 16 6Z" stroke="rgba(255,255,255,0.8)" strokeWidth="1.4" fill="none"/>
            <path d="M11.5 15C11.2 15.6 10.7 16 10 16C9.3 16 8.8 15.6 8.5 15" stroke="rgba(255,255,255,0.8)" strokeWidth="1.4" strokeLinecap="round"/>
          </svg>
          {/* Avatar */}
          <img src="/home/avatar.png" alt="Profile"
            onClick={() => setShowSettings(true)}
            style={{ width:36, height:36, borderRadius:'50%', objectFit:'cover', border:'2px solid rgba(236,100,29,0.5)', cursor:'pointer' }}/>
        </div>
      </div>

      {/* ── SCROLLABLE BODY ── */}
      <div className="scroll-body">

        {/* ── BALANCE SECTION — no card, floats on bg ── */}
        <div style={{ textAlign:'center', padding:'24px 20px 10px', position:'relative', overflow:'hidden' }}>
          {/* NV watermark behind balance — clipped to the section so it never spills past the screen edges */}
          <img src="/home/card_watermark_nv.png" alt="" style={{ position:'absolute', left:'50%', top:'50%', transform:'translate(-50%,-50%)', width:'100%', height:'auto', objectFit:'contain', pointerEvents:'none', opacity:0.55 }}/>

          <div style={{ fontSize:12, color:'#959595', fontFamily:'DM Sans,sans-serif', marginBottom:8, letterSpacing:0.3, position:'relative', zIndex:1 }}>
            Total Balance
          </div>
          <div style={{ fontFamily:'DM Sans,sans-serif', fontSize:38, fontWeight:700, color:'#fff', letterSpacing:-0.5, lineHeight:1, position:'relative', zIndex:1 }}>
            {totalStr}
          </div>
        </div>

        {/* ── ACTION BUTTONS — large dark circles ── */}
        <div style={{ display:'flex', justifyContent:'space-around', padding:'24px 12px 32px' }}>
          {actions.map((a, i) => (
            <div key={i} onClick={a.action}
              style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:10, cursor: a.action ? 'pointer' : 'default' }}>
              <div style={{
                width:56, height:56, borderRadius:'50%',
                background:'#1F1F1F',
                display:'flex', alignItems:'center', justifyContent:'center',
                transition:'background 0.15s',
              }}
                onMouseEnter={e => { if(a.action) e.currentTarget.style.background='#2A2A2A' }}
                onMouseLeave={e => e.currentTarget.style.background='#1F1F1F'}
              >
                <img src={a.img} alt={a.label} style={{ width:24, height:24, objectFit:'contain', transform:'scale(2.1)' }}/>
              </div>
              <span style={{ fontSize:11, color:'#959595', fontFamily:'DM Sans,sans-serif', fontWeight:500 }}>
                {a.label}
              </span>
            </div>
          ))}
        </div>

        {/* ── BANNER ── */}
        <PromoBanner style={{ margin:'0 16px 28px' }}/>

        {/* ── YOUR ASSETS ── */}
        <div style={{ padding:'0 16px' }}>
          <div style={{ fontFamily:'DM Sans,sans-serif', fontSize:18, fontWeight:700, color:'#fff', marginBottom:14, padding:'0 4px' }}>
            Your Assets
          </div>

          {assets.length === 0 && (
            <div style={{ textAlign:'center', padding:'24px 0', fontSize:13, color:'#959595', fontFamily:'DM Sans,sans-serif' }}>
              No assets on this chain yet.
            </div>
          )}
          {assets.map((a, i) => (
            <div key={i} onClick={() => onOpenToken && onOpenToken(a)} style={{
              display:'flex', alignItems:'center', gap:14,
              background:'#1A1A1A', borderRadius:16,
              padding:'16px', minHeight:72, boxSizing:'border-box',
              marginBottom:10,
              cursor:'pointer',
            }}>
              {/* Token icon */}
              <div style={{ width:40, height:40, borderRadius:'50%', overflow:'hidden', flexShrink:0, background:'rgba(236,100,29,0.1)' }}>
                {TOKEN_IMG[a.symbol]
                  ? <img src={TOKEN_IMG[a.symbol]} alt={a.symbol} style={{ width:'100%', height:'100%', objectFit:'contain' }}/>
                  : <div style={{ width:'100%', height:'100%', display:'flex', alignItems:'center', justifyContent:'center', fontSize:16, color:'#EC641D', fontWeight:700 }}>{a.symbol[0]}</div>
                }
              </div>

              <div style={{ flex:1 }}>
                <div style={{ fontSize:14, fontWeight:700, color:'#fff', fontFamily:'DM Sans,sans-serif', marginBottom:3 }}>{a.name}</div>
                <div style={{ fontSize:11, color:'#959595', fontFamily:'DM Sans,sans-serif' }}>{a.sub}</div>
              </div>

              <div style={{ textAlign:'right' }}>
                <div style={{ fontSize:14, fontWeight:700, color:'#fff', fontFamily:'DM Sans,sans-serif', marginBottom:3 }}>{a.balance}</div>
                <div style={{ fontSize:11, color:'#959595', fontFamily:'DM Sans,sans-serif' }}>{a.fiat}</div>
              </div>
            </div>
          ))}
        </div>

        <div style={{ height:28 }}/>
      </div>

      {/* ── Modals ── */}
      {showReceive  && <ReceiveModal    chainId={receiveChainId} onClose={() => setShowReceive(false)}/>}
      {showSettings && <SettingsScreen onClose={() => setShowSettings(false)} onLogout={() => { lockVault(); setShowSettings(false) }}/>}
    </div>
  )
}
