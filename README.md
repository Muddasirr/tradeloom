# tradeloom

A paper-trading stock exchange built on the MERN stack. Users trade five demo stocks on a live limit order book. Orders match by price-time priority, and every fill settles in a MongoDB transaction, so money and shares can't be created, lost or spent twice.

![Trading screen](docs/trade.png)

**Stack:** MongoDB · Express 5 · React 19 · Node.js 20 · Redux Toolkit + RTK Query · Socket.io · TypeScript (client) · Tailwind CSS · lightweight-charts · Vitest · Docker · GitHub Actions

## What it does

- **Live market.** Five fictional companies (Indus Cement, Karachi Textiles and others). Each has a candlestick chart, a depth ladder, a trade tape and today's price band.
- **Limit and market orders.** A limit order rests on the book until it fills or you cancel it. A market order takes whatever liquidity is there and never rests.
- **Always someone to trade with.** A market-maker bot quotes a five-level ladder around a drifting price, and a noise-trader bot sends small market orders. Both are ordinary accounts and go through the same exchange code as real users.
- **Portfolio.** Cash, cash locked in orders, positions with average cost, plus unrealised and realised P&L.
- **Real-time everything.** Books, quotes and trades are pushed over Socket.io. Your own fills arrive on a private channel as toast notifications.

## How it works

### The matching engine
[`server/src/engine/orderBook.js`](server/src/engine/orderBook.js) keeps an in-memory book per symbol:

- **Price-time priority.** Bids are sorted highest first and asks lowest first. At the same price, the earlier order fills first.
- **Matching in two phases.** `previewMatch()` works out the fills without changing anything. The fills are then settled in one MongoDB transaction, and only after it commits does `applyFills()` update the book. If the database write fails, the book stays exactly as it was.
- **Self-trade prevention.** An order never fills against the same user's resting order.

### Settlement and the invariants
[`server/src/engine/exchange.js`](server/src/engine/exchange.js):

- **Integer money.** All amounts are integer paisa, so there's no floating-point drift.
- **Reservation on placement.** A buy locks `price × qty` of cash. A market buy locks the band ceiling, the worst price it could pay. A sell locks shares. Each lock is one conditional update (`cash: { $gte: cost }`) in the same transaction that creates the order, so parallel requests can't overspend.
- **Fills.** A fill moves cash and shares between both accounts, refunds the buyer if the trade price is below their limit, and updates average cost and realised P&L.
- **One matcher per symbol.** All matching for a symbol goes through a queue, so two orders can never take the same liquidity.
- **Restart-safe.** The books are rebuilt from open orders when the server restarts.

The tests check these invariants directly, using 300 random concurrent orders:
- total `cash + reserved` across all users never changes
- total shares across all holders never changes
- each user's reserved cash equals what their open buy orders still lock
- the in-memory book matches the database

### Auth
- **Tokens.** Short-lived JWT access tokens, plus refresh tokens in an `httpOnly`, `SameSite=Strict` cookie scoped to `/api/auth`.
- **Single-use refresh tokens.** A token is claimed atomically when it's used. If an already-used token shows up again, it was probably stolen, so the whole token family is revoked and both the thief and the real user have to sign in again.
- **Validation and limits.** All input is validated with zod. Auth and order endpoints are rate-limited.

### Market data
- **Candles.** OHLCV candles come from the trade log with an aggregation pipeline (`$dateTrunc` buckets, then `$first`, `$max`, `$min`, `$last`, `$sum`).
- **Live updates.** Book snapshots are throttled per symbol, so a busy book can't flood clients. The client keeps the newest candle live from pushed prices.

## Running it

**With Docker** (MongoDB runs as a one-node replica set, because transactions need one):

```bash
docker compose up --build
# open http://localhost:8080 (or set PORT=xxxx if 8080 is taken)
```

**For development:**

```bash
# MongoDB with a replica set
docker run -d -p 27017:27017 mongo:7 --replSet rs0
docker exec <container> mongosh --eval 'rs.initiate()'

cd server && npm install && npm run dev       # API + bots on :4000
cd client && npm install && npm run dev       # UI on :5173, proxies /api and /socket.io
```

| Variable | Default | |
|---|---|---|
| `MONGO_URI` | `mongodb://localhost:27017/tradeloom?replicaSet=rs0` | must point at a replica set |
| `JWT_SECRET` | dev value | set this in production |
| `SIMULATE` | `true` | `false` turns the bots off |
| `SIM_TICK_MS` | `1500` | how often the bots requote |

## Tests

```bash
cd server && npm test   # 22 tests, in-memory MongoDB replica set
cd client && npm test   # order ticket validation, depth ladder, formatting
```

The server suite covers:
- matching rules
- settlement arithmetic, including refunds and average cost
- cancel and restart recovery
- 25 parallel orders that can only afford 10 (exactly 10 succeed)
- the 300-order conservation test
- refresh-token replay detection
- the REST API
- a Socket.io round trip

CI runs both suites, plus a typecheck and a production build, on every push.

![Portfolio](docs/portfolio.png)

## Limits

The matcher runs inside a single Node process. Scaling out would mean sharding symbols across processes, with the per-symbol queue replaced by a partitioned log such as Kafka. Prices and companies are simulated. This is a demo, not a brokerage.
