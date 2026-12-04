import { useState, type FormEvent } from 'react'
import { errorMessage, usePlaceOrderMutation } from '../store'
import { parseRupees, pkr, qty as fmtQty, toRupees } from '../lib/format'
import type { OrderType, Quote, Side } from '../lib/types'

interface Props {
  quote: Quote
  cash: number | undefined
  shares: number | undefined
}

export function OrderTicket({ quote, cash, shares }: Props) {
  const [side, setSide] = useState<Side>('buy')
  const [type, setType] = useState<OrderType>('limit')
  const [price, setPrice] = useState('')
  const [quantity, setQuantity] = useState('')
  const [placeOrder, { isLoading, error, data, reset }] = usePlaceOrderMutation()

  const qty = /^\d+$/.test(quantity) ? Number(quantity) : null
  const limitPrice = type === 'limit' ? parseRupees(price) : null
  // Market buys lock the band ceiling, the worst price they could fill at.
  const unitCost = type === 'limit' ? limitPrice : side === 'buy' ? quote.band.high : quote.bid
  const estimate = qty && unitCost ? qty * unitCost : null

  let problem: string | null = null
  if (type === 'limit' && price && limitPrice === null) problem = 'Enter a price like 152.50'
  else if (limitPrice !== null && (limitPrice < quote.band.low || limitPrice > quote.band.high)) {
    problem = `Today's band is ${toRupees(quote.band.low)} – ${toRupees(quote.band.high)}`
  } else if (quantity && !qty) problem = 'Quantity must be a whole number'
  else if (side === 'buy' && estimate !== null && cash !== undefined && estimate > cash) problem = 'Not enough cash'
  else if (side === 'sell' && qty && shares !== undefined && qty > shares) problem = `You have ${fmtQty(shares)} shares free`

  const canSubmit = !problem && qty !== null && qty > 0 && (type === 'market' || limitPrice !== null) && !isLoading

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!canSubmit) return
    const result = await placeOrder({
      symbol: quote.symbol,
      side,
      type,
      qty: qty!,
      ...(type === 'limit' ? { price: limitPrice! } : {}),
    })
    if ('data' in result) setQuantity('')
  }

  const filled = data?.fills.reduce((s, f) => s + f.qty, 0) ?? 0

  return (
    <form onSubmit={submit} className="panel flex flex-col gap-3 p-4" aria-label="Order ticket">
      <div className="grid grid-cols-2 gap-1 rounded-md bg-black/30 p-1">
        {(['buy', 'sell'] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => { setSide(s); reset() }}
            className={`rounded py-1.5 text-sm font-semibold capitalize transition ${
              side === s ? (s === 'buy' ? 'bg-up text-black' : 'bg-down text-white') : 'text-slate-400 hover:text-white'
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      <div className="flex gap-4 text-sm">
        {(['limit', 'market'] as const).map((t) => (
          <label key={t} className="flex cursor-pointer items-center gap-1.5 capitalize">
            <input type="radio" name="type" checked={type === t} onChange={() => setType(t)} className="accent-sky-400" />
            {t}
          </label>
        ))}
      </div>

      {type === 'limit' && (
        <label className="flex flex-col gap-1 text-xs text-slate-400">
          Price (Rs)
          <input
            inputMode="decimal"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder={toRupees(quote.last)}
            className="num rounded border border-line bg-black/30 px-3 py-2 text-base text-white outline-none focus:border-sky-500"
          />
        </label>
      )}

      <label className="flex flex-col gap-1 text-xs text-slate-400">
        Quantity
        <input
          inputMode="numeric"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          placeholder="0"
          className="num rounded border border-line bg-black/30 px-3 py-2 text-base text-white outline-none focus:border-sky-500"
        />
      </label>

      <div className="flex justify-between text-xs text-slate-400">
        <span>{side === 'buy' ? 'Est. cost' : 'Est. proceeds'}{type === 'market' && side === 'buy' ? ' (max)' : ''}</span>
        <span className="num text-slate-200">{estimate !== null ? pkr(estimate) : '—'}</span>
      </div>

      {problem && <p role="alert" className="text-xs text-down">{problem}</p>}
      {!problem && error && <p role="alert" className="text-xs text-down">{errorMessage(error)}</p>}
      {data && !error && (
        <p className="text-xs text-up">
          {filled > 0 ? `Filled ${fmtQty(filled)} of ${fmtQty(data.order.qty)}` : 'Order placed on the book'}
        </p>
      )}

      <button
        type="submit"
        disabled={!canSubmit}
        className={`rounded-md py-2.5 font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
          side === 'buy' ? 'bg-up text-black hover:brightness-110' : 'bg-down text-white hover:brightness-110'
        }`}
      >
        {isLoading ? 'Sending…' : `${side === 'buy' ? 'Buy' : 'Sell'} ${quote.symbol}`}
      </button>
    </form>
  )
}
