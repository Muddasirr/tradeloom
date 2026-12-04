import { Navigate, useParams } from 'react-router-dom'
import { useAppSelector, usePortfolioQuery } from '../store'
import { OrderTicket } from '../components/OrderTicket'
import { OrderBookView } from '../components/OrderBookView'
import { PriceChart } from '../components/PriceChart'
import { OpenOrders, QuoteHeader, TickerStrip, TradeTape } from '../components/Panels'

export function TradePage() {
  const symbol = (useParams().symbol ?? 'INDS').toUpperCase()
  const quote = useAppSelector((s) => s.market.quotes[symbol])
  const depth = useAppSelector((s) => s.market.books[symbol])
  const quotesLoaded = useAppSelector((s) => Object.keys(s.market.quotes).length > 0)
  const { data: portfolio } = usePortfolioQuery()

  if (quotesLoaded && !quote) return <Navigate to="/trade/INDS" replace />
  if (!quote) return <p className="p-6 text-slate-500">Loading market…</p>

  const position = portfolio?.positions.find((p) => p.symbol === symbol)
  const freeShares = position ? position.shares - position.lockedShares : 0

  return (
    <div className="flex flex-col gap-3">
      <TickerStrip active={symbol} />
      <QuoteHeader quote={quote} />
      <div className="grid gap-3 lg:grid-cols-[1fr_260px_280px]">
        <PriceChart symbol={symbol} last={quote.last} />
        <OrderBookView depth={depth} last={quote.last} />
        <div className="flex flex-col gap-3">
          <OrderTicket quote={quote} cash={portfolio?.cash} shares={portfolio ? freeShares : undefined} />
          <div className="h-56"><TradeTape symbol={symbol} /></div>
        </div>
      </div>
      <OpenOrders />
    </div>
  )
}
