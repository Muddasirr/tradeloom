import { Router } from 'express';
import mongoose from 'mongoose';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { Holding, Order, Trade, User } from '../models/index.js';
import { SYMBOLS } from '../market/symbols.js';
import { cancelOrder, getBook, placeOrder, quote, quotes } from '../engine/exchange.js';
import { badRequest, notFound } from '../lib/errors.js';
import { asyncRoute, requireAuth, validate } from '../middleware/index.js';

export const market = Router();
export const trading = Router();

const symbolParam = (req) => {
  const symbol = String(req.params.symbol).toUpperCase();
  getBook(symbol); // 404s on unknown symbols
  return symbol;
};

market.get('/symbols', (_req, res) => res.json(SYMBOLS.map(({ symbol, name }) => ({ symbol, name }))));
market.get('/quotes', (_req, res) => res.json(quotes()));
market.get('/:symbol/quote', (req, res) => res.json(quote(symbolParam(req))));
market.get('/:symbol/book', (req, res) => res.json(getBook(symbolParam(req)).depth(15)));

market.get('/:symbol/trades', asyncRoute(async (req, res) => {
  const trades = await Trade.find({ symbol: symbolParam(req) })
    .sort({ createdAt: -1 })
    .limit(50)
    .select('price qty takerSide createdAt')
    .lean();
  res.json(trades);
}));

const INTERVALS = { '1m': 1, '5m': 5, '15m': 15 };
const candleQuery = z.object({
  interval: z.enum(['1m', '5m', '15m']).default('1m'),
  limit: z.coerce.number().int().min(10).max(500).default(120),
});

// OHLCV candles straight from the trade log with an aggregation pipeline.
market.get('/:symbol/candles', validate(candleQuery, 'query'), asyncRoute(async (req, res) => {
  const { interval, limit } = req.valid;
  const minutes = INTERVALS[interval];
  const since = new Date(Date.now() - minutes * limit * 60_000);
  const candles = await Trade.aggregate([
    { $match: { symbol: symbolParam(req), createdAt: { $gte: since } } },
    { $sort: { createdAt: 1, _id: 1 } },
    {
      $group: {
        _id: { $dateTrunc: { date: '$createdAt', unit: 'minute', binSize: minutes } },
        open: { $first: '$price' },
        high: { $max: '$price' },
        low: { $min: '$price' },
        close: { $last: '$price' },
        volume: { $sum: '$qty' },
      },
    },
    { $sort: { _id: 1 } },
    { $project: { _id: 0, time: { $toLong: '$_id' }, open: 1, high: 1, low: 1, close: 1, volume: 1 } },
  ]);
  res.json(candles);
}));

trading.use(requireAuth);
trading.use(rateLimit({
  windowMs: 60_000,
  limit: 300,
  keyGenerator: (req) => req.user.id,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
}));

const orderSchema = z
  .object({
    symbol: z.string().trim().toUpperCase(),
    side: z.enum(['buy', 'sell']),
    type: z.enum(['limit', 'market']),
    price: z.number().int().positive().optional(),
    qty: z.number().int().min(1).max(1_000_000),
  })
  .refine((o) => o.type === 'market' || o.price !== undefined, { message: 'Limit orders need a price', path: ['price'] });

trading.post('/orders', validate(orderSchema), asyncRoute(async (req, res) => {
  const { order, trades } = await placeOrder(req.user.id, req.valid);
  res.status(201).json({ order, fills: trades.map((t) => ({ price: t.price, qty: t.qty })) });
}));

const listQuery = z.object({ status: z.enum(['open', 'all']).default('open') });
trading.get('/orders', validate(listQuery, 'query'), asyncRoute(async (req, res) => {
  const filter = { user: req.user.id };
  if (req.valid.status === 'open') filter.status = { $in: ['open', 'partial'] };
  res.json(await Order.find(filter).sort({ createdAt: -1 }).limit(100).lean());
}));

trading.delete('/orders/:id', asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw badRequest('invalid_id', 'Invalid order id');
  res.json(await cancelOrder(req.user.id, req.params.id));
}));

trading.get('/portfolio', asyncRoute(async (req, res) => {
  const user = await User.findById(req.user.id).lean();
  if (!user) throw notFound('Account not found');
  const holdings = await Holding.find({ user: req.user.id }).lean();
  const positions = holdings
    .filter((h) => h.qty + h.reservedQty > 0 || h.realizedPnl !== 0)
    .map((h) => {
      const shares = h.qty + h.reservedQty;
      const { last, name } = quote(h.symbol);
      const marketValue = shares * last;
      return {
        symbol: h.symbol,
        name,
        shares,
        lockedShares: h.reservedQty,
        avgCost: shares ? Math.round(h.costBasis / shares) : 0,
        last,
        marketValue,
        unrealizedPnl: marketValue - h.costBasis,
        realizedPnl: h.realizedPnl,
      };
    });
  const invested = positions.reduce((s, p) => s + p.marketValue, 0);
  res.json({
    cash: user.cash,
    reserved: user.reserved,
    invested,
    equity: user.cash + user.reserved + invested,
    positions,
  });
}));
