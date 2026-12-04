import { Link } from 'react-router-dom'
import { usePortfolioQuery } from '../store'
import { pkr, qty, signed, toRupees, tone } from '../lib/format'

const STARTING_EQUITY = 1_000_000 * 100

export function PortfolioPage() {
  const { data, isLoading } = usePortfolioQuery(undefined, { pollingInterval: 5_000 })
  if (isLoading || !data) return <p className="p-6 text-slate-500">Loading portfolio…</p>
  const totalPnl = data.equity - STARTING_EQUITY

  const card = (label: string, value: string, className = 'text-white') => (
    <div className="panel px-4 py-3">
      <div className="text-[11px] uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`num text-xl ${className}`}>{value}</div>
    </div>
  )

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {card('Equity', pkr(data.equity))}
        {card('Cash available', pkr(data.cash))}
        {card('Locked in orders', pkr(data.reserved))}
        {card('Total P&L', signed(totalPnl), tone(totalPnl))}
      </div>
      <section className="panel overflow-x-auto">
        <h2 className="px-4 pt-3 text-sm font-semibold text-white">Positions</h2>
        {data.positions.length === 0 ? (
          <p className="px-4 py-6 text-sm text-slate-500">
            No positions yet. <Link to="/trade/INDS" className="text-sky-400 hover:underline">Place your first trade</Link>.
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2">Symbol</th>
                <th className="text-right">Shares</th>
                <th className="text-right">Avg cost</th>
                <th className="text-right">Last</th>
                <th className="text-right">Value</th>
                <th className="text-right">Unrealised</th>
                <th className="px-4 text-right">Realised</th>
              </tr>
            </thead>
            <tbody>
              {data.positions.map((p) => (
                <tr key={p.symbol} className="border-t border-line">
                  <td className="px-4 py-2">
                    <Link to={`/trade/${p.symbol}`} className="font-medium text-white hover:text-sky-400">{p.symbol}</Link>
                    <div className="text-xs text-slate-500">{p.name}</div>
                  </td>
                  <td className="num text-right">{qty(p.shares)}{p.lockedShares > 0 && <span className="text-slate-500"> ({qty(p.lockedShares)} locked)</span>}</td>
                  <td className="num text-right">{toRupees(p.avgCost)}</td>
                  <td className="num text-right">{toRupees(p.last)}</td>
                  <td className="num text-right">{toRupees(p.marketValue)}</td>
                  <td className={`num text-right ${tone(p.unrealizedPnl)}`}>{signed(p.unrealizedPnl)}</td>
                  <td className={`num px-4 text-right ${tone(p.realizedPnl)}`}>{signed(p.realizedPnl)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
