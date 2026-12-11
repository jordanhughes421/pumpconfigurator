import type { NextFunction, Request, Response } from 'express';
import { anyUsers, normalizePath, refusal, userForToken, type SessionUser } from '../services/auth.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** The signed-in person; undefined while sign-in is not set up yet */
      user?: SessionUser;
    }
  }
}

export function tokenOf(req: Request): string | null {
  const header = req.headers.authorization ?? '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : null;
}

/**
 * Applied to every /api route. While no user exists the app is open. After that a
 * request needs a valid session, and a write needs a role that may change that area.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    // Lower case, as Express routes it; otherwise /API/Settings would skip the settings rule
    const path = normalizePath(req.originalUrl);
    // A customer link is opened by people without an account; its token is the key
    if (req.method === 'OPTIONS' || path === '/api/health' || path.startsWith('/api/public/') || !(await anyUsers())) { next(); return; }
    const user = await userForToken(tokenOf(req));
    if (user) req.user = user;
    // Signing in, and asking whether sign-in is needed, work without a session
    // So does reporting a problem: a crash on the sign-in screen should still be recorded
    if (path === '/api/auth/status' || path === '/api/auth/login' || path === '/api/auth/setup' || path === '/api/errors/report') { next(); return; }
    if (!user) { res.status(401).json({ error: 'Sign in to continue', code: 'SIGN_IN' }); return; }
    const why = refusal(user.role, req.method, path);
    if (why) { res.status(403).json({ error: why, code: 'ROLE' }); return; }
    next();
  } catch (err) { next(err); }
}
