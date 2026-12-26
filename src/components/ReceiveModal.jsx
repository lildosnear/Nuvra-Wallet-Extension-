import React, { useState } from 'react'
import { useWallet } from '../wallet/WalletContext'
import { getChain, MOCK_ADDRESSES } from '../chains/registry'
import { qrMatrix } from '../wallet/qr'

// ── QR Code SVG ──────────────────────────────────────────────────────────────
// A real encoding of the address (see wallet/qr.js), drawn in the
// design's white on dark style with a quiet zone around the modules.
// The centre badge sits over the code; level Q error correction
// keeps it scannable.
function QRCode({ size = 160, value }) {
  const matrix = qrMatrix(value)
  const quiet = 2
  const total = matrix.length + quiet * 2
  const cells = []
  matrix.forEach((row, r) => {
    row.forEach((dark, c) => {
      if (dark) {
        cells.push(<rect key={`${r}-${c}`} x={c + quiet} y={r + quiet} width={1.02} height={1.02} fill="#fff"/>)
      }
    })
  })
  const badge = total * 0.17
  return (
    <svg width={size} height={size} viewBox={`0 0 ${total} ${total}`}>
      <rect width={total} height={total} fill="#1a1a24" rx={total * 0.075}/>
      {cells}
      <rect x={total/2 - badge/2} y={total/2 - badge/2} width={badge} height={badge} rx={badge * 0.25} fill="#EC641D"/>
      <image href="/logo_nv_orange.png" x={total/2 - badge * 0.44} y={total/2 - badge * 0.44} width={badge * 0.88} height={badge * 0.88}/>
    </svg>
  )
}

// Chains the wallet holds a real receive address for. Tron and
// Solana joined 2026-12-25 so bridged funds have a visible home.
const RECEIVE_CHAINS = [
  { id: 'bitcoin', label: 'Bitcoin' },
  { id: 'bob', label: 'BOB' },
  { id: 'tron', label: 'Tron' },
  { id: 'solana', label: 'Solana' },
  { id: 'arch-testnet', label: 'Arch Testnet' },
]
const RECEIVE_GUIDANCE = {
  tron: 'Use Tron to receive USDT or TRX to your wallet',
  solana: 'Use Solana to receive USDC, USDT or SOL to your wallet',
}

