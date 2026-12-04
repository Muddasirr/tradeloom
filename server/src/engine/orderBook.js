/**
 * In-memory limit order book for one symbol, with price-time priority.
 *
 * Entries: { id, userId, side, price, remaining, reservePerUnit }
 * bids are sorted best (highest) first, asks best (lowest) first. Within a price
 * level, earlier orders come first because new orders are inserted after equal prices.
 *
 * Matching is split in two so the caller can settle fills in a database transaction
 * before touching the book: previewMatch() computes fills without mutating anything,
 * and applyFills() commits them once the transaction has succeeded.
 */
export class OrderBook {
  constructor(symbol) {
    this.symbol = symbol;
    this.bids = [];
    this.asks = [];
  }

  #sideOf(side) {
    return side === 'buy' ? this.bids : this.asks;
  }

  add(entry) {
    const levels = this.#sideOf(entry.side);
    const better = entry.side === 'buy' ? (x) => x.price < entry.price : (x) => x.price > entry.price;
    const at = levels.findIndex(better);
    if (at === -1) levels.push(entry);
    else levels.splice(at, 0, entry);
  }

  remove(id) {
    for (const levels of [this.bids, this.asks]) {
      const at = levels.findIndex((e) => e.id === id);
      if (at !== -1) return levels.splice(at, 1)[0];
    }
    return null;
  }

  get(id) {
    return this.bids.find((e) => e.id === id) ?? this.asks.find((e) => e.id === id) ?? null;
  }

  /** price === null means a market order: it crosses any resting price. */
  previewMatch(taker) {
    const resting = taker.side === 'buy' ? this.asks : this.bids;
    const fills = [];
    let remaining = taker.remaining;
    for (const maker of resting) {
      if (remaining === 0) break;
      if (taker.price !== null) {
        const crosses = taker.side === 'buy' ? maker.price <= taker.price : maker.price >= taker.price;
        if (!crosses) break;
      }
      // Self-trade prevention: a user's order never fills against their own resting order.
      if (maker.userId === taker.userId) continue;
      const qty = Math.min(remaining, maker.remaining);
      fills.push({ maker, qty, price: maker.price });
      remaining -= qty;
    }
    return { fills, remaining };
  }

  applyFills(fills) {
    for (const { maker, qty } of fills) {
      maker.remaining -= qty;
      if (maker.remaining === 0) this.remove(maker.id);
    }
  }

  bestBid() {
    return this.bids[0]?.price ?? null;
  }

  bestAsk() {
    return this.asks[0]?.price ?? null;
  }

  depth(levels = 10) {
    const aggregate = (entries) => {
      const out = [];
      for (const e of entries) {
        const last = out[out.length - 1];
        if (last && last.price === e.price) {
          last.qty += e.remaining;
          last.orders += 1;
        } else if (out.length < levels) {
          out.push({ price: e.price, qty: e.remaining, orders: 1 });
        } else break;
      }
      return out;
    };
    return { symbol: this.symbol, bids: aggregate(this.bids), asks: aggregate(this.asks) };
  }
}
