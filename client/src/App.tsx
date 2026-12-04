import { useEffect } from 'react'
import type { User } from './lib/types'
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import {
  api,
  quotesLoaded,
  signedIn,
  signedOut,
  useAppDispatch,
  useAppSelector,
  useLogoutMutation,
  useQuotesQuery,
  useRefreshMutation,
} from './store'
import { useRealtime } from './lib/realtime'
import { qty, toRupees } from './lib/format'
import { AuthPage } from './pages/AuthPage'
import { TradePage } from './pages/TradePage'
import { PortfolioPage } from './pages/PortfolioPage'

let restoring: Promise<{ user: User; accessToken: string } | null> | null = null

export default function App() {
  const dispatch = useAppDispatch()
  const { user, ready } = useAppSelector((s) => s.auth)
  const [refresh] = useRefreshMutation()

  // Restore the session from the refresh cookie on first load. Refresh tokens are
  // single-use, so this must run once even when StrictMode mounts effects twice.
  useEffect(() => {
    restoring ??= refresh().then((r) => r.data ?? null)
    restoring.then((session) => dispatch(session ? signedIn(session) : signedOut()))
  }, [refresh, dispatch])

  if (!ready) return <p className="p-6 text-slate-500">Loading…</p>
  if (!user) return <AuthPage />
  return <Shell />
}

function Shell() {
  const dispatch = useAppDispatch()
  const user = useAppSelector((s) => s.auth.user)!
  const [logout] = useLogoutMutation()
  const symbol = useLocation().pathname.match(/^\/trade\/([A-Za-z]+)/)?.[1]?.toUpperCase() ?? null
  const { connected, fills } = useRealtime(symbol)
  const { data: quotes } = useQuotesQuery()

  useEffect(() => {
    if (quotes) dispatch(quotesLoaded(quotes))
  }, [quotes, dispatch])

  async function signOut() {
    await logout()
    dispatch(api.util.resetApiState())
    dispatch(signedOut())
  }

  const tab = ({ isActive }: { isActive: boolean }) =>
    `rounded px-3 py-1.5 text-sm ${isActive ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-white'}`

  return (
    <div className="mx-auto flex max-w-[1400px] flex-col gap-3 p-3">
      <header className="flex items-center gap-4">
        <span className="text-xl font-bold text-white">trade<span className="text-sky-400">loom</span></span>
        <NavLink to="/trade/INDS" className={() => tab({ isActive: symbol !== null })}>Trade</NavLink>
        <NavLink to="/portfolio" className={tab}>Portfolio</NavLink>
        <span className="ml-auto flex items-center gap-2 text-xs text-slate-400">
          <span className={`h-2 w-2 rounded-full ${connected ? 'bg-up' : 'bg-down'}`} />
          {connected ? 'Live' : 'Reconnecting'}
        </span>
        <span className="text-sm text-slate-300">{user.name}</span>
        <button onClick={signOut} className="text-sm text-slate-400 hover:text-white">Sign out</button>
      </header>

      <Routes>
        <Route path="/trade/:symbol" element={<TradePage />} />
        <Route path="/portfolio" element={<PortfolioPage />} />
        <Route path="*" element={<Navigate to="/trade/INDS" replace />} />
      </Routes>

      <div className="fixed bottom-4 right-4 flex flex-col gap-2" aria-live="polite">
        {fills.map((f) => (
          <div key={f.id} className={`panel border-l-4 px-4 py-2 text-sm ${f.side === 'buy' ? 'border-l-up' : 'border-l-down'}`}>
            {f.side === 'buy' ? 'Bought' : 'Sold'} {qty(f.qty)} {f.symbol} @ Rs {toRupees(f.price)}
          </div>
        ))}
      </div>
    </div>
  )
}