// ── Receive Modal ─────────────────────────────────────────────────────────────
export default function ReceiveModal({ onClose, chainId }) {
  const [copied, setCopied] = useState(false)
  const wallet = useWallet()
  // Opened from a token row, the sheet shows that token's chain;
  // opened from the Receive button it defaults to BOB in the
  // 'All chains' aggregate view. The chips switch the address
  // shown, inside this same sheet and design.
  const [selectedId, setSelectedId] = useState(
    (chainId && getChain(chainId)?.id) || wallet.chain?.id || 'bob')
  const chain = getChain(selectedId) || getChain('bob')
  const address = wallet.addresses[chain.id] || MOCK_ADDRESSES[chain.id]
  const live = wallet.liveBalances
  const fmtBal = (n) => n === null || n === undefined ? '—'
    : n.toLocaleString(undefined, { maximumFractionDigits: 6 })
  const balanceLine = chain.id === 'tron' && live
    ? `${fmtBal(live.tron?.usdt)} USDT · ${fmtBal(live.tron?.trx)} TRX`
    : chain.id === 'solana' && live
      ? `${fmtBal(live.solana?.usdc)} USDC · ${fmtBal(live.solana?.usdt)} USDT · ${fmtBal(live.solana?.sol)} SOL`
      : null

  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(address)
    } catch {
      // Fallback for contexts without the async clipboard API
      const ta = document.createElement('textarea')
      ta.value = address
      document.body.appendChild(ta)
      ta.select()
      try { document.execCommand('copy') } catch { /* best effort */ }
      document.body.removeChild(ta)
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return (
    <div style={{ position:'absolute', inset:0, background:'#101010', zIndex:60, display:'flex', flexDirection:'column', animation:'slideUp 0.32s cubic-bezier(0.4,0,0.2,1)' }}>
      <div onClick={onClose} style={{ position:'absolute', top:16, right:16, zIndex:2, width:36, height:36, borderRadius:'50%', background:'#fff', display:'flex', alignItems:'center', justifyContent:'center', cursor:'pointer' }}>
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M2 2L12 12M12 2L2 12" stroke="#000" strokeWidth="2" strokeLinecap="round"/></svg>
      </div>
      <div style={{ flex:1, overflowY:'auto', scrollbarWidth:'none', display:'flex', flexDirection:'column', alignItems:'center', padding:'52px 24px 24px' }}>
        <div style={{ fontFamily:'DM Sans,sans-serif', fontSize:18, fontWeight:700, color:'#fff', textAlign:'center', marginBottom:16 }}>Top-up Wallet</div>
        <div style={{ display:'flex', gap:6, marginBottom:20, flexWrap:'wrap', justifyContent:'center' }}>
          {RECEIVE_CHAINS.map((c) => (
            <button key={c.id} onClick={() => setSelectedId(c.id)} style={{
              border:'none', cursor:'pointer', borderRadius:8, padding:'6px 12px',
              fontSize:12, fontWeight:600, fontFamily:'DM Sans,sans-serif',
              background: chain.id === c.id ? '#2E2E2E' : '#1F1F1F',
              color: chain.id === c.id ? '#fff' : '#959595',
            }}>{c.label}</button>
          ))}
        </div>
        <div style={{ background:'#1A1A1A', borderRadius:32, padding:14, marginBottom:16, boxShadow:'0 12px 40px rgba(0,0,0,0.6)', border:'1px solid rgba(255,255,255,0.06)' }}>
          <QRCode size={188} value={address}/>
        </div>
        <div style={{ width:90, height:28, background:'#000', border:'1px solid rgba(255,255,255,0.12)', borderRadius:20, display:'flex', alignItems:'center', justifyContent:'center', fontSize:11, color:'#fff', fontFamily:'DM Sans,sans-serif', marginBottom:28 }}>Scan code</div>
        <div style={{ fontFamily:'DM Sans,sans-serif', fontSize:18, fontWeight:700, color:'#fff', textAlign:'center', marginBottom:6 }}>Your Wallet Address</div>
        <div style={{ fontSize:12, color:'#959595', textAlign:'center', lineHeight:1.6, marginBottom:balanceLine ? 6 : 18, fontFamily:'DM Sans,sans-serif' }}>{RECEIVE_GUIDANCE[chain.id] || `Use ${chain.name} to receive tokens to your wallet`}</div>
        {balanceLine && (
          <div style={{ fontSize:12, color:'rgba(255,255,255,0.75)', textAlign:'center', lineHeight:1.6, marginBottom:18, fontFamily:'DM Sans,sans-serif' }}>{balanceLine}</div>
        )}
        <div style={{ width:'100%', display:'flex', alignItems:'center', gap:8, background:'#1A1A1A', border:'1px solid rgba(255,255,255,0.06)', borderRadius:30, padding:'10px 14px', marginBottom:22 }}>
          <img src="/logo_nv_orange.png" alt="" style={{ width:22, height:22, borderRadius:'50%', flexShrink:0 }}/>
          <span style={{ flex:1, fontSize:13, color:'rgba(255,255,255,0.65)', fontFamily:'monospace', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{address}</span>
          <img src="/icon_copy.png" alt="Copy" onClick={copyAddress} style={{ width:17, height:17, objectFit:'contain', filter:'invert(1) opacity(0.75)', flexShrink:0, cursor:'pointer' }}/>
        </div>
        <div style={{ display:'flex', gap:36, marginBottom:26 }}>
          <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:8 }}>
            <button style={{ width:48, height:48, borderRadius:'50%', background:'#1F1F1F', border:'1px solid rgba(255,255,255,0.08)', display:'flex', alignItems:'center', justifyContent:'center', cursor:'pointer' }}>
              <img src="/icon_share.png" alt="Share" style={{ width:18, height:18, objectFit:'contain' }}/>
            </button>
            <span style={{ fontSize:13, color:'#fff', fontFamily:'DM Sans,sans-serif' }}>Share</span>
          </div>
          <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:8 }}>
            <button onClick={copyAddress}
              style={{ width:48, height:48, borderRadius:'50%', background: copied ? 'rgba(31,208,144,0.14)' : '#1F1F1F', border:`1px solid ${copied ? 'rgba(31,208,144,0.35)' : 'rgba(255,255,255,0.08)'}`, display:'flex', alignItems:'center', justifyContent:'center', cursor:'pointer', transition:'all 0.2s' }}>
              <img src="/icon_copy.png" alt="Copy" style={{ width:17, height:17, objectFit:'contain', filter: copied ? 'invert(70%) sepia(60%) saturate(400%) hue-rotate(110deg)' : 'invert(1) opacity(0.85)' }}/>
            </button>
            <span style={{ fontSize:13, color: copied ? '#1fd090' : '#fff', fontFamily:'DM Sans,sans-serif', transition:'color 0.2s' }}>{copied ? 'Copied!' : 'Copy address'}</span>
          </div>
        </div>
        <div style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:6, fontSize:11, color:'#959595', fontFamily:'DM Sans,sans-serif' }}>
          Powered by
          <img src="/logo_powered_by.png" alt="NV" style={{ width:18, height:18, objectFit:'contain', opacity:0.7 }}/>
        </div>
      </div>
    </div>
  )
}

