import { ZodError } from 'zod';
import { HttpError, unauthorized } from '../lib/errors.js';
import { verifyAccessToken } from '../lib/auth.js';

export function requireAuth(req, _res, next) {
  const header = req.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(unauthorized());
  try {
    req.user = { id: verifyAccessToken(token).sub };
    next();
  } catch (err) {
    next(err);
  }
}

/** Parses req.body / req.query with a zod schema and replaces it with the parsed value. */
export const validate = (schema, where = 'body') => (req, _res, next) => {
  try {
    req.valid = schema.parse(req[where]);
    next();
  } catch (err) {
    next(err);
  }
};

export const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: 'invalid_request',
      message: 'Some fields are invalid',
      fields: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.code, message: err.message });
  if (err?.code === 11000) return res.status(409).json({ error: 'conflict', message: 'Already exists' });
  console.error(err);
  return res.status(500).json({ error: 'internal', message: 'Something went wrong' });
}
