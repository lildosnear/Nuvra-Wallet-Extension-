import React, { useState, useEffect, useMemo, useCallback } from 'react'
import { useWallet } from '../wallet/WalletContext'
import {
  archAccountHex, fetchMarkets, fetchAccount, fetchCandles,
  priceUsd, atomsUsd, sizeUnits, change24hPct, maxLeverage,
} from '../wallet/perps'

// Native Arch Prime perps, read-only slice: markets and live prices,
// plus the user's own trading account (balance and positions) read
// by their Nuvra Arch key. No connect step and no other wallets:
// the account is the wallet itself. Orders land in the next slice;
// until then the header keeps a bridge to Arch Prime for funding.

const fmtUsd = (v, digits = 2) =>
  v == null ? '—' : `$${v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
const MARKET_ICONS = new Set(["AAOI", "AAPL", "AAVE", "ABBV", "ACN", "ADA", "ADBE", "AERO", "AKAM", "ALAB", "AMAT", "AMC", "AMD", "AMGN", "AMZN", "ANET", "ANT", "APLD", "APP", "APT", "ARB", "ARM", "ARTY", "ASML", "ASTER", "ASTS", "AVAX", "AVGO", "AXTI", "BABA", "BAC", "BCH", "BE", "BITO", "BMNR", "BNB", "BRKB", "BTC", "BWET", "BX", "BYD", "BZ", "CAT", "CBRS", "CCJ", "CEG", "CIEN", "CL", "COHR", "COIN", "COST", "CRCL", "CRDO", "CRM", "CRML", "CRWD", "CRWV", "CSCO", "CVNA", "DDOG", "DELL", "DIS", "DJT", "DKNG", "DOGE", "EBAY", "EIDO", "ENA", "EQT", "ETH", "ETN", "EWJ", "EWT", "EWY", "EWZ", "EWZS", "FARTCOIN", "FF", "FIL", "FLEX", "FLNC", "FRHC", "GDX", "GEV", "GLW", "GME", "GOOGL", "GPRO", "GRASS", "GS", "GTLB", "HD", "HIMS", "HOOD", "HPE", "HUT", "HYPE", "IBIT", "IBKR", "IBM", "IGV", "INJ", "INTC", "INTW", "IONQ", "IREN", "IWM", "JNJ", "JPM", "JUP", "KLAC", "KO", "KORU", "KSTR", "LINK", "LIT", "LITE", "LLY", "LRCX", "LTC", "MARA", "MCD", "MDB", "MDT", "MELI", "META", "MP", "MRK", "MRNA", "MRVL", "MSFT", "MSTR", "MSTU", "MU", "MUU", "MVLL", "NBIS", "NEAR", "NET", "NFLX", "NKE", "NOK", "NOW", "NU", "NVDA", "NVDL", "NVO", "OKLO", "ONDO", "ONDS", "OP", "ORCL", "OXY", "PANW", "PATH", "PAXG", "PAYP", "PDD", "PENG", "PFE", "PLTR", "PYPL", "QCOM", "QQQ", "RDDT", "RDW", "RIVN", "RKLB", "RUM", "SHOP", "SKDD", "SKHY", "SKUU", "SKY", "SMCI", "SMH", "SMR", "SNDK", "SNOW", "SNPS", "SNXX", "SOFI", "SOL", "SONY", "SOXL", "SOXS", "SOXX", "SPCX", "SPY", "SQQQ", "STM", "STRC", "STRK", "SUI", "TAO", "TBT", "TEAM", "TEM", "TER", "TIA", "TMF", "TQQQ", "TSLA", "TSLL", "TSM", "TTWO", "TWST", "TXN", "TZA", "UBER", "UNH", "UNI", "URNM", "USAR", "UVXY", "V", "VIRTUAL", "VKTX", "VRT", "VST", "VVV", "WDC", "WEN", "WLD", "WMT", "XBI", "XLE", "XMR", "XOM", "XRP", "ZCSH", "ZEC", "ZM", "ZRO", "ZS"])

const CRYPTO = new Set(['BTC','ETH','SOL','ZEC','XRP','HYPE','NEAR','BNB','DOGE','ENA','ADA','SUI','UNI','PAXG','AAVE','LINK','INJ','AVAX','WLD','TAO','LTC','BCH','XMR','FIL','ANT','ARB','OP','JUP','TIA','ONDO','VIRTUAL','FARTCOIN','GRASS','ZRO','ASTER','AERO','APT','STRK','SKY','VVV','LIT','ZAMA','USELESS','MARSCOIN','GIGADEV','RAYSOL','RIVER','LYTE','MOONSHOT','TAKE'])

function MarketIcon({ symbol, size = 32 }) {
  const base = baseSymbol(symbol)
  if (MARKET_ICONS.has(base)) {
    return (
      <img src={`/perps/${base}.png`} alt={base} style={{
        width: size, height: size, borderRadius: '50%', objectFit: 'cover',
        flexShrink: 0,
      }} />
    )
  }
  return (
    <div style={{
      width: size, height: size, borderRadius: '50%', flexShrink: 0,
      background: '#2A2A2A', color: '#fff',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontFamily: 'DM Sans,sans-serif', fontWeight: 700, fontSize: size * 0.32,
    }}>{base.slice(0, 2)}</div>
  )
}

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


// ── Market detail with candlestick chart ─────────────────────────────
const INTERVALS = ['15m', '1h', '4h', '1d']

function CandleChart({ candles, lotsPerUnit }) {
  const W = 335, H = 190, PAD = 8
  if (!candles || candles.length === 0) {
    return (
      <div style={{ height: H, display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: '#959595', fontFamily: 'DM Sans,sans-serif', fontSize: 13 }}>
        No chart data yet.
      </div>
    )
  }
  const highs = candles.map((c) => priceUsd(c.h, lotsPerUnit))
  const lows = candles.map((c) => priceUsd(c.l, lotsPerUnit))
  const max = Math.max(...highs), min = Math.min(...lows)
  const span = max - min || 1
  const y = (v) => PAD + ((max - v) / span) * (H - PAD * 2)
  const step = W / candles.length
  const bodyW = Math.max(2, step * 0.62)
  const last = priceUsd(candles[candles.length - 1].c, lotsPerUnit)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', display: 'block' }}>
      <line x1="0" x2={W} y1={y(last)} y2={y(last)} stroke="rgba(255,255,255,0.18)" strokeDasharray="3 4" strokeWidth="1" />
      {candles.map((c, i) => {
        const o = priceUsd(c.o, lotsPerUnit), cl = priceUsd(c.c, lotsPerUnit)
        const up = cl >= o
        const color = up ? '#2ecc71' : '#ff5c5c'
        const x = i * step + step / 2
        const top = y(Math.max(o, cl)), bottom = y(Math.min(o, cl))
        return (
          <g key={c.t}>
            <line x1={x} x2={x} y1={y(priceUsd(c.h, lotsPerUnit))} y2={y(priceUsd(c.l, lotsPerUnit))} stroke={color} strokeWidth="1" />
            <rect x={x - bodyW / 2} y={top} width={bodyW} height={Math.max(1.5, bottom - top)} fill={color} rx="1" />
          </g>
        )
      })}
    </svg>
  )
}

function StatRow({ label, value }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '9px 0',
      borderBottom: '1px solid rgba(255,255,255,0.05)', fontFamily: 'DM Sans,sans-serif' }}>
      <div style={{ fontSize: 12, color: '#959595' }}>{label}</div>
      <div style={{ fontSize: 12, fontWeight: 600, color: '#fff' }}>{value}</div>
    </div>
  )
}

function MarketDetail({ market, onBack }) {
  const [interval, setInterval_] = useState('1h')
  const [candles, setCandles] = useState(null)
  const [chartError, setChartError] = useState(false)

  const loadCandles = useCallback(async () => {
    try {
      setCandles(await fetchCandles(market.market, interval))
      setChartError(false)
    } catch {
      setChartError(true)
    }
  }, [market.market, interval])

  useEffect(() => {
    setCandles(null)
    loadCandles()
    const t = setInterval(loadCandles, 30000)
    return () => clearInterval(t)
  }, [loadCandles])

  const change = change24hPct(market)
  const lev = maxLeverage(market)
  const oiUsd = (lots) => fmtUsd(atomsUsd((lots || 0) * (market.mark_price || 0)), 0)

  return (
    <div className="scroll-body" style={{ padding: '6px 20px 28px' }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 8 }}>
        <div>
          <div style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 20, fontWeight: 700, color: '#fff' }}>
            {baseSymbol(market.symbol)} <span style={{ color: '#959595', fontSize: 13, fontWeight: 600 }}>PERP</span>
          </div>
          <div style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 24, fontWeight: 700, color: '#fff', marginTop: 2 }}>
            {fmtPrice(priceUsd(market.mark_price, market.lots_per_unit))}
          </div>
        </div>
        <div style={{ fontFamily: 'DM Sans,sans-serif', fontSize: 13, fontWeight: 700,
          color: change == null ? '#959595' : change >= 0 ? '#2ecc71' : '#ff5c5c' }}>
          {fmtPct(change)} 24h
        </div>
      </div>

      <div style={{ background: '#1A1A1A', border: '1px solid rgba(255,255,255,0.05)',
        borderRadius: 16, padding: '14px 10px 8px', marginTop: 16 }}>
        {chartError && !candles ? (
          <div style={{ height: 190, display: 'flex', flexDirection: 'column', gap: 10,
            alignItems: 'center', justifyContent: 'center', fontFamily: 'DM Sans,sans-serif' }}>
            <div style={{ fontSize: 13, color: '#959595' }}>Chart unavailable right now.</div>
            <button onClick={loadCandles} style={{
              height: 38, padding: '0 20px', borderRadius: 24, border: 'none',
              background: 'linear-gradient(135deg,#F0834A,#EC641D)', color: '#fff',
              fontFamily: 'DM Sans,sans-serif', fontSize: 13, fontWeight: 700, cursor: 'pointer',
            }}>Retry</button>
          </div>
        ) : !candles ? (
          <div style={{ height: 190, display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: '#959595', fontFamily: 'DM Sans,sans-serif', fontSize: 13 }}>
            Loading chart...
          </div>
        ) : (
          <CandleChart candles={candles} lotsPerUnit={market.lots_per_unit} />
        )}
        <div style={{ display: 'flex', gap: 8, padding: '8px 6px 4px' }}>
          {INTERVALS.map((iv) => (
            <div key={iv} onClick={() => setInterval_(iv)} style={{
              padding: '6px 14px', borderRadius: 20, cursor: 'pointer',
              fontFamily: 'DM Sans,sans-serif', fontSize: 12, fontWeight: 700,
              color: interval === iv ? '#fff' : '#959595',
              background: interval === iv ? 'linear-gradient(135deg,#F0834A,#EC641D)' : '#1F1F1F',
            }}>{iv}</div>
          ))}
        </div>
      </div>

      <div style={{ marginTop: 14 }}>
        <StatRow label="24h high" value={fmtPrice(priceUsd(market.high_24h, market.lots_per_unit))} />
        <StatRow label="24h low" value={fmtPrice(priceUsd(market.low_24h, market.lots_per_unit))} />
        <StatRow label="24h volume" value={market.volume_24h == null ? '—' : fmtUsd(atomsUsd(market.volume_24h), 0)} />
        <StatRow label="Funding (hourly)" value={market.funding_rate_ppm_per_hour == null ? '—' : `${(market.funding_rate_ppm_per_hour / 10000).toFixed(4)}%`} />
        <StatRow label="Max leverage" value={lev ? `${lev}x` : '—'} />
        <StatRow label="Long open interest" value={oiUsd(market.long_lots)} />
        <StatRow label="Short open interest" value={oiUsd(market.short_lots)} />
      </div>

      <div style={{ fontSize: 11, color: '#666', fontFamily: 'DM Sans,sans-serif', lineHeight: 1.6, marginTop: 16, textAlign: 'center' }}>
        Live mainnet prices, read only. Placing orders inside Nuvra lands in the next slice.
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
  const [tab, setTab] = useState('All')
  const [favs, setFavs] = useState(() => {
    try { return new Set(JSON.parse(localStorage.getItem('nuvra:perps:favs') || '[]')) } catch { return new Set() }
  })
  const toggleFav = (sym) => setFavs((prev) => {
    const next = new Set(prev)
    if (next.has(sym)) next.delete(sym); else next.add(sym)
    try { localStorage.setItem('nuvra:perps:favs', JSON.stringify([...next])) } catch {}
    return next
  })
  const [selectedMarketId, setSelectedMarketId] = useState(null)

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
    const byTab = markets.filter((m) => tab === 'All' || (tab === 'Favorites' ? favs.has(m.symbol) : (tab === 'Crypto') === CRYPTO.has(baseSymbol(m.symbol))))
    return markets
      .filter((m) => !q || m.symbol.includes(q))
      .sort((a, b) => (b.volume_24h || 0) - (a.volume_24h || 0))
  }, [markets, search, tab, favs])

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: '#101010', position: 'relative', overflow: 'hidden' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 20px 4px', flexShrink: 0 }}>
        <div onClick={() => selectedMarketId != null ? setSelectedMarketId(null) : onBack()} style={{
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
      </div>

      {selectedMarketId != null && markets?.find((m) => m.market === selectedMarketId) ? (
        <MarketDetail
          market={markets.find((m) => m.market === selectedMarketId)}
          onBack={() => setSelectedMarketId(null)}
        />
      ) : (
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
            placeholder="Search assets"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', color: '#fff', fontFamily: 'DM Sans,sans-serif', fontSize: 13, minWidth: 0 }}
          />
        </div>

        <div style={{
          display: 'flex', gap: 6, marginBottom: 4, overflowX: 'auto', paddingBottom: 4,
          fontFamily: 'DM Sans,sans-serif',
        }}>
          <button disabled title="Spot lands when Arch opens the spot API" style={{
            border: 'none', borderRadius: 8, padding: '6px 12px', fontSize: 12, fontWeight: 600,
            fontFamily: 'DM Sans,sans-serif', background: '#1F1F1F', color: '#666', flexShrink: 0,
          }}>Spot</button>
          <button style={{
            border: 'none', borderRadius: 8, padding: '6px 12px', fontSize: 12, fontWeight: 600,
            fontFamily: 'DM Sans,sans-serif', background: '#2E2E2E', color: '#fff', flexShrink: 0, cursor: 'pointer',
          }}>Perps</button>
          {['All', 'Favorites', 'Crypto', 'TradFi'].map((t) => (
            <button key={t} onClick={() => setTab(t)} style={{
              border: 'none', cursor: 'pointer', borderRadius: 8, padding: '6px 12px', flexShrink: 0,
              fontSize: 12, fontWeight: 600, fontFamily: 'DM Sans,sans-serif',
              background: tab === t ? '#2E2E2E' : '#1F1F1F',
              color: tab === t ? '#fff' : '#959595',
            }}>{t}</button>
          ))}
        </div>
        <div style={{
          display: 'flex', alignItems: 'center', gap: 10, padding: '6px 4px',
          fontFamily: 'DM Sans,sans-serif', fontSize: 11, color: '#959595',
        }}>
          <div style={{ width: 16 }} />
          <div style={{ flex: 1 }}>Asset</div>
          <div style={{ width: 92, textAlign: 'right' }}>Price</div>
          <div style={{ width: 64, textAlign: 'right' }}>24h</div>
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
            <div key={m.market} onClick={() => setSelectedMarketId(m.market)} style={{
              display: 'flex', alignItems: 'center', gap: 10, padding: '10px 4px', cursor: 'pointer',
              borderBottom: '1px solid rgba(255,255,255,0.04)', fontFamily: 'DM Sans,sans-serif',
            }}>
              <div onClick={(e) => { e.stopPropagation(); toggleFav(m.symbol) }} style={{
                width: 16, textAlign: 'center', fontSize: 14, lineHeight: 1,
                color: favs.has(m.symbol) ? '#EC641D' : '#666',
              }}>{favs.has(m.symbol) ? '★' : '☆'}</div>
              <MarketIcon symbol={m.symbol} size={28} />
              <div style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 600, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {m.symbol}
              </div>
              <div style={{ width: 92, textAlign: 'right', fontSize: 13, fontWeight: 600, color: '#fff' }}>
                {fmtPrice(priceUsd(m.mark_price, m.lots_per_unit))}
              </div>
              <div style={{ width: 64, textAlign: 'right', fontSize: 12, fontWeight: 600, color: change == null ? '#959595' : change >= 0 ? '#16C784' : '#F6465D' }}>
                {fmtPct(change)}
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
      )}
    </div>
  )
}
