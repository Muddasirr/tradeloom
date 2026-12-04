import { describe, expect, it } from 'vitest';
import { OrderBook } from '../src/engine/orderBook.js';

const order = (id, side, price, remaining, userId = 'u1') => ({ id, userId, side, price, remaining, reservePerUnit: price });

describe('OrderBook', () => {
  it('keeps price-time priority on both sides', () => {
    const book = new OrderBook('INDS');
    book.add(order('a', 'buy', 100, 1));
    book.add(order('b', 'buy', 102, 1));
    book.add(order('c', 'buy', 100, 1));
    book.add(order('d', 'sell', 105, 1));
    book.add(order('e', 'sell', 103, 1));
    expect(book.bids.map((o) => o.id)).toEqual(['b', 'a', 'c']);
    expect(book.asks.map((o) => o.id)).toEqual(['e', 'd']);
    expect([book.bestBid(), book.bestAsk()]).toEqual([102, 103]);
  });

  it('fills a crossing order at the resting prices, best price first', () => {
    const book = new OrderBook('INDS');
    book.add(order('s1', 'sell', 101, 5));
    book.add(order('s2', 'sell', 102, 5));
    book.add(order('s3', 'sell', 110, 5));
    const { fills, remaining } = book.previewMatch(order('t', 'buy', 105, 8, 'u2'));
    expect(fills.map((f) => [f.maker.id, f.qty, f.price])).toEqual([['s1', 5, 101], ['s2', 3, 102]]);
    expect(remaining).toBe(0);
  });

  it('does not mutate the book until fills are applied', () => {
    const book = new OrderBook('INDS');
    book.add(order('s1', 'sell', 101, 5));
    const { fills } = book.previewMatch(order('t', 'buy', 101, 3, 'u2'));
    expect(book.asks[0].remaining).toBe(5);
    book.applyFills(fills);
    expect(book.asks[0].remaining).toBe(2);
    book.applyFills(book.previewMatch(order('t2', 'buy', 101, 2, 'u2')).fills);
    expect(book.asks).toHaveLength(0);
  });

  it('never crosses a limit price', () => {
    const book = new OrderBook('INDS');
    book.add(order('s1', 'sell', 101, 5));
    expect(book.previewMatch(order('t', 'buy', 100, 5, 'u2'))).toEqual({ fills: [], remaining: 5 });
  });

  it('lets a market order sweep every price level', () => {
    const book = new OrderBook('INDS');
    book.add(order('b1', 'buy', 99, 2));
    book.add(order('b2', 'buy', 90, 2));
    const { fills, remaining } = book.previewMatch(order('t', 'sell', null, 10, 'u2'));
    expect(fills.map((f) => f.price)).toEqual([99, 90]);
    expect(remaining).toBe(6);
  });

  it('skips the taker’s own resting orders', () => {
    const book = new OrderBook('INDS');
    book.add(order('mine', 'sell', 100, 5, 'u1'));
    book.add(order('theirs', 'sell', 101, 5, 'u3'));
    const { fills } = book.previewMatch(order('t', 'buy', 105, 5, 'u1'));
    expect(fills.map((f) => f.maker.id)).toEqual(['theirs']);
  });

  it('aggregates depth by price level', () => {
    const book = new OrderBook('INDS');
    book.add(order('a', 'buy', 100, 3));
    book.add(order('b', 'buy', 100, 4));
    book.add(order('c', 'buy', 99, 1));
    expect(book.depth(1).bids).toEqual([{ price: 100, qty: 7, orders: 2 }]);
  });
});
