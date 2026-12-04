import { qty, toRupees } from '../lib/format'
import type { Depth, Level } from '../lib/types'

/** Depth ladder: asks on top (best ask nearest the spread), bids below, with size bars. */
export function OrderBookView({ depth, last }: { depth: Depth | undefined; last: number }) {
  const asks = depth ? depth.asks.slice(0, 8).reverse() : []
  const bids = depth ? depth.bids.slice(0, 8) : []
  const max = Math.max(1, ...asks.map((l) => l.qty), ...bids.map((l) => l.qty))
  const spread = depth?.asks[0] && depth?.bids[0] ? depth.asks[0].price - depth.bids[0].price : null

  const row = (l: Level, side: 'bid' | 'ask') => (
    <li key={`${side}-${l.price}`} className="relative grid grid-cols-3 px-3 py-0.5 text-xs" data-testid={`${side}-level`}>
      <span
        className={`absolute inset-y-0 right-0 ${side === 'bid' ? 'bg-up/15' : 'bg-down/15'}`}
        style={{ width: `${(l.qty / max) * 100}%` }}
      />
      <span className={`num relative ${side === 'bid' ? 'text-up' : 'text-down'}`}>{toRupees(l.price)}</span>
      <span className="num relative text-right">{qty(l.qty)}</span>
      <span className="num relative text-right text-slate-500">{l.orders}</span>
    </li>
  )

  return (
    <section className="panel flex flex-col py-2" aria-label="Order book">
      <header className="grid grid-cols-3 px-3 pb-1 text-[11px] uppercase tracking-wide text-slate-500">
        <span>Price</span>
        <span className="text-right">Size</span>
        <span className="text-right">Orders</span>
      </header>
      <ul>{asks.map((l) => row(l, 'ask'))}</ul>
      <div className="my-1 flex items-baseline justify-between border-y border-line px-3 py-1.5">
        <span className="num text-lg font-semibold text-white">{toRupees(last)}</span>
        <span className="num text-xs text-slate-500">spread {spread !== null ? toRupees(spread) : '—'}</span>
      </div>
      <ul>{bids.map((l) => row(l, 'bid'))}</ul>
      {!depth && <p className="px-3 py-6 text-center text-xs text-slate-500">Loading book…</p>}
    </section>
  )
}
