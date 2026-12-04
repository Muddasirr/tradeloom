import { EventEmitter } from 'node:events';
import mongoose from 'mongoose';
import { config } from '../config.js';
import { Holding, Order, Trade, User } from '../models/index.js';
import { SYMBOLS, SYMBOL_MAP, priceBand } from '../market/symbols.js';
import { notFound, unprocessable } from '../lib/errors.js';
import { OrderBook } from './orderBook.js';

/**
 * The exchange owns one order book per symbol and serialises all matching for a
 * symbol through a per-symbol queue, so two orders can never match against the same
 * resting liquidity at once. It runs in a single Node process; scaling out would mean
 * sharding symbols across processes.
 *
 * Invariants (covered by the test suite):
 *  - cash + reserved, summed over all users, never changes: trades only move money.
 *  - qty + reservedQty, summed over all holders of a symbol, never changes.
 *  - a user's reserved cash always equals what their open buy orders have locked.
 */
export const events = new EventEmitter();
events.setMaxListeners(50);

const books = new Map();
const queues = new Map();
const market = new Map();

export function resetExchange() {
  books.clear();
  queues.clear();
  market.clear();
  for (const s of SYMBOLS) {
    books.set(s.symbol, new OrderBook(s.symbol));
    market.set(s.symbol, { ref: s.refPrice, last: s.refPrice, volume: 0, high: s.refPrice, low: s.refPrice });
  }
}
resetExchange();

function serialise(symbol, task) {
  const run = (queues.get(symbol) ?? Promise.resolve()).then(task);
  queues.set(symbol, run.catch(() => {}));
  return run;
}

export function bandFor(symbol) {
  return priceBand(market.get(symbol).ref, config.priceBand);
}

export function getBook(symbol) {
  const book = books.get(symbol);
  if (!book) throw notFound(`Unknown symbol ${symbol}`);
  return book;
}

export function quote(symbol) {
  const m = market.get(symbol);
  const book = books.get(symbol);
  return {
    symbol,
    name: SYMBOL_MAP.get(symbol).name,
    ref: m.ref,
    last: m.last,
    change: m.last - m.ref,
    high: m.high,
    low: m.low,
    volume: m.volume,
    bid: book.bestBid(),
    ask: book.bestAsk(),
    band: bandFor(symbol),
  };
}

export const quotes = () => SYMBOLS.map((s) => quote(s.symbol));

/** Rebuilds the in-memory books from open orders, oldest first, after a restart. */
export async function loadBooks() {
  resetExchange();
  const open = await Order.find({ status: { $in: ['open', 'partial'] }, type: 'limit' }).sort({ createdAt: 1, _id: 1 });
  for (const o of open) books.get(o.symbol)?.add(toEntry(o));
  for (const s of SYMBOLS) {
    const last = await Trade.findOne({ symbol: s.symbol }).sort({ createdAt: -1 });
    if (last) Object.assign(market.get(s.symbol), { last: last.price, high: last.price, low: last.price });
  }
}

function toEntry(o) {
  return {
    id: String(o._id),
    userId: String(o.user),
    side: o.side,
    price: o.price,
    remaining: o.qty - o.filledQty,
    reservePerUnit: o.reservePerUnit,
  };
}

async function inTransaction(fn) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

export async function placeOrder(userId, { symbol, side, type, price = null, qty }) {
  if (!SYMBOL_MAP.has(symbol)) throw notFound(`Unknown symbol ${symbol}`);
  const band = bandFor(symbol);
  if (type === 'limit' && (price < band.low || price > band.high)) {
    throw unprocessable('outside_price_band', `Price must be between ${band.low} and ${band.high} paisa today`);
  }
  const reservePerUnit = side === 'buy' ? (type === 'limit' ? price : band.high) : 0;

  // Lock the money or shares and record the order in one transaction. The conditional
  // filters ($gte) make concurrent orders from the same user unable to overspend.
  const order = await inTransaction(async (session) => {
    if (side === 'buy') {
      const cost = reservePerUnit * qty;
      const res = await User.updateOne(
        { _id: userId, cash: { $gte: cost } },
        { $inc: { cash: -cost, reserved: cost } },
        { session },
      );
      if (res.modifiedCount === 0) throw unprocessable('insufficient_funds', 'Not enough cash for this order');
    } else {
      const res = await Holding.updateOne(
        { user: userId, symbol, qty: { $gte: qty } },
        { $inc: { qty: -qty, reservedQty: qty } },
        { session },
      );
      if (res.modifiedCount === 0) throw unprocessable('insufficient_shares', 'Not enough shares for this order');
    }
    const [created] = await Order.create(
      [{ user: userId, symbol, side, type, price: type === 'limit' ? price : null, qty, reservePerUnit }],
      { session },
    );
    return created;
  });

  return serialise(symbol, () => match(order));
}

