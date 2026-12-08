import express, { Router, type Request, type Response, type NextFunction } from 'express';
import { ModelPartError } from '../services/modelParts.js';
import {
  ReportLimiter, errorSummary, getMonitoringSettings, listErrors, parseClientReport, recordError, resolveAll,
  sendTestAlert, setResolved, setWebhook,
} from '../services/errorMonitor.js';

// Error monitoring. /report takes problems from the web app and is open to everyone,
// signed in or not, so a crash on the sign-in screen is still recorded. Everything
// else is for admins (see areaOf in services/auth.ts for writes; reads are checked here).

const router: Router = Router();
const limiter = new ReportLimiter();

const sendError = (err: unknown, res: Response, next: NextFunction) => {
  if (err instanceof ModelPartError) { res.status(err.status).json({ error: err.message }); return; }
  next(err);
};

/** Stack traces can carry data, so only admins read them once sign-in is on. */
function adminOnly(req: Request, res: Response, next: NextFunction) {
  if (req.user && req.user.role !== 'admin') { res.status(403).json({ error: 'Only an admin can see the problem list.', code: 'ROLE' }); return; }
  next();
}

// POST /api/errors/report — { message, stack?, url?, release? } from the web app
router.post('/report', express.json({ limit: '32kb', type: () => true }), async (req, res) => {
  // Always answers 204: the reporter has nothing useful to do with a failure
  try {
    const key = req.ip || 'unknown';
    if (limiter.allow(key)) {
      const report = parseClientReport(req.body, req.headers['user-agent']);
      if (report) await recordError({ ...report, userName: req.user?.name ?? null });
    }
  } catch { /* never fail the page over a report */ }
  res.status(204).end();
});

// GET /api/errors/summary — open problem count, for the header mark
router.get('/summary', adminOnly, async (_req, res, next) => {
  try { res.json(await errorSummary()); } catch (err) { sendError(err, res, next); }
});

// GET /api/errors?status=open|resolved
router.get('/', adminOnly, async (req, res, next) => {
  try { res.json(await listErrors(req.query.status)); } catch (err) { sendError(err, res, next); }
});

// GET /api/errors/settings — where alerts go (the address is masked)
router.get('/settings', adminOnly, async (_req, res, next) => {
  try { res.json(await getMonitoringSettings()); } catch (err) { sendError(err, res, next); }
});

// PUT /api/errors/settings — { webhook_url } (null or "" clears)
router.put('/settings', async (req, res, next) => {
  try { res.json(await setWebhook(req.body?.webhook_url)); } catch (err) { sendError(err, res, next); }
});

// POST /api/errors/settings/test — send a test alert
router.post('/settings/test', async (_req, res, next) => {
  try { res.json(await sendTestAlert()); } catch (err) { sendError(err, res, next); }
});

// POST /api/errors/resolve-all
router.post('/resolve-all', async (_req, res, next) => {
  try { res.json(await resolveAll()); } catch (err) { sendError(err, res, next); }
});

// PUT /api/errors/:id — { resolved: true | false }
router.put('/:id', async (req, res, next) => {
  try { res.json(await setResolved(req.params.id, req.body?.resolved)); } catch (err) { sendError(err, res, next); }
});

export default router;
