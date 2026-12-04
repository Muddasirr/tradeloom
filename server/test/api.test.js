import http from 'node:http';
import request from 'supertest';
import { io as connect } from 'socket.io-client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { attachSocket } from '../src/realtime/socket.js';
import { Holding } from '../src/models/index.js';
import { resetDb, startDb, stopDb } from './helpers.js';

const app = createApp();
beforeAll(startDb, 60_000);
afterAll(stopDb);
beforeEach(resetDb);

let n = 0;
async function signUp(agent = request.agent(app)) {
  n += 1;
  const res = await agent.post('/api/auth/register').send({ name: 'Ayesha Khan', email: `ayesha${n}@test.dev`, password: 'correct-horse' });
  expect(res.status).toBe(201);
  return { agent, token: res.body.accessToken, user: res.body.user };
}

describe('auth', () => {
  it('registers, signs in and reads the profile', async () => {
    const { token, user } = await signUp();
    const me = await request(app).get('/api/auth/me').set('authorization', `Bearer ${token}`);
    expect(me.body).toEqual(user);

    const bad = await request(app).post('/api/auth/login').send({ email: user.email, password: 'nope-nope' });
    expect(bad.status).toBe(401);
    const good = await request(app).post('/api/auth/login').send({ email: user.email, password: 'correct-horse' });
    expect(good.status).toBe(200);
  });

  it('validates input', async () => {
    const res = await request(app).post('/api/auth/register').send({ name: 'A', email: 'not-an-email', password: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.fields.map((f) => f.path).sort()).toEqual(['email', 'name', 'password']);
  });

  it('rotates refresh tokens and revokes the family when an old one is replayed', async () => {
    const { agent } = await signUp();
    const original = agent.jar.getCookie('tl_refresh', { path: '/api/auth', domain: '127.0.0.1', secure: false, script: false });

    const first = await agent.post('/api/auth/refresh');
    expect(first.status).toBe(200);
    expect(first.body.accessToken).toBeTruthy();

    // An attacker replays the original, already-used token...
    const replay = await request(app).post('/api/auth/refresh').set('cookie', `tl_refresh=${original.value}`);
    expect(replay.status).toBe(401);
    // ...which also logs out the real session that holds the newest token.
    expect((await agent.post('/api/auth/refresh')).status).toBe(401);
  });

  it('rejects requests without a token', async () => {
    expect((await request(app).get('/api/portfolio')).status).toBe(401);
  });
});

describe('trading API', () => {
  it('places, lists and cancels orders and reports the portfolio', async () => {
    const { token } = await signUp();
    const auth = { authorization: `Bearer ${token}` };

    const placed = await request(app).post('/api/orders').set(auth).send({ symbol: 'inds', side: 'buy', type: 'limit', price: 15_000, qty: 10 });
    expect(placed.status).toBe(201);
    expect(placed.body.order).toMatchObject({ symbol: 'INDS', status: 'open' });

    const open = await request(app).get('/api/orders').set(auth);
    expect(open.body).toHaveLength(1);

    const portfolio = await request(app).get('/api/portfolio').set(auth);
    expect(portfolio.body).toMatchObject({ cash: 100_000_000 - 150_000, reserved: 150_000, equity: 100_000_000 });

    const cancelled = await request(app).delete(`/api/orders/${placed.body.order._id}`).set(auth);
    expect(cancelled.body.status).toBe('cancelled');

    const limitWithoutPrice = await request(app).post('/api/orders').set(auth).send({ symbol: 'INDS', side: 'buy', type: 'limit', qty: 1 });
    expect(limitWithoutPrice.status).toBe(400);
    const broke = await request(app).post('/api/orders').set(auth).send({ symbol: 'INDS', side: 'buy', type: 'limit', price: 15_000, qty: 100_000 });
    expect(broke.body.error).toBe('insufficient_funds');
  });

  it('builds candles from trades', async () => {
    const buyer = await signUp();
    const seller = await signUp();
    await Holding.create({ user: seller.user.id, symbol: 'KTEX', qty: 100, costBasis: 480_000 });
    for (const [price, qty] of [[4_800, 10], [4_850, 10], [4_790, 10]]) {
      await request(app).post('/api/orders').set('authorization', `Bearer ${seller.token}`).send({ symbol: 'KTEX', side: 'sell', type: 'limit', price, qty });
      await request(app).post('/api/orders').set('authorization', `Bearer ${buyer.token}`).send({ symbol: 'KTEX', side: 'buy', type: 'market', qty });
    }
    const candles = await request(app).get('/api/market/KTEX/candles?interval=5m');
    expect(candles.status).toBe(200);
    const volume = candles.body.reduce((s, c) => s + c.volume, 0);
    expect(volume).toBe(30);
    expect(Math.max(...candles.body.map((c) => c.high))).toBe(4_850);
    expect(Math.min(...candles.body.map((c) => c.low))).toBe(4_790);
  });
});

describe('realtime', () => {
  it('pushes book updates, trades and private fills over Socket.io', async () => {
    const server = http.createServer(app);
    const realtime = attachSocket(server);
    await new Promise((r) => server.listen(0, r));
    const url = `http://127.0.0.1:${server.address().port}`;

    const buyer = await signUp();
    const seller = await signUp();
    await Holding.create({ user: seller.user.id, symbol: 'RAVI', qty: 50, costBasis: 500_000 });

    const socket = connect(url, { auth: { token: buyer.token }, transports: ['websocket'] });
    const subscribed = await new Promise((resolve) => socket.on('connect', () => socket.emit('subscribe', 'RAVI', resolve)));
    expect(subscribed.ok).toBe(true);

    const gotTrades = new Promise((r) => socket.once('trades', (symbol, trades) => r({ symbol, trades })));
    const gotFill = new Promise((r) => socket.once('fill', r));
    const gotBook = new Promise((r) => socket.once('book', r));

    await request(app).post('/api/orders').set('authorization', `Bearer ${seller.token}`).send({ symbol: 'RAVI', side: 'sell', type: 'limit', price: 10_000, qty: 50 });
    await request(app).post('/api/orders').set('authorization', `Bearer ${buyer.token}`).send({ symbol: 'RAVI', side: 'buy', type: 'limit', price: 10_000, qty: 20 });

    const tape = await gotTrades;
    expect(tape.symbol).toBe('RAVI');
    expect(tape.trades[0]).toMatchObject({ price: 10_000, qty: 20, takerSide: 'buy' });
    expect(await gotFill).toEqual({ symbol: 'RAVI', side: 'buy', price: 10_000, qty: 20 });
    expect((await gotBook).asks).toEqual([{ price: 10_000, qty: 30, orders: 1 }]);

    socket.close();
    await realtime.close();
    await new Promise((r) => server.close(r));
  });
});
