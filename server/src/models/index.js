import mongoose from 'mongoose';

const { Schema, model, Types } = mongoose;
const int = { type: Number, required: true, validate: Number.isInteger };

// Money is stored as integer paisa so balances never pick up floating-point drift.
const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    cash: { ...int, min: 0 },
    reserved: { ...int, min: 0, default: 0 },
    isBot: { type: Boolean, default: false },
  },
  { timestamps: true },
);

// qty is free to sell; reservedQty is locked by open sell orders.
const holdingSchema = new Schema({
  user: { type: Types.ObjectId, ref: 'User', required: true },
  symbol: { type: String, required: true },
  qty: { ...int, min: 0, default: 0 },
  reservedQty: { ...int, min: 0, default: 0 },
  costBasis: { ...int, default: 0 },
  realizedPnl: { ...int, default: 0 },
});
holdingSchema.index({ user: 1, symbol: 1 }, { unique: true });

const orderSchema = new Schema(
  {
    user: { type: Types.ObjectId, ref: 'User', required: true },
    symbol: { type: String, required: true },
    side: { type: String, enum: ['buy', 'sell'], required: true },
    type: { type: String, enum: ['limit', 'market'], required: true },
    price: { type: Number, default: null },
    qty: { ...int, min: 1 },
    filledQty: { ...int, min: 0, default: 0 },
    // For buys: paisa locked per unit (the limit price, or the band ceiling for market orders).
    reservePerUnit: { ...int, min: 0, default: 0 },
    status: { type: String, enum: ['open', 'partial', 'filled', 'cancelled'], default: 'open' },
  },
  { timestamps: true },
);
orderSchema.index({ user: 1, status: 1, createdAt: -1 });
orderSchema.index({ symbol: 1, status: 1, createdAt: 1 });

const tradeSchema = new Schema(
  {
    symbol: { type: String, required: true },
    price: int,
    qty: int,
    buyOrder: { type: Types.ObjectId, ref: 'Order', required: true },
    sellOrder: { type: Types.ObjectId, ref: 'Order', required: true },
    buyer: { type: Types.ObjectId, ref: 'User', required: true },
    seller: { type: Types.ObjectId, ref: 'User', required: true },
    takerSide: { type: String, enum: ['buy', 'sell'], required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
tradeSchema.index({ symbol: 1, createdAt: -1 });

// Refresh tokens rotate on every use. Presenting an already-used token revokes its whole family.
const refreshTokenSchema = new Schema({
  user: { type: Types.ObjectId, ref: 'User', required: true },
  family: { type: String, required: true, index: true },
  tokenHash: { type: String, required: true, unique: true },
  usedAt: { type: Date, default: null },
  revokedAt: { type: Date, default: null },
  expiresAt: { type: Date, required: true },
});
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const User = model('User', userSchema);
export const Holding = model('Holding', holdingSchema);
export const Order = model('Order', orderSchema);
export const Trade = model('Trade', tradeSchema);
export const RefreshToken = model('RefreshToken', refreshTokenSchema);
