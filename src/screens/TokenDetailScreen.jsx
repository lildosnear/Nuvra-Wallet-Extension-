import React, { useState, useEffect, useCallback } from 'react'
import ReceiveModal from '../components/ReceiveModal'
import { fetchTokenCandles, hasPriceFeed, windowChangePct, RANGES } from '../wallet/prices'

// Token detail, Phantom/Jupiter style: live price and chart up top
// with a line/candlestick switch and time ranges, Send, Receive
// and Buy below the chart, then the balance card. Prices come
// from a public feed; tokens without one show an honest state.

const TOKEN_IMG = {
  BTC: '/bridge/token_btc.png',
  WBTC: '/bridge/token_btc.png',
  ETH: '/swap/token_eth.png',
  USDC: '/home/token_usdc.png',
  BOB: '/home/token_bob.png',
  ARCH: '/home/token_arch.png',
}

const fmtPrice = (v) =>
  v == null ? '—' : `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: v < 1 ? 4 : 2 })}`

function LineChart({ candles }) {
  const W = 335, H = 180, PAD = 10
  const closes = candles.map((c) => c.c)
  const max = Math.max(...closes), min = Math.min(...closes)
  const span = max - min || 1
  const pts = closes.map((v, i) => [
    (i / Math.max(1, closes.length - 1)) * W,
    PAD + ((max - v) / span) * (H - PAD * 2),
  ])
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', display: 'block' }}>
      <defs>
        <linearGradient id="tokenLineFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#EC641D" stopOpacity="0.35" />
          <stop offset="1" stopColor="#EC641D" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L${W} ${H} L0 ${H} Z`} fill="url(#tokenLineFill)" />
      <path d={line} fill="none" stroke="#EC641D" strokeWidth="2.5" strokeLinejoin="round" />
    </svg>
  )
}

function CandleChart({ candles }) {
  const W = 335, H = 180, PAD = 8
  const max = Math.max(...candles.map((c) => c.h))
  const min = Math.min(...candles.map((c) => c.l))
  const span = max - min || 1
  const y = (v) => PAD + ((max - v) / span) * (H - PAD * 2)
  const step = W / candles.length
  const bodyW = Math.max(2, step * 0.62)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', display: 'block' }}>
      {candles.map((c, i) => {
        const up = c.c >= c.o
        const color = up ? '#2ecc71' : '#ff5c5c'
        const x = i * step + step / 2
        const top = y(Math.max(c.o, c.c)), bottom = y(Math.min(c.o, c.c))
        return (
          <g key={c.t}>
            <line x1={x} x2={x} y1={y(c.h)} y2={y(c.l)} stroke={color} strokeWidth="1" />
            <rect x={x - bodyW / 2} y={top} width={bodyW} height={Math.max(1.5, bottom - top)} fill={color} rx="1" />
          </g>
        )
      })}
    </svg>
  )
}

export default function TokenDetailScreen({ asset, onBack, onNav }) {
  const [range, setRange] = useState('1D')
  const [mode, setMode] = useState('line') // line | candles
  const [candles, setCandles] = useState(null)
  const [chartError, setChartError] = useState('')
  const [showReceive, setShowReceive] = useState(false)
  const feed = hasPriceFeed(asset.symbol)

  const load = useCallback(async () => {
    if (!feed) return
    try {
      setCandles(await fetchTokenCandles(asset.symbol, range))
      setChartError('')
    } catch (e) {
      setChartError(e.message || 'feed unreachable')
    }
  }, [asset.symbol, range, feed])

  useEffect(() => {
    setCandles(null)
    load()
    const t = setInterval(load, 30000)
    return () => clearInterval(t)
  }, [load])

  const price = candles?.length ? candles[candles.length - 1].c : null
  const change = windowChangePct(candles)
  const high = candles?.length ? Math.max(...candles.map((c) => c.h)) : null
  const low = candles?.length ? Math.min(...candles.map((c) => c.l)) : null

  const actionBtn = (label, onClick, primary = false) => (
    <button
      onClick={onClick}
      style={{
        flex: 1, height: 52, borderRadius: 26, border: 'none', cursor: 'pointer',
        background: primary ? 'linear-gradient(135deg,#F0834A,#EC641D)' : '#1F1F1F',
        color: '#fff', fontFamily: 'DM Sans,sans-serif', fontSize: 14, fontWeight: 700,
      }}
    >
      {label}
    </button>
  )

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: '#101010', position: 'relative', overflow: 'hidden' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 20px 4px', flexShrink: 0 }}>
        <div onClick={onBack} style={{
          width: 36, height: 36, borderRadius: '50%', background: '#1F1F1F',
          display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0,
        }}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path d="M10 3L5 8L10 13" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        <div style={{ width: 40, height: 40, borderRadius: '50%', overflow: 'hidden', flexShrink: 0, background: 'rgba(236,100,29,0.1)' }}>
          {TOKEN_IMG[asset.symbol]
            ? <img src={TOKEN_IMG[asset.symbol]} alt={asset.symbol} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
            : <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, color: '#EC641D', fontWeight: 700 }}>{asset.symbol[0]}</div>}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 16, fontWeight: 700, color: '#fff' }}>{asset.fullName || asset.symbol}</div>
          <div style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 11, color: '#959595' }}>{asset.symbol} · {asset.sub}</div>
        </div>
      </div>

      <div className="scroll-body" style={{ padding: '10px 20px 28px' }}>
        {/* Price */}
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginTop: 8 }}>
          <div style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 32, fontWeight: 700, color: '#fff' }}>
            {asset.symbol === 'USDC' ? '$1.00' : fmtPrice(price)}
          </div>
          {change != null && (
            <div style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 13, fontWeight: 700, color: change >= 0 ? '#2ecc71' : '#ff5c5c' }}>
              {change >= 0 ? '+' : ''}{change.toFixed(2)}% {range}
            </div>
          )}
        </div>

        {/* Chart */}
        <div style={{ background: '#1A1A1A', border: '1px solid rgba(255,255,255,0.05)', borderRadius: 16, padding: '14px 10px 10px', marginTop: 16 }}>
          {!feed ? (
            <div style={{ height: 180, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 24px', textAlign: 'center',
              color: '#959595', fontFamily: 'DM Sans,sans-serif', fontSize: 13, lineHeight: 1.6 }}>
              {asset.symbol === 'USDC'
                ? 'USDC is pegged to the dollar, so there is no chart to draw.'
                : `No public price feed for ${asset.symbol} yet. The chart lights up when one exists.`}
            </div>
          ) : chartError && !candles ? (
            <div style={{ height: 180, display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center', justifyContent: 'center', fontFamily: 'DM Sans,sans-serif' }}>
              <div style={{ fontSize: 13, color: '#959595' }}>Chart unavailable right now.</div>
              <div style={{ fontSize: 10, color: '#666', padding: '0 16px', textAlign: 'center' }}>{chartError}</div>
              <button onClick={load} style={{
                height: 38, padding: '0 20px', borderRadius: 24, border: 'none',
                background: 'linear-gradient(135deg,#F0834A,#EC641D)', color: '#fff',
                fontFamily: 'DM Sans,sans-serif', fontSize: 13, fontWeight: 700, cursor: 'pointer',
              }}>Retry</button>
            </div>
          ) : !candles ? (
            <div style={{ height: 180, display: 'flex', alignItems: 'center', justifyContent: 'center',
              color: '#959595', fontFamily: 'DM Sans,sans-serif', fontSize: 13 }}>
              Loading chart...
            </div>
          ) : mode === 'line' ? (
            <LineChart candles={candles} />
          ) : (
            <CandleChart candles={candles} />
          )}

          {/* Ranges + chart type switch */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 6px 2px' }}>
            {Object.keys(RANGES).map((r) => (
              <div key={r} onClick={() => setRange(r)} style={{
                padding: '6px 13px', borderRadius: 20, cursor: 'pointer',
                fontFamily: 'DM Sans,sans-serif', fontSize: 12, fontWeight: 700,
                color: range === r ? '#fff' : '#959595',
                background: range === r ? 'linear-gradient(135deg,#F0834A,#EC641D)' : '#1F1F1F',
              }}>{r}</div>
            ))}
            <div style={{ flex: 1 }} />
            <div onClick={() => setMode(mode === 'line' ? 'candles' : 'line')} title="Switch chart type" style={{
              width: 34, height: 30, borderRadius: 10, background: '#1F1F1F', cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              {mode === 'line' ? (
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <path d="M4 2v12M12 2v12" stroke="#959595" strokeWidth="1.4" />
                  <rect x="2.4" y="5" width="3.2" height="5" rx="0.8" fill="#2ecc71" />
                  <rect x="10.4" y="4" width="3.2" height="6" rx="0.8" fill="#ff5c5c" />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <path d="M1 12L5.5 6L9 9L15 3" stroke="#EC641D" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </div>
          </div>
        </div>

        {/* Actions below the chart */}
        <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
          {actionBtn('↑ Send', () => onNav('send'))}
          {actionBtn('↓ Receive', () => setShowReceive(true))}
          {actionBtn('Buy', () => onNav('swap'), true)}
        </div>

        {/* Balance */}
        <div style={{ background: '#1A1A1A', border: '1px solid rgba(255,255,255,0.05)', borderRadius: 16, padding: 16, marginTop: 18, fontFamily: 'DM Sans,sans-serif' }}>
          <div style={{ fontSize: 11, color: '#959595' }}>Your balance</div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 4 }}>
            <div style={{ fontSize: 20, fontWeight: 700, color: '#fff' }}>{asset.balance}</div>
            <div style={{ fontSize: 14, fontWeight: 600, color: '#fff' }}>{asset.fiat}</div>
          </div>
        </div>

        {/* Range stats */}
        {feed && candles && (
          <div style={{ marginTop: 14, fontFamily: 'DM Sans,sans-serif' }}>
            {[['Network', asset.sub], [`${range} high`, fmtPrice(high)], [`${range} low`, fmtPrice(low)]].map(([label, value]) => (
              <div key={label} style={{ display: 'flex', justifyContent: 'space-between', padding: '9px 0', borderBottom: '1px solid rgba(255,255,255,0.05)', fontSize: 12 }}>
                <span style={{ color: '#959595' }}>{label}</span>
                <span style={{ fontWeight: 600, color: '#fff' }}>{value}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {showReceive && <ReceiveModal chainId={asset.chain} onClose={() => setShowReceive(false)} />}
    </div>
  )
}
