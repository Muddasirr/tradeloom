import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { RefreshToken } from '../models/index.js';
import { unauthorized } from './errors.js';

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function signAccessToken(user) {
  return jwt.sign({ sub: String(user._id), name: user.name }, config.jwtSecret, { expiresIn: config.accessTokenTtl });
}

export function verifyAccessToken(token) {
  try {
    return jwt.verify(token, config.jwtSecret);
  } catch {
    throw unauthorized('Session expired');
  }
}

export async function issueRefreshToken(userId, family = crypto.randomUUID()) {
  const token = crypto.randomBytes(48).toString('base64url');
  await RefreshToken.create({
    user: userId,
    family,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + config.refreshTokenDays * 86_400_000),
  });
  return token;
}

/**
 * Rotates a refresh token. Each token works once; if a used token shows up again it
 * has probably been stolen, so every token in its family is revoked and both the
 * thief and the real user have to sign in again.
 */
export async function rotateRefreshToken(token) {
  if (!token) throw unauthorized();
  const now = new Date();
  // Claim the token atomically so two concurrent refreshes can't both succeed.
  const claimed = await RefreshToken.findOneAndUpdate(
    { tokenHash: sha256(token), usedAt: null, revokedAt: null, expiresAt: { $gt: now } },
    { $set: { usedAt: now } },
  );
  if (!claimed) {
    const known = await RefreshToken.findOne({ tokenHash: sha256(token) });
    if (known) await revokeFamily(known.family);
    throw unauthorized('Session expired');
  }
  return { userId: claimed.user, token: await issueRefreshToken(claimed.user, claimed.family) };
}

export async function revokeFamily(family) {
  await RefreshToken.updateMany({ family, revokedAt: null }, { $set: { revokedAt: new Date() } });
}

export async function revokeByToken(token) {
  if (!token) return;
  const known = await RefreshToken.findOne({ tokenHash: sha256(token) });
  if (known) await revokeFamily(known.family);
}

export const REFRESH_COOKIE = 'tl_refresh';

export function refreshCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'strict',
    secure: config.secureCookies,
    path: '/api/auth',
    maxAge: config.refreshTokenDays * 86_400_000,
  };
}
