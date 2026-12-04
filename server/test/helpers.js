import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Holding, Order, RefreshToken, Trade, User } from '../src/models/index.js';
import { resetExchange } from '../src/engine/exchange.js';

let replSet;

// Transactions need a replica set, so tests run against a one-node in-memory replica set.
export async function startDb() {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  await mongoose.connect(replSet.getUri());
  await Promise.all([User, Holding, Order, Trade, RefreshToken].map((m) => m.init()));
}

export async function stopDb() {
  await mongoose.disconnect();
  await replSet?.stop();
}

export async function resetDb() {
  await Promise.all([User, Holding, Order, Trade, RefreshToken].map((m) => m.deleteMany({})));
  resetExchange();
}

let n = 0;
export async function makeUser({ cash = 0, shares = {} } = {}) {
  n += 1;
  const user = await User.create({ name: `Trader ${n}`, email: `trader${n}@test.dev`, passwordHash: 'x', cash });
  for (const [symbol, qty] of Object.entries(shares)) {
    await Holding.create({ user: user._id, symbol, qty, costBasis: qty * 10_000 });
  }
  return String(user._id);
}

export async function account(userId, symbol) {
  const user = await User.findById(userId).lean();
  const holding = symbol ? await Holding.findOne({ user: userId, symbol }).lean() : null;
  return { cash: user.cash, reserved: user.reserved, qty: holding?.qty ?? 0, reservedQty: holding?.reservedQty ?? 0, holding };
}
