export type Side = 'buy' | 'sell'
export type OrderType = 'limit' | 'market'

export interface User {
  id: string
  name: string
  email: string
}

export interface Quote {
  symbol: string
  name: string
  ref: number
  last: number
  change: number
  high: number
  low: number
  volume: number
  bid: number | null
  ask: number | null
  band: { low: number; high: number }
}

export interface Level {
  price: number
  qty: number
  orders: number
}

export interface Depth {
  symbol: string
  bids: Level[]
  asks: Level[]
}

export interface Order {
  _id: string
  symbol: string
  side: Side
  type: OrderType
  price: number | null
  qty: number
  filledQty: number
  status: 'open' | 'partial' | 'filled' | 'cancelled'
  createdAt: string
}

export interface TapeTrade {
  _id: string
  price: number
  qty: number
  takerSide: Side
  createdAt: string
}

export interface Candle {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export interface Position {
  symbol: string
  name: string
  shares: number
  lockedShares: number
  avgCost: number
  last: number
  marketValue: number
  unrealizedPnl: number
  realizedPnl: number
}

export interface Portfolio {
  cash: number
  reserved: number
  invested: number
  equity: number
  positions: Position[]
}

export interface NewOrder {
  symbol: string
  side: Side
  type: OrderType
  price?: number
  qty: number
}
