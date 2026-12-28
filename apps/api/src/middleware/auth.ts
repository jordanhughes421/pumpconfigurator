import type { NextFunction, Request, Response } from 'express';
import { runInCompany, MAIN_COMPANY } from '../lib/prisma.js';
import { appIsOpen, normalizePath, refusal, userForToken, type SessionUser } from '../services/auth.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** The signed-in person; undefined only where sign-in is off (SIGN_IN=off) */
      user?: SessionUser;
    }
  }
}

export function tokenOf(req: Request): string | null {
  const header = req.headers.authorization ?? '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : null;
}

/** Work without a session: signing in and up, invitations, emailed links, and reporting a crash on those screens. */
const OPEN_PATHS = [
  '/api/auth/status', '/api/auth/login', '/api/auth/setup', '/api/auth/signup', '/api/auth/signup/link', '/api/auth/signup/confirm',
  '/api/auth/password/forgot', '/api/auth/password/reset', '/api/auth/email/confirm', '/api/errors/report',
];
const isOpenPath = (path: string) => OPEN_PATHS.includes(path) || path.startsWith('/api/auth/join/');

/**
 * Applied to every /api route. A request needs a valid session, a write needs a role that
 * may change that area, and everything after this runs on the data of the person's company.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    // Lower case, as Express routes it; otherwise /API/Settings would skip the settings rule
    const path = normalizePath(req.originalUrl);
    // A customer link is opened by people without an account; its token is the key
    if (req.method === 'OPTIONS' || path === '/api/health' || path.startsWith('/api/public/')) { next(); return; }
    const user = await userForToken(tokenOf(req));
    if (user) req.user = user;
    if (!user && await appIsOpen()) { runInCompany(MAIN_COMPANY, next); return; }
    if (isOpenPath(path)) { next(); return; }
    if (!user) { res.status(401).json({ error: 'Sign in to continue', code: 'SIGN_IN' }); return; }
    // A company can require two-step sign-in: until it is set up, the data stays closed
    if (user.company.two_step_required && !user.two_step && !path.startsWith('/api/auth/two-step') && path !== '/api/auth/logout') {
      res.status(403).json({ error: 'Your company requires two-step sign-in. Reload the page to set it up.', code: 'TWO_STEP' });
      return;
    }
    const why = refusal(user.role, req.method, path);
    if (why) { res.status(403).json({ error: why, code: 'ROLE' }); return; }
    runInCompany(user.company.id, next);
  } catch (err) { next(err); }
}
