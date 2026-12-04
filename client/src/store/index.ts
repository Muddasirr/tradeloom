import { configureStore, createSlice, type PayloadAction } from '@reduxjs/toolkit'
import {
  createApi,
  fetchBaseQuery,
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
} from '@reduxjs/toolkit/query/react'
import { useDispatch, useSelector } from 'react-redux'
import type { Candle, Depth, NewOrder, Order, Portfolio, Quote, TapeTrade, User } from '../lib/types'

// ---------- auth ----------
interface AuthState {
  user: User | null
  accessToken: string | null
  ready: boolean
}

const authSlice = createSlice({
  name: 'auth',
  initialState: { user: null, accessToken: null, ready: false } as AuthState,
  reducers: {
    signedIn: (state, { payload }: PayloadAction<{ user: User; accessToken: string }>) => {
      state.user = payload.user
      state.accessToken = payload.accessToken
      state.ready = true
    },
    signedOut: (state) => {
      state.user = null
      state.accessToken = null
      state.ready = true
    },
  },
})
export const { signedIn, signedOut } = authSlice.actions

// ---------- live market data pushed over the socket ----------
interface MarketState {
  quotes: Record<string, Quote>
  books: Record<string, Depth>
  tape: Record<string, TapeTrade[]>
}

const marketSlice = createSlice({
  name: 'market',
  initialState: { quotes: {}, books: {}, tape: {} } as MarketState,
  reducers: {
    quotesLoaded: (state, { payload }: PayloadAction<Quote[]>) => {
      for (const q of payload) state.quotes[q.symbol] = q
    },
    quoteUpdated: (state, { payload }: PayloadAction<Quote>) => {
      state.quotes[payload.symbol] = payload
    },
    bookUpdated: (state, { payload }: PayloadAction<Depth>) => {
      state.books[payload.symbol] = payload
    },
    tradesPrinted: (state, { payload }: PayloadAction<{ symbol: string; trades: TapeTrade[] }>) => {
      const tape = state.tape[payload.symbol] ?? []
      state.tape[payload.symbol] = [...[...payload.trades].reverse(), ...tape].slice(0, 60)
    },
    tapeLoaded: (state, { payload }: PayloadAction<{ symbol: string; trades: TapeTrade[] }>) => {
      state.tape[payload.symbol] = payload.trades
    },
  },
})
export const { quotesLoaded, quoteUpdated, bookUpdated, tradesPrinted, tapeLoaded } = marketSlice.actions

// ---------- REST ----------
const rawBaseQuery = fetchBaseQuery({
  baseUrl: `${window.location.origin}/api`,
  credentials: 'include',
  prepareHeaders: (headers, { getState }) => {
    const token = (getState() as RootState).auth.accessToken
    if (token) headers.set('authorization', `Bearer ${token}`)
    return headers
  },
})

let refreshing: Promise<boolean> | null = null

/** On a 401, swap the refresh cookie for a new access token once, then retry. */
const baseQuery: BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError> = async (args, api, extra) => {
  let result = await rawBaseQuery(args, api, extra)
  const url = typeof args === 'string' ? args : args.url
  if (result.error?.status === 401 && !url.startsWith('/auth/')) {
    refreshing ??= (async () => {
      const refreshed = await rawBaseQuery({ url: '/auth/refresh', method: 'POST' }, api, extra)
      if (refreshed.data) api.dispatch(signedIn(refreshed.data as { user: User; accessToken: string }))
      else api.dispatch(signedOut())
      return Boolean(refreshed.data)
    })().finally(() => {
      refreshing = null
    })
    if (await refreshing) result = await rawBaseQuery(args, api, extra)
  }
  return result
}

type Session = { user: User; accessToken: string }

export const api = createApi({
  reducerPath: 'api',
  baseQuery,
  tagTypes: ['Orders', 'Portfolio'],
  endpoints: (b) => ({
    register: b.mutation<Session, { name: string; email: string; password: string }>({
      query: (body) => ({ url: '/auth/register', method: 'POST', body }),
    }),
    login: b.mutation<Session, { email: string; password: string }>({
      query: (body) => ({ url: '/auth/login', method: 'POST', body }),
    }),
    refresh: b.mutation<Session, void>({ query: () => ({ url: '/auth/refresh', method: 'POST' }) }),
    logout: b.mutation<void, void>({ query: () => ({ url: '/auth/logout', method: 'POST' }) }),
    quotes: b.query<Quote[], void>({ query: () => '/market/quotes' }),
    candles: b.query<Candle[], { symbol: string; interval: string }>({
      query: ({ symbol, interval }) => `/market/${symbol}/candles?interval=${interval}&limit=200`,
    }),
    trades: b.query<TapeTrade[], string>({ query: (symbol) => `/market/${symbol}/trades` }),
    orders: b.query<Order[], 'open' | 'all'>({
      query: (status) => `/orders?status=${status}`,
      providesTags: ['Orders'],
    }),
    portfolio: b.query<Portfolio, void>({ query: () => '/portfolio', providesTags: ['Portfolio'] }),
    placeOrder: b.mutation<{ order: Order; fills: { price: number; qty: number }[] }, NewOrder>({
      query: (body) => ({ url: '/orders', method: 'POST', body }),
      invalidatesTags: ['Orders', 'Portfolio'],
    }),
    cancelOrder: b.mutation<Order, string>({
      query: (id) => ({ url: `/orders/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Orders', 'Portfolio'],
    }),
  }),
})

export const {
  useRegisterMutation,
  useLoginMutation,
  useRefreshMutation,
  useLogoutMutation,
  useQuotesQuery,
  useCandlesQuery,
  useTradesQuery,
  useOrdersQuery,
  usePortfolioQuery,
  usePlaceOrderMutation,
  useCancelOrderMutation,
} = api

export function makeStore() {
  return configureStore({
    reducer: { auth: authSlice.reducer, market: marketSlice.reducer, [api.reducerPath]: api.reducer },
    middleware: (getDefault) => getDefault().concat(api.middleware),
  })
}

export const store = makeStore()
export type AppStore = ReturnType<typeof makeStore>
export type RootState = ReturnType<AppStore['getState']>
export type AppDispatch = AppStore['dispatch']
export const useAppDispatch = useDispatch.withTypes<AppDispatch>()
export const useAppSelector = useSelector.withTypes<RootState>()

/** Pulls a readable message out of an RTK Query error. */
export function errorMessage(error: unknown): string | null {
  if (!error) return null
  const data = (error as FetchBaseQueryError).data as { message?: string; fields?: { message: string }[] } | undefined
  return data?.fields?.[0]?.message ?? data?.message ?? 'Something went wrong'
}
