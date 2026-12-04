import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { config } from './config.js';
import authRoutes from './routes/auth.js';
import { market, trading } from './routes/trading.js';
import { errorHandler } from './middleware/index.js';
import { notFound } from './lib/errors.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: config.clientOrigin, credentials: true }));
  app.use(express.json({ limit: '20kb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth', authRoutes);
  app.use('/api/market', market);
  app.use('/api', trading);
  app.use((_req, _res, next) => next(notFound()));
  app.use(errorHandler);
  return app;
}
