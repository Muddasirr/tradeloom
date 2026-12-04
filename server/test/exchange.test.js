import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Holding, Order, Trade, User } from '../src/models/index.js';
import { bandFor, cancelOrder, getBook, loadBooks, placeOrder } from '../src/engine/exchange.js';
import { account, makeUser, resetDb, startDb, stopDb } from './helpers.js';

const S = 'INDS'; // reference price 15_250 paisa, band 13_725..16_775

beforeAll(startDb, 60_000);
afterAll(stopDb);
beforeEach(resetDb);

describe('settlement', () => {
  it('trades at the resting price and refunds the buyer the difference', async () => {
    const seller = await makeUser({ shares: { [S]: 100 } });
    const buyer = await makeUser({ cash: 2_000_000 });

    await placeOrder(seller, { symbol: S, side: 'sell', type: 'limit', price: 15_000, qty: 100 });
    expect(await account(seller, S)).toMatchObject({ qty: 0, reservedQty: 100 });

    const { order, trades } = await placeOrder(buyer, { symbol: S, side: 'buy', type: 'limit', price: 15_100, qty: 60 });
    expect(order.status).toBe('filled');
    expect(trades.map((t) => [t.price, t.qty])).toEqual([[15_000, 60]]);

    // Buyer reserved 60 * 15_100 but pays 60 * 15_000.
    expect(await account(buyer, S)).toMatchObject({ cash: 2_000_000 - 900_000, reserved: 0, qty: 60 });
    expect(await account(seller, S)).toMatchObject({ cash: 900_000, qty: 0, reservedQty: 40 });
    expect((await Order.findOne({ user: seller })).status).toBe('partial');
  });

  it('tracks average cost and realised profit', async () => {
    const a = await makeUser({ cash: 10_000_000 });
    const b = await makeUser({ cash: 10_000_000, shares: { [S]: 100 } });
    await placeOrder(b, { symbol: S, side: 'sell', type: 'limit', price: 14_000, qty: 100 });
    await placeOrder(a, { symbol: S, side: 'buy', type: 'market', qty: 100 });
    await placeOrder(b, { symbol: S, side: 'buy', type: 'limit', price: 15_000, qty: 40 });
    await placeOrder(a, { symbol: S, side: 'sell', type: 'market', qty: 40 });

    const { holding } = await account(a, S);
    expect(holding).toMatchObject({ qty: 60, costBasis: 60 * 14_000, realizedPnl: 40 * 1_000 });
  });

  it('releases the unfilled part of a market order', async () => {
    const seller = await makeUser({ shares: { [S]: 10 } });
    const buyer = await makeUser({ cash: 10_000_000 });
    await placeOrder(seller, { symbol: S, side: 'sell', type: 'limit', price: 15_000, qty: 10 });

    const { order } = await placeOrder(buyer, { symbol: S, side: 'buy', type: 'market', qty: 50 });
    expect(order).toMatchObject({ status: 'cancelled', filledQty: 10 });
    expect(await account(buyer, S)).toMatchObject({ cash: 10_000_000 - 150_000, reserved: 0, qty: 10 });
    expect(getBook(S).bids).toHaveLength(0);
  });

  it('returns reserved cash and shares on cancel', async () => {
    const user = await makeUser({ cash: 1_000_000, shares: { [S]: 30 } });
    const { order: buy } = await placeOrder(user, { symbol: S, side: 'buy', type: 'limit', price: 14_000, qty: 50 });
    const { order: sell } = await placeOrder(user, { symbol: S, side: 'sell', type: 'limit', price: 16_000, qty: 30 });
    expect(await account(user, S)).toMatchObject({ cash: 300_000, reserved: 700_000, qty: 0, reservedQty: 30 });

    await cancelOrder(user, buy._id);
    await cancelOrder(user, sell._id);
    expect(await account(user, S)).toMatchObject({ cash: 1_000_000, reserved: 0, qty: 30, reservedQty: 0 });
    await expect(cancelOrder(user, buy._id)).rejects.toMatchObject({ status: 422 });
  });

  it('rejects orders outside the daily price band and orders it cannot pay for', async () => {
    const user = await makeUser({ cash: 100_000 });
    const { high } = bandFor(S);
    await expect(placeOrder(user, { symbol: S, side: 'buy', type: 'limit', price: high + 1, qty: 1 }))
      .rejects.toMatchObject({ code: 'outside_price_band' });
    await expect(placeOrder(user, { symbol: S, side: 'buy', type: 'limit', price: 15_000, qty: 10 }))
      .rejects.toMatchObject({ code: 'insufficient_funds' });
    await expect(placeOrder(user, { symbol: S, side: 'sell', type: 'limit', price: 15_000, qty: 1 }))
      .rejects.toMatchObject({ code: 'insufficient_shares' });
    expect(await Order.countDocuments()).toBe(0);
  });

  it('rebuilds the book from open orders after a restart', async () => {
    const user = await makeUser({ cash: 10_000_000 });
    await placeOrder(user, { symbol: S, side: 'buy', type: 'limit', price: 14_000, qty: 5 });
    await placeOrder(user, { symbol: S, side: 'buy', type: 'limit', price: 14_500, qty: 7 });
    await loadBooks();
    expect(getBook(S).depth().bids).toEqual([
      { price: 14_500, qty: 7, orders: 1 },
      { price: 14_000, qty: 5, orders: 1 },
    ]);
  });
});

