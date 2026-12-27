import { Router, type NextFunction, type Request, type Response } from 'express';
import { ModelPartError } from '../services/modelParts.js';
import { ReportLimiter } from '../services/errorMonitor.js';
import { runInCompany } from '../lib/prisma.js';
import { companyOfShareToken } from '../services/companies.js';
import { LINK_NOT_ACTIVE, acceptSharedQuote, getSharedQuote, isToken } from '../services/quoteShare.js';

// What people without an account can reach: a quote through its customer link.
// requireAuth lets /api/public through; the token in the address is the key, so
// requests are limited per address to make guessing pointless.

const router: Router = Router();
const reads = new ReportLimiter(60, 60_000);
const writes = new ReportLimiter(10, 60_000);

function limited(limiter: ReportLimiter) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (limiter.allow(req.ip || 'unknown')) { next(); return; }
    res.status(429).json({ error: 'Too many requests. Wait a minute and try again.' });
  };
}

/** Run on the data of the company whose link this is, and no other. */
async function ofCompany<T>(token: string, fn: () => Promise<T>): Promise<T> {
  const company = isToken(token) ? await companyOfShareToken(token) : null;
  if (!company) throw new ModelPartError(404, LINK_NOT_ACTIVE);
  return runInCompany(company, fn);
}

function fail(err: unknown, res: Response, next: NextFunction) {
  if (err instanceof ModelPartError) { res.status(err.status).json({ error: err.message }); return; }
  next(err);
}

// GET /api/public/quotes/:token — The latest issued revision as the customer sees it.
// ?preview=1 is what the quote screen uses, so the seller's own look is not counted as a view.
router.get('/quotes/:token', limited(reads), async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json(await ofCompany(String(req.params.token), () => getSharedQuote(req.params.token, req.query.preview !== '1')));
  } catch (err) { fail(err, res, next); }
});

// POST /api/public/quotes/:token/accept — { name, email?, po_number?, note? }
router.post('/quotes/:token/accept', limited(writes), async (req, res, next) => {
  try {
    res.json(await ofCompany(String(req.params.token), async () => {
      await acceptSharedQuote(req.params.token, req.body);
      return getSharedQuote(req.params.token, false);
    }));
  } catch (err) { fail(err, res, next); }
});

export default router;
