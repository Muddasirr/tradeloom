import { Server } from 'socket.io';
import { config } from '../config.js';
import { verifyAccessToken } from '../lib/auth.js';
import { SYMBOL_MAP } from '../market/symbols.js';
import { events, getBook, quote } from '../engine/exchange.js';

/**
 * Market data is public: anyone can subscribe to a symbol's book and trades.
 * Signed-in sockets also join a private room for their own order updates.
 * Book snapshots are throttled per symbol so a busy book can't flood clients.
 */
export function attachSocket(httpServer) {
  const io = new Server(httpServer, { cors: { origin: config.clientOrigin, credentials: true } });

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (token) {
      try {
        socket.data.userId = verifyAccessToken(token).sub;
      } catch {
        return next(new Error('unauthorized'));
      }
    }
    next();
  });

  io.on('connection', (socket) => {
    if (socket.data.userId) socket.join(`user:${socket.data.userId}`);
    socket.on('subscribe', (symbol, ack) => {
      if (!SYMBOL_MAP.has(symbol)) return ack?.({ ok: false });
      for (const room of socket.rooms) if (room.startsWith('sym:')) socket.leave(room);
      socket.join(`sym:${symbol}`);
      ack?.({ ok: true, book: getBook(symbol).depth(15) });
    });
  });

  const pending = new Map();
  const onBook = (symbol) => {
    if (pending.has(symbol)) return;
    pending.set(symbol, setTimeout(() => {
      pending.delete(symbol);
      io.to(`sym:${symbol}`).emit('book', getBook(symbol).depth(15));
      io.emit('quote', quote(symbol));
    }, 150));
  };
  const onTrades = (symbol, trades) => {
    io.to(`sym:${symbol}`).emit('trades', symbol, trades.map(({ price, qty, takerSide, createdAt, _id }) => ({ _id, price, qty, takerSide, createdAt })));
    for (const t of trades) {
      io.to(`user:${t.buyer}`).emit('fill', { symbol, side: 'buy', price: t.price, qty: t.qty });
      io.to(`user:${t.seller}`).emit('fill', { symbol, side: 'sell', price: t.price, qty: t.qty });
    }
  };
  const onOrders = (orders) => {
    for (const o of orders) io.to(`user:${o.user}`).emit('order', { id: String(o._id), symbol: o.symbol });
  };

  events.on('book', onBook);
  events.on('trades', onTrades);
  events.on('orders', onOrders);
  const close = () => {
    events.off('book', onBook);
    events.off('trades', onTrades);
    events.off('orders', onOrders);
    for (const t of pending.values()) clearTimeout(t);
    return new Promise((resolve) => io.close(() => resolve()));
  };
  return { io, close };
}
