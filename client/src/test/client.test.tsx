import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeStore } from '../store'
import { OrderTicket } from '../components/OrderTicket'
import { OrderBookView } from '../components/OrderBookView'
import { parseRupees, pct, signed, toRupees } from '../lib/format'
import type { Quote } from '../lib/types'

const quote: Quote = {
  symbol: 'INDS', name: 'Indus Cement', ref: 15_250, last: 15_300, change: 50, high: 15_400, low: 15_100,
  volume: 1200, bid: 15_290, ask: 15_310, band: { low: 13_725, high: 16_775 },
}

const renderTicket = (props: Partial<Parameters<typeof OrderTicket>[0]> = {}) =>
  render(
    <Provider store={makeStore()}>
      <OrderTicket quote={quote} cash={1_000_000} shares={50} {...props} />
    </Provider>,
  )

afterEach(() => vi.unstubAllGlobals())

describe('format', () => {
  it('converts paisa to rupees and back', () => {
    expect(toRupees(15_250)).toBe('152.50')
    expect(parseRupees('152.5')).toBe(15_250)
    expect(parseRupees('152.555')).toBeNull()
    expect(parseRupees('0')).toBeNull()
    expect(signed(-1_050)).toBe('−10.50')
    expect(pct(50, 15_250)).toBe('+0.33%')
  })
})

describe('OrderTicket', () => {
  it('estimates cost and blocks orders the account cannot pay for', async () => {
    const user = userEvent.setup()
    renderTicket()
    await user.type(screen.getByLabelText('Price (Rs)'), '150')
    await user.type(screen.getByLabelText('Quantity'), '100')
    expect(screen.getByRole('alert')).toHaveTextContent('Not enough cash')
    expect(screen.getByRole('button', { name: 'Buy INDS' })).toBeDisabled()

    await user.clear(screen.getByLabelText('Quantity'))
    await user.type(screen.getByLabelText('Quantity'), '50')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText('Rs 7,500.00')).toBeInTheDocument()
  })

  it('rejects prices outside the daily band', async () => {
    const user = userEvent.setup()
    renderTicket()
    await user.type(screen.getByLabelText('Price (Rs)'), '200')
    expect(screen.getByRole('alert')).toHaveTextContent("Today's band is 137.25 – 167.75")
  })

  it('stops selling more shares than are free', async () => {
    const user = userEvent.setup()
    renderTicket()
    await user.click(screen.getByRole('button', { name: 'sell' }))
    await user.click(screen.getByLabelText('market'))
    await user.type(screen.getByLabelText('Quantity'), '60')
    expect(screen.getByRole('alert')).toHaveTextContent('You have 50 shares free')
  })

  it('sends the order in paisa and shows the fill', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ order: { qty: 10 }, fills: [{ price: 15_310, qty: 10 }] }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    renderTicket()
    await user.type(screen.getByLabelText('Price (Rs)'), '153.10')
    await user.type(screen.getByLabelText('Quantity'), '10')
    await user.click(screen.getByRole('button', { name: 'Buy INDS' }))

    expect(await screen.findByText('Filled 10 of 10')).toBeInTheDocument()
    const request = (fetchMock.mock.calls[0] as unknown as [Request])[0]
    expect(await request.json()).toEqual({ symbol: 'INDS', side: 'buy', type: 'limit', qty: 10, price: 15_310 })
  })
})

describe('OrderBookView', () => {
  it('shows asks above bids with the spread', () => {
    render(
      <OrderBookView
        last={15_300}
        depth={{
          symbol: 'INDS',
          asks: [{ price: 15_310, qty: 100, orders: 1 }, { price: 15_320, qty: 300, orders: 2 }],
          bids: [{ price: 15_290, qty: 200, orders: 1 }],
        }}
      />,
    )
    const asks = screen.getAllByTestId('ask-level')
    expect(within(asks[0]).getByText('153.20')).toBeInTheDocument()
    expect(within(asks[1]).getByText('153.10')).toBeInTheDocument()
    expect(screen.getByText('spread 0.20')).toBeInTheDocument()
    expect(screen.getAllByTestId('bid-level')).toHaveLength(1)
  })
})