describe('concurrency', () => {
  it('never lets parallel orders spend the same money twice', async () => {
    // Enough cash for exactly 10 of these orders.
    const user = await makeUser({ cash: 10 * 15_000 * 10 });
    const results = await Promise.allSettled(
      Array.from({ length: 25 }, () => placeOrder(user, { symbol: S, side: 'buy', type: 'limit', price: 15_000, qty: 10 })),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(10);
    expect(results.filter((r) => r.status === 'rejected').every((r) => r.reason.code === 'insufficient_funds')).toBe(true);
    expect(await account(user)).toMatchObject({ cash: 0, reserved: 1_500_000 });
    expect(getBook(S).depth().bids).toEqual([{ price: 15_000, qty: 100, orders: 10 }]);
  });

  it('conserves money and shares through hundreds of random concurrent orders', async () => {
    const traders = [];
    for (let i = 0; i < 6; i++) traders.push(await makeUser({ cash: 50_000_000, shares: { [S]: 2_000 } }));
    const totals = async () => {
      const [money] = await User.aggregate([{ $group: { _id: null, sum: { $sum: { $add: ['$cash', '$reserved'] } } } }]);
      const [shares] = await Holding.aggregate([{ $group: { _id: null, sum: { $sum: { $add: ['$qty', '$reservedQty'] } } } }]);
      return { money: money.sum, shares: shares.sum };
    };
    const before = await totals();

    const { low, high } = bandFor(S);
    const rand = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
    const orders = Array.from({ length: 300 }, () => {
      const market = Math.random() < 0.2;
      return placeOrder(traders[rand(0, traders.length - 1)], {
        symbol: S,
        side: Math.random() < 0.5 ? 'buy' : 'sell',
        type: market ? 'market' : 'limit',
        price: market ? undefined : rand(Math.max(low, 14_800), Math.min(high, 15_700)),
        qty: rand(1, 120),
      });
    });
    await Promise.allSettled(orders);

    expect(await Trade.countDocuments()).toBeGreaterThan(20);
    expect(await totals()).toEqual(before);

    // Every user's reserved cash equals what their resting buy orders still lock.
    for (const id of traders) {
      const open = await Order.find({ user: id, side: 'buy', status: { $in: ['open', 'partial'] } });
      const locked = open.reduce((s, o) => s + (o.qty - o.filledQty) * o.reservePerUnit, 0);
      expect((await account(id)).reserved).toBe(locked);
    }
    // The in-memory book agrees with the database.
    const book = getBook(S);
    const resting = await Order.find({ symbol: S, status: { $in: ['open', 'partial'] } });
    expect(book.bids.length + book.asks.length).toBe(resting.length);
  }, 60_000);
});