async function match(order) {
  const book = getBook(order.symbol);
  const taker = toEntry(order);
  const { fills, remaining } = book.previewMatch(taker);
  const restsOnBook = order.type === 'limit' && remaining > 0;
  const filledQty = order.qty - remaining;
  const status = remaining === 0 ? 'filled' : restsOnBook ? (filledQty > 0 ? 'partial' : 'open') : 'cancelled';

  const trades = await inTransaction(async (session) => {
    const made = [];
    for (const fill of fills) made.push(await settle(order, taker, fill, session));
    await Order.updateOne({ _id: order._id }, { $set: { filledQty, status } }, { session });
    // A market order never rests: release whatever it reserved for the unfilled part.
    if (!restsOnBook && remaining > 0) await release(taker, order.symbol, remaining, session);
    return made;
  });

  book.applyFills(fills);
  if (restsOnBook) book.add({ ...taker, remaining });

  recordTrades(order.symbol, trades);
  events.emit('orders', [
    { ...order.toObject(), filledQty, status },
    ...fills.map(({ maker }) => ({ _id: maker.id, user: maker.userId, symbol: order.symbol })),
  ]);
  events.emit('book', order.symbol);
  return { order: { ...order.toObject(), filledQty, status }, trades };
}

async function settle(order, taker, { maker, qty, price }, session) {
  const [buy, sell] = taker.side === 'buy' ? [taker, maker] : [maker, taker];
  const cost = qty * price;

  // The buyer locked reservePerUnit per share and pays the (possibly lower) trade price.
  const unlock = qty * buy.reservePerUnit;
  await User.updateOne({ _id: buy.userId }, { $inc: { reserved: -unlock, cash: unlock - cost } }, { session });
  await Holding.updateOne(
    { user: buy.userId, symbol: order.symbol },
    { $inc: { qty, costBasis: cost } },
    { upsert: true, session },
  );

  const held = await Holding.findOne({ user: sell.userId, symbol: order.symbol }).session(session);
  const soldCost = Math.round((held.costBasis * qty) / (held.qty + held.reservedQty));
  await Holding.updateOne(
    { _id: held._id },
    { $inc: { reservedQty: -qty, costBasis: -soldCost, realizedPnl: cost - soldCost } },
    { session },
  );
  await User.updateOne({ _id: sell.userId }, { $inc: { cash: cost } }, { session });

  const makerFilled = { $inc: { filledQty: qty }, $set: { status: maker.remaining === qty ? 'filled' : 'partial' } };
  await Order.updateOne({ _id: maker.id }, makerFilled, { session });

  const [trade] = await Trade.create(
    [{
      symbol: order.symbol,
      price,
      qty,
      buyOrder: buy.id,
      sellOrder: sell.id,
      buyer: buy.userId,
      seller: sell.userId,
      takerSide: taker.side,
    }],
    { session },
  );
  return trade;
}

async function release(entry, symbol, qty, session) {
  if (entry.side === 'buy') {
    const amount = qty * entry.reservePerUnit;
    await User.updateOne({ _id: entry.userId }, { $inc: { reserved: -amount, cash: amount } }, { session });
  } else {
    await Holding.updateOne({ user: entry.userId, symbol }, { $inc: { reservedQty: -qty, qty } }, { session });
  }
}

function recordTrades(symbol, trades) {
  if (!trades.length) return;
  const m = market.get(symbol);
  for (const t of trades) {
    m.last = t.price;
    m.volume += t.qty;
    m.high = Math.max(m.high, t.price);
    m.low = Math.min(m.low, t.price);
  }
  events.emit('trades', symbol, trades.map((t) => t.toObject()));
}

export async function cancelOrder(userId, orderId) {
  const order = await Order.findOne({ _id: orderId, user: userId });
  if (!order) throw notFound('Order not found');
  return serialise(order.symbol, async () => {
    const book = getBook(order.symbol);
    const entry = book.get(String(order._id));
    if (!entry) throw unprocessable('not_open', 'Order is no longer open');
    await inTransaction(async (session) => {
      await Order.updateOne({ _id: order._id }, { $set: { status: 'cancelled' } }, { session });
      await release(entry, order.symbol, entry.remaining, session);
    });
    book.remove(entry.id);
    const updated = await Order.findById(order._id).lean();
    events.emit('orders', [updated]);
    events.emit('book', order.symbol);
    return updated;
  });
}

/** Used by the simulator to move the reference price it quotes around. */
export function lastPrice(symbol) {
  return market.get(symbol).last;
}
