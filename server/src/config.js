const env = process.env;

export const config = {
  port: Number(env.PORT ?? 4000),
  mongoUri: env.MONGO_URI ?? 'mongodb://localhost:27017/tradeloom?replicaSet=rs0',
  jwtSecret: env.JWT_SECRET ?? 'dev-only-secret-change-me',
  accessTokenTtl: '15m',
  refreshTokenDays: 7,
  clientOrigin: env.CLIENT_ORIGIN ?? 'http://localhost:5173',
  secureCookies: env.NODE_ENV === 'production',
  // Every new account starts with PKR 1,000,000 of paper money. All money is stored in paisa.
  startingCash: 1_000_000 * 100,
  // Orders priced more than 10% away from the session reference price are rejected,
  // the way an exchange circuit breaker would.
  priceBand: 0.1,
  simulate: env.SIMULATE !== 'false',
  simulatorTickMs: Number(env.SIM_TICK_MS ?? 1500),
};
