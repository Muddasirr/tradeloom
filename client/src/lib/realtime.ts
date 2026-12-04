import { useEffect, useRef, useState } from 'react'
import { io, type Socket } from 'socket.io-client'
import {
  api,
  bookUpdated,
  quoteUpdated,
  tradesPrinted,
  useAppDispatch,
  useAppSelector,
} from '../store'
import type { Depth, Quote, Side, TapeTrade } from './types'

export interface FillNotice {
  id: number
  symbol: string
  side: Side
  price: number
  qty: number
}

/**
 * One socket for the whole app. It reconnects with the new access token after a
 * refresh, re-subscribes to the symbol on screen, and feeds pushes into Redux.
 */
export function useRealtime(symbol: string | null) {
  const dispatch = useAppDispatch()
  const token = useAppSelector((s) => s.auth.accessToken)
  const socketRef = useRef<Socket | null>(null)
  const [connected, setConnected] = useState(false)
  const [fills, setFills] = useState<FillNotice[]>([])

  useEffect(() => {
    const socket = io({ auth: token ? { token } : {}, transports: ['websocket'] })
    socketRef.current = socket
    socket.on('connect', () => setConnected(true))
    socket.on('disconnect', () => setConnected(false))
    socket.on('quote', (q: Quote) => dispatch(quoteUpdated(q)))
    socket.on('book', (d: Depth) => dispatch(bookUpdated(d)))
    socket.on('trades', (tradeSymbol: string, trades: TapeTrade[]) => dispatch(tradesPrinted({ symbol: tradeSymbol, trades })))
    socket.on('order', () => dispatch(api.util.invalidateTags(['Orders', 'Portfolio'])))
    socket.on('fill', (f: Omit<FillNotice, 'id'>) => {
      const notice = { ...f, id: Date.now() + Math.random() }
      setFills((all) => [notice, ...all].slice(0, 4))
      setTimeout(() => setFills((all) => all.filter((x) => x.id !== notice.id)), 5000)
    })
    return () => {
      socket.close()
      socketRef.current = null
    }
  }, [token, dispatch])

  useEffect(() => {
    const socket = socketRef.current
    if (!socket || !symbol) return
    const subscribe = () => {
      socket.emit('subscribe', symbol, (res: { ok: boolean; book?: Depth }) => {
        if (res.ok && res.book) dispatch(bookUpdated(res.book))
      })
    }
    if (socket.connected) subscribe()
    socket.on('connect', subscribe)
    return () => {
      socket.off('connect', subscribe)
    }
  }, [symbol, token, dispatch])

  return { connected, fills }
}
