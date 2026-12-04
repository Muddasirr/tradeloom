import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { User } from '../models/index.js';
import { unauthorized } from '../lib/errors.js';
import {
  REFRESH_COOKIE,
  issueRefreshToken,
  refreshCookieOptions,
  revokeByToken,
  rotateRefreshToken,
  signAccessToken,
} from '../lib/auth.js';
import { asyncRoute, requireAuth, validate } from '../middleware/index.js';

const router = Router();
router.use(rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false }));

const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8).max(128),
});
const loginSchema = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1) });

const publicUser = (u) => ({ id: String(u._id), name: u.name, email: u.email });

async function startSession(res, user) {
  res.cookie(REFRESH_COOKIE, await issueRefreshToken(user._id), refreshCookieOptions());
  return { accessToken: signAccessToken(user), user: publicUser(user) };
}

router.post('/register', validate(registerSchema), asyncRoute(async (req, res) => {
  const { name, email, password } = req.valid;
  const user = await User.create({ name, email, passwordHash: await bcrypt.hash(password, 10), cash: config.startingCash });
  res.status(201).json(await startSession(res, user));
}));

router.post('/login', validate(loginSchema), asyncRoute(async (req, res) => {
  const user = await User.findOne({ email: req.valid.email, isBot: false });
  if (!user || !(await bcrypt.compare(req.valid.password, user.passwordHash))) {
    throw unauthorized('Wrong email or password');
  }
  res.json(await startSession(res, user));
}));

router.post('/refresh', asyncRoute(async (req, res) => {
  try {
    const { userId, token } = await rotateRefreshToken(req.cookies[REFRESH_COOKIE]);
    const user = await User.findById(userId);
    if (!user) throw unauthorized();
    res.cookie(REFRESH_COOKIE, token, refreshCookieOptions());
    res.json({ accessToken: signAccessToken(user), user: publicUser(user) });
  } catch (err) {
    res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
    throw err;
  }
}));

router.post('/logout', asyncRoute(async (req, res) => {
  await revokeByToken(req.cookies[REFRESH_COOKIE]);
  res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
  res.status(204).end();
}));

router.get('/me', requireAuth, asyncRoute(async (req, res) => {
  const user = await User.findById(req.user.id);
  if (!user) throw unauthorized();
  res.json(publicUser(user));
}));

export default router;
