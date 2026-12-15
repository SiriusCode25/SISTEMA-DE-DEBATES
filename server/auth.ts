import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { SignJWT, jwtVerify } from 'jose';
import { db } from './db';

const COOKIE_NAME = 'ius_session';
const fallbackSecret = crypto.randomBytes(32);

function getJwtKey(): Uint8Array {
  const raw = process.env.JWT_SECRET?.trim();
  if (raw && raw.length >= 16) {
    return new TextEncoder().encode(raw);
  }
  return fallbackSecret;
}

export interface AuthUser {
  id: number;
  username: string;
  role: 'USER' | 'ADMIN';
  points: number;
  rank_title: string;
  is_premium: number;
  is_banned: number;
  tutorial_completed: number;
  last_seen: string;
  created_at: string;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
}

export async function signSessionToken(user: {
  id: number;
  username: string;
  role: string;
}): Promise<string> {
  return new SignJWT({
    sub: String(user.id),
    username: user.username,
    role: user.role,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(getJwtKey());
}

export async function verifySessionToken(
  token: string
): Promise<{ userId: number; username: string; role: string } | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtKey());
    const userId = Number(payload.sub);
    if (!Number.isFinite(userId) || userId <= 0) return null;
    return {
      userId,
      username: String(payload.username || ''),
      role: String(payload.role || 'USER'),
    };
  } catch {
    return null;
  }
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
  });
}

function verifyMutationCsrf(req: Request): boolean {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return true;
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') return true;
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '') as string;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return true;
    } catch {
      return false;
    }
  }
  return false;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const cookieToken = req.cookies?.[COOKIE_NAME] as string | undefined;
  const authHeader = req.headers.authorization;
  const bearerToken = authHeader?.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : undefined;
  const token = bearerToken || cookieToken;

  if (!token) {
    res.status(401).json({ error: 'Sesión no iniciada. Inicia sesión para continuar.' });
    return;
  }

  if (!bearerToken && cookieToken && !verifyMutationCsrf(req)) {
    res.status(403).json({ error: 'Origen de solicitud no autorizado.' });
    return;
  }

  const verified = await verifySessionToken(token);
  if (!verified) {
    clearSessionCookie(res);
    res.status(401).json({ error: 'Sesión expirada o inválida.' });
    return;
  }

  const user = db
    .prepare(
      `SELECT id, username, role, points, rank_title, is_premium, is_banned, tutorial_completed, last_seen, created_at
       FROM users WHERE id = ?`
    )
    .get(verified.userId) as AuthUser | undefined;

  if (!user) {
    clearSessionCookie(res);
    res.status(401).json({ error: 'Usuario no encontrado.' });
    return;
  }

  if (user.is_banned === 1) {
    clearSessionCookie(res);
    const settings = db
      .prepare(`SELECT whatsapp_phone FROM game_settings WHERE id = 1`)
      .get() as { whatsapp_phone: string } | undefined;
    res.status(403).json({
      error: 'Tu cuenta ha sido suspendida por administración.',
      code: 'ACCOUNT_BANNED',
      whatsapp_phone: settings?.whatsapp_phone || '51986460981',
      username: user.username,
    });
    return;
  }

  db.prepare(`UPDATE users SET last_seen = CURRENT_TIMESTAMP WHERE id = ?`).run(user.id);
  req.authUser = user;
  next();
}

export function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.authUser || req.authUser.role !== 'ADMIN') {
    res.status(403).json({ error: 'Acceso restringido a administradores.' });
    return;
  }
  next();
}
