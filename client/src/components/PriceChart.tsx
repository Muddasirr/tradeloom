import { useEffect, useRef, useState } from 'react'
import {
  CandlestickSeries,
  ColorType,
  HistogramSeries,
  createChart,
  type CandlestickData,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from 'lightweight-charts'
import { useCandlesQuery } from '../store'

const INTERVALS = { '1m': 60, '5m': 300, '15m': 900 } as const
type Interval = keyof typeof INTERVALS

/** Candles from the API, with the newest candle kept live from the socket's last price. */
export function PriceChart({ symbol, last }: { symbol: string; last: number }) {
  const [interval, setInterval] = useState<Interval>('1m')
  const { data } = useCandlesQuery({ symbol, interval }, { pollingInterval: 15_000 })
  const host = useRef<HTMLDivElement>(null)
  const chart = useRef<IChartApi | null>(null)
  const candles = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const volume = useRef<ISeriesApi<'Histogram'> | null>(null)
  const current = useRef<CandlestickData<UTCTimestamp> | null>(null)

  useEffect(() => {
    if (!host.current) return
    const c = createChart(host.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: '#8b97a6', attributionLogo: false },
      grid: { vertLines: { color: '#1a2129' }, horzLines: { color: '#1a2129' } },
      rightPriceScale: { borderColor: '#222a33' },
      timeScale: { borderColor: '#222a33', timeVisible: true, secondsVisible: false },
      localization: { priceFormatter: (p: number) => p.toFixed(2) },
    })
    candles.current = c.addSeries(CandlestickSeries, {
      upColor: '#16c784', downColor: '#ea3943', borderVisible: false, wickUpColor: '#16c784', wickDownColor: '#ea3943',
    })
    volume.current = c.addSeries(HistogramSeries, {
      priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false,
    })
    c.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } })
    chart.current = c
    return () => {
      c.remove()
      chart.current = null
    }
  }, [])

  useEffect(() => {
    if (!data || !candles.current || !volume.current) return
    const rows = data.map((k) => ({
      time: Math.floor(k.time / 1000) as UTCTimestamp,
      open: k.open / 100,
      high: k.high / 100,
      low: k.low / 100,
      close: k.close / 100,
    }))
    candles.current.setData(rows)
    volume.current.setData(data.map((k) => ({
      time: Math.floor(k.time / 1000) as UTCTimestamp,
      value: k.volume,
      color: k.close >= k.open ? 'rgba(22,199,132,.35)' : 'rgba(234,57,67,.35)',
    })))
    current.current = rows.at(-1) ?? null
  }, [data])

  useEffect(() => {
    if (!candles.current) return
    const step = INTERVALS[interval]
    const bucket = (Math.floor(Date.now() / 1000 / step) * step) as UTCTimestamp
    const price = last / 100
    const prev = current.current
    const next = prev && prev.time === bucket
      ? { ...prev, high: Math.max(prev.high, price), low: Math.min(prev.low, price), close: price }
      : { time: bucket, open: prev?.close ?? price, high: price, low: price, close: price }
    if (prev && next.time < prev.time) return
    candles.current.update(next)
    current.current = next
  }, [last, interval])

  return (
    <section className="panel flex min-h-[340px] flex-col" aria-label="Price chart">
      <div className="flex gap-1 border-b border-line px-3 py-2">
        {(Object.keys(INTERVALS) as Interval[]).map((i) => (
          <button
            key={i}
            onClick={() => setInterval(i)}
            className={`rounded px-2 py-0.5 text-xs ${interval === i ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-white'}`}
          >
            {i}
          </button>
        ))}
      </div>
      <div ref={host} className="min-h-0 flex-1" />
    </section>
  )
}
