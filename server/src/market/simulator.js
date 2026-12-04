import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { Holding, Order, User } from '../models/index.js';
import { SYMBOLS } from './symbols.js';
import { bandFor, cancelOrder, lastPrice, placeOrder } from '../engine/exchange.js';

/**
 * Two bots keep the market alive so a new user always has someone to trade with:
 *  - a market maker that quotes a five-level ladder around a drifting fair price
 *  - a noise trader that sends small market orders, which prints trades on the tape
 * Both are ordinary users and go through the same exchange code as everyone else.
 */
const BOT_CASH = 5_000_000_000 * 100;
const BOT_SHARES = 50_000_000;

async function ensureBot(email, name) {
  let bot = await User.findOne({ email });
  if (!bot) {
    bot = await User.create({
      email,
      name,
      isBot: true,
      cash: BOT_CASH,
      passwordHash: await bcrypt.hash(crypto.randomUUID(), 4),
    });
    await Holding.insertMany(
      SYMBOLS.map((s) => ({ user: bot._id, symbol: s.symbol, qty: BOT_SHARES, costBasis: BOT_SHARES * s.refPrice })),
    );
  }
  return String(bot._id);
}

// Box-Muller standard normal.
const gaussian = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

export async function startSimulator({ tickMs }) {
  const maker = await ensureBot('market-maker@bots.tradeloom', 'Market Maker');
  const noise = await ensureBot('noise-trader@bots.tradeloom', 'Noise Trader');
  const fair = new Map(SYMBOLS.map((s) => [s.symbol, lastPrice(s.symbol)]));
  let stopped = false;
  let running = false;

  async function requote(symbol) {
    const band = bandFor(symbol);
    // Geometric random walk, kept inside 90% of the band so quotes stay valid.
    const drifted = fair.get(symbol) * Math.exp(0.0015 * gaussian());
    const mid = Math.round(Math.min(Math.max(drifted, band.low * 1.01), band.high * 0.99));
    fair.set(symbol, mid);

    // Post the new ladder before pulling the old one, so the book never goes empty.
    const stale = await Order.find({ user: maker, symbol, status: { $in: ['open', 'partial'] } }).select('_id');

    const step = Math.max(1, Math.round(mid * 0.0008));
    for (let level = 1; level <= 5; level++) {
      const qty = 100 * (1 + Math.floor(Math.random() * 10));
      await placeOrder(maker, { symbol, side: 'buy', type: 'limit', price: mid - step * level, qty });
      await placeOrder(maker, { symbol, side: 'sell', type: 'limit', price: mid + step * level, qty });
    }
    for (const o of stale) await cancelOrder(maker, o._id).catch(() => {});
    if (Math.random() < 0.5) {
      const side = Math.random() < 0.5 ? 'buy' : 'sell';
      await placeOrder(noise, { symbol, side, type: 'market', qty: 10 * (1 + Math.floor(Math.random() * 30)) });
    }
  }

  const timer = setInterval(async () => {
    if (running || stopped) return;
    running = true;
    try {
      for (const { symbol } of SYMBOLS) await requote(symbol);
    } catch (err) {
      console.error('simulator tick failed:', err.message);
    } finally {
      running = false;
    }
  }, tickMs);

  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
