import React, { useState, useEffect, useMemo, useCallback } from 'react'
import { useWallet } from '../wallet/WalletContext'
import {
  archAccountHex, fetchMarkets, fetchAccount,
  priceUsd, atomsUsd, sizeUnits, change24hPct, maxLeverage,
} from '../wallet/perps'

// Native Arch Prime perps, read-only slice: markets and live prices,
// plus the user's own trading account (balance and positions) read
// by their Nuvra Arch key. No connect step and no other wallets:
// the account is the wallet itself. Orders land in the next slice;
// until then the header keeps a bridge to Arch Prime for funding.

const fmtUsd = (v, digits = 2) =>
  v == null ? '—' : `$${v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
const fmtPrice = (v) => (v == null ? '—' : fmtUsd(v, v < 1 ? 4 : 2))
const fmtPct = (v) => (v == null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`)
const baseSymbol = (s) => (s || '').replace(/-PERP$/, '')

function SectionTitle({ children }) {
  return (
    <div style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 15, fontWeight: 700, color: '#fff', margin: '20px 0 10px' }}>
      {children}
    </div>
  )
}

function AccountCard({ accountState, markets }) {
  const card = {
    background: '#1A1A1A', border: '1px solid rgba(255,255,255,0.05)',
    borderRadius: 16, padding: 16,
  }
  if (accountState.state === 'loading') {
    return <div style={{ ...card, color: '#959595', fontFamily: 'DM Sans,sans-serif', fontSize: 13 }}>Loading your account...</div>
  }
  if (accountState.state === 'error') {
    return (
      <div style={{ ...card, fontFamily: 'DM Sans,sans-serif' }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: '#fff', marginBottom: 4 }}>Account unavailable</div>
        <div style={{ fontSize: 12, color: '#959595', lineHeight: 1.6 }}>
          The Arch Prime testnet exchange is not answering right now. Your funds are not affected. This screen retries on its own.
        </div>
      </div>
    )
  }
  if (accountState.state === 'none') {
    return (
      <div style={{ ...card, fontFamily: 'DM Sans,sans-serif' }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: '#fff', marginBottom: 4 }}>No trading account yet</div>
        <div style={{ fontSize: 12, color: '#959595', lineHeight: 1.6 }}>
          Your Nuvra wallet is your perps account, but it holds no trading balance yet.
          Funding lands in a later slice. For now you can fund on Arch Prime and your
          balance and positions will show here.
        </div>
      </div>
    )
  }
  const a = accountState.account
  const positions = a.positions || []
  return (
    <div style={{ ...card, fontFamily: 'DM Sans,sans-serif' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <div>
          <div style={{ fontSize: 11, color: '#959595', marginBottom: 2 }}>Account value</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: '#fff' }}>{fmtUsd(atomsUsd(a.equity))}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 11, color: '#959595', marginBottom: 2 }}>Free collateral</div>
          <div style={{ fontSize: 14, fontWeight: 600, color: '#fff' }}>{fmtUsd(atomsUsd(a.free_collateral))}</div>
        </div>
      </div>

      <div style={{ borderTop: '1px solid rgba(255,255,255,0.06)', marginTop: 14, paddingTop: 12 }}>
        {positions.length === 0 ? (
          <div style={{ fontSize: 12, color: '#959595' }}>No open positions.</div>
        ) : positions.map((p) => {
          const lotsPerUnit = markets?.find((m) => m.market === p.market)?.lots_per_unit || p.lots_per_unit || 1_000_000
          const size = sizeUnits(p.size, lotsPerUnit)
          const pnl = atomsUsd(p.unrealized_pnl)
          const long = p.size >= 0
          return (
            <div key={`${p.market}-${p.opened_fill_id}`} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0' }}>
              <div style={{
                fontSize: 10, fontWeight: 700, padding: '3px 8px', borderRadius: 20,
                color: long ? '#2ecc71' : '#ff5c5c',
                background: long ? 'rgba(46,204,113,0.12)' : 'rgba(255,92,92,0.12)',
              }}>
                {long ? 'LONG' : 'SHORT'}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#fff' }}>{baseSymbol(p.symbol)}</div>
                <div style={{ fontSize: 11, color: '#959595' }}>
                  {size == null ? '—' : Math.abs(size).toLocaleString('en-US', { maximumFractionDigits: 6 })} @ {fmtPrice(priceUsd(p.entry_price, lotsPerUnit))}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: pnl >= 0 ? '#2ecc71' : '#ff5c5c' }}>
                  {pnl == null ? '—' : `${pnl >= 0 ? '+' : '−'}${fmtUsd(Math.abs(pnl)).slice(0)}`}
                </div>
                <div style={{ fontSize: 11, color: '#959595' }}>mark {fmtPrice(priceUsd(p.mark_price, lotsPerUnit))}</div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default function PerpsScreen({ onBack }) {
  const { addresses } = useWallet()
  const [markets, setMarkets] = useState(null)
  const [marketsError, setMarketsError] = useState(false)
  const [accountState, setAccountState] = useState({ state: 'loading' })
  const [search, setSearch] = useState('')

  const accountHex = useMemo(
    () => archAccountHex(addresses?.['arch-testnet']),
    [addresses],
  )

  const load = useCallback(async () => {
    try {
      const m = await fetchMarkets()
      setMarkets(m)
      setMarketsError(false)
    } catch {
      setMarketsError(true)
    }
    if (accountHex) {
      try {
        setAccountState(await fetchAccount(accountHex))
      } catch {
        setAccountState({ state: 'error' })
      }
    } else {
      setAccountState({ state: 'none' })
    }
  }, [accountHex])

  useEffect(() => {
    load()
    const t = setInterval(load, 5000)
    return () => clearInterval(t)
  }, [load])

  const filtered = useMemo(() => {
    if (!markets) return []
    const q = search.trim().toUpperCase()
    return markets
      .filter((m) => !q || m.symbol.includes(q))
      .sort((a, b) => (b.volume_24h || 0) - (a.volume_24h || 0))
  }, [markets, search])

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
        <img src="/discover/icon_arch_prime.png" alt="Arch Prime" style={{ width: 32, height: 32, borderRadius: 10, objectFit: 'cover' }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 16, fontWeight: 700, color: '#fff' }}>Arch Prime Perps</div>
        </div>
        <div style={{
          fontSize: 10, fontWeight: 700, color: '#EC641D', background: 'rgba(236,100,29,0.12)',
          padding: '4px 10px', borderRadius: 20, fontFamily: 'DM Sans,sans-serif',
        }}>
          READ ONLY
        </div>
      </div>

      <div className="scroll-body" style={{ padding: '6px 20px 28px' }}>
        <SectionTitle>Your account</SectionTitle>
        <AccountCard accountState={accountState} markets={markets} />

        <SectionTitle>Markets</SectionTitle>
        <div style={{ fontSize: 11, color: '#959595', fontFamily: 'DM Sans,sans-serif', margin: '-4px 0 12px' }}>
          Live mainnet prices. Your account above stays on testnet.
        </div>
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8, background: '#1F1F1F',
          borderRadius: 24, padding: '0 14px', height: 42, marginBottom: 12, boxSizing: 'border-box',
        }}>
          <input
            placeholder="Search markets"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', color: '#fff', fontFamily: 'DM Sans,sans-serif', fontSize: 13, minWidth: 0 }}
          />
        </div>

        {marketsError && !markets ? (
          <div style={{
            background: '#1A1A1A', border: '1px solid rgba(255,255,255,0.05)', borderRadius: 16,
            padding: 16, fontFamily: 'DM Sans,sans-serif',
          }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: '#fff', marginBottom: 4 }}>Markets unavailable</div>
            <div style={{ fontSize: 12, color: '#959595', lineHeight: 1.6 }}>
              The Arch Prime exchange is not answering right now. This screen refreshes on its own, or tap below to retry now.
            </div>
            <button onClick={load} style={{
              marginTop: 12, height: 42, padding: '0 22px', borderRadius: 24, border: 'none',
              background: 'linear-gradient(135deg,#F0834A,#EC641D)', color: '#fff',
              fontFamily: 'DM Sans,sans-serif', fontSize: 13, fontWeight: 700, cursor: 'pointer',
            }}>
              Retry
            </button>
          </div>
        ) : !markets ? (
          <div style={{ color: '#959595', fontFamily: 'DM Sans,sans-serif', fontSize: 13, padding: '12px 0' }}>
            Loading markets...
          </div>
        ) : filtered.length === 0 ? (
          <div style={{ color: '#959595', fontFamily: 'DM Sans,sans-serif', fontSize: 13, padding: '12px 0' }}>
            No markets match your search.
          </div>
        ) : filtered.map((m) => {
          const change = change24hPct(m)
          const lev = maxLeverage(m)
          return (
            <div key={m.market} style={{
              display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px',
              background: '#1A1A1A', border: '1px solid rgba(255,255,255,0.05)',
              borderRadius: 16, marginBottom: 10, fontFamily: 'DM Sans,sans-serif',
            }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: '#fff' }}>{baseSymbol(m.symbol)}</div>
                <div style={{ fontSize: 11, color: '#959595' }}>
                  {lev ? `up to ${lev}x` : 'perpetual'}
                  {m.funding_rate_ppm_per_hour != null
                    ? ` · funding ${(m.funding_rate_ppm_per_hour / 10000).toFixed(4)}%/h`
                    : ''}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: '#fff' }}>
                  {fmtPrice(priceUsd(m.mark_price, m.lots_per_unit))}
                </div>
                <div style={{ fontSize: 11, fontWeight: 600, color: change == null ? '#959595' : change >= 0 ? '#2ecc71' : '#ff5c5c' }}>
                  {fmtPct(change)} 24h
                </div>
              </div>
            </div>
          )
        })}

        <div style={{ fontSize: 11, color: '#666', fontFamily: 'DM Sans,sans-serif', lineHeight: 1.6, marginTop: 16, textAlign: 'center' }}>
          Read only for now. Placing orders inside Nuvra lands in the next slice.
          <br />
          <span
            onClick={() => window.open('https://app.arch.network/trade', '_blank')}
            style={{ color: '#EC641D', cursor: 'pointer' }}
          >
            Open Arch Prime in a tab
          </span>
        </div>
      </div>
    </div>
  )
}
