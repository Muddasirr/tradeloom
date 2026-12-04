import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { tapeLoaded, useAppDispatch, useAppSelector, useCancelOrderMutation, useOrdersQuery, useTradesQuery } from '../store'
import { pct, qty, toRupees, tone } from '../lib/format'
import type { Quote } from '../lib/types'

export function TickerStrip({ active }: { active: string }) {
  const quotes = Object.values(useAppSelector((s) => s.market.quotes))
  return (
    <nav className="flex gap-2 overflow-x-auto" aria-label="Symbols">
      {quotes.map((q) => (
        <Link
          key={q.symbol}
          to={`/trade/${q.symbol}`}
          className={`panel min-w-[150px] px-3 py-2 transition hover:border-sky-700 ${q.symbol === active ? 'border-sky-600' : ''}`}
        >
          <div className="flex items-baseline justify-between">
            <span className="font-semibold text-white">{q.symbol}</span>
            <span className={`num text-xs ${tone(q.change)}`}>{pct(q.change, q.ref)}</span>
          </div>
          <div className="num text-sm text-slate-300">{toRupees(q.last)}</div>
        </Link>
      ))}
    </nav>
  )
}

export function QuoteHeader({ quote }: { quote: Quote }) {
  const stat = (label: string, value: string) => (
    <div>
      <div className="text-[11px] uppercase tracking-wide text-slate-500">{label}</div>
      <div className="num text-sm">{value}</div>
    </div>
  )
  return (
    <div className="panel flex flex-wrap items-center gap-x-8 gap-y-2 px-4 py-3">
      <div>
        <h1 className="text-lg font-semibold text-white">{quote.symbol} <span className="text-sm font-normal text-slate-400">{quote.name}</span></h1>
        <div className="flex items-baseline gap-2">
          <span className="num text-2xl text-white">{toRupees(quote.last)}</span>
          <span className={`num text-sm ${tone(quote.change)}`}>{pct(quote.change, quote.ref)}</span>
        </div>
      </div>
      {stat('Bid', quote.bid ? toRupees(quote.bid) : '—')}
      {stat('Ask', quote.ask ? toRupees(quote.ask) : '—')}
      {stat('High', toRupees(quote.high))}
      {stat('Low', toRupees(quote.low))}
      {stat('Volume', qty(quote.volume))}
      {stat('Band', `${toRupees(quote.band.low)} – ${toRupees(quote.band.high)}`)}
    </div>
  )
}

export function TradeTape({ symbol }: { symbol: string }) {
  const dispatch = useAppDispatch()
  const { data } = useTradesQuery(symbol)
  useEffect(() => {
    if (data) dispatch(tapeLoaded({ symbol, trades: data }))
  }, [data, symbol, dispatch])
  const tape = useAppSelector((s) => s.market.tape[symbol]) ?? []
  return (
    <section className="panel flex min-h-0 flex-col py-2" aria-label="Recent trades">
      <h2 className="px-3 pb-1 text-[11px] uppercase tracking-wide text-slate-500">Trades</h2>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {tape.map((t) => (
          <li key={t._id} className="grid grid-cols-3 px-3 py-0.5 text-xs">
            <span className={`num ${t.takerSide === 'buy' ? 'text-up' : 'text-down'}`}>{toRupees(t.price)}</span>
            <span className="num text-right">{qty(t.qty)}</span>
            <span className="num text-right text-slate-500">{new Date(t.createdAt).toLocaleTimeString()}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function OpenOrders() {
  const { data = [] } = useOrdersQuery('open')
  const [cancel, { isLoading }] = useCancelOrderMutation()
  return (
    <section className="panel overflow-x-auto" aria-label="Open orders">
      <h2 className="px-4 pt-3 text-sm font-semibold text-white">Open orders</h2>
      {data.length === 0 ? (
        <p className="px-4 py-4 text-sm text-slate-500">No open orders.</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-[11px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2">Symbol</th><th>Side</th><th className="text-right">Price</th>
              <th className="text-right">Filled</th><th className="px-4 text-right" />
            </tr>
          </thead>
          <tbody>
            {data.map((o) => (
              <tr key={o._id} className="border-t border-line">
                <td className="px-4 py-2 font-medium">{o.symbol}</td>
                <td className={o.side === 'buy' ? 'text-up' : 'text-down'}>{o.side}</td>
                <td className="num text-right">{o.price !== null ? toRupees(o.price) : 'MKT'}</td>
                <td className="num text-right">{qty(o.filledQty)} / {qty(o.qty)}</td>
                <td className="px-4 text-right">
                  <button disabled={isLoading} onClick={() => cancel(o._id)} className="text-xs text-slate-400 hover:text-down">
                    Cancel
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
