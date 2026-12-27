import express, { Router, type Request, type Response, type NextFunction } from 'express';
import { ModelPartError } from '../services/modelParts.js';
import {
  ReportLimiter, errorSummary, getMonitoringSettings, listErrors, parseClientReport, recordError, resolveAll,
  sendTestAlert, setResolved, setWebhook,
} from '../services/errorMonitor.js';

// Error monitoring. /report takes problems from the web app and is open to everyone,
// signed in or not, so a crash on the sign-in screen is still recorded. Everything
// else is for admins of the company that runs the site.

const router: Router = Router();
const limiter = new ReportLimiter();

const sendError = (err: unknown, res: Response, next: NextFunction) => {
  if (err instanceof ModelPartError) { res.status(err.status).json({ error: err.message }); return; }
  next(err);
};

/** Problems come from every company's use of the site, so only admins of the company that runs it see and manage them. */
function siteAdminOnly(req: Request, res: Response, next: NextFunction) {
  if (req.user && !(req.user.role === 'admin' && req.user.runs_site)) { res.status(403).json({ error: 'Only an admin of the site can see the problem list.', code: 'ROLE' }); return; }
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

router.use(siteAdminOnly);

// GET /api/errors/summary — open problem count, for the header mark
router.get('/summary', async (_req, res, next) => {
  try { res.json(await errorSummary()); } catch (err) { sendError(err, res, next); }
});

// GET /api/errors?status=open|resolved
router.get('/', async (req, res, next) => {
  try { res.json(await listErrors(req.query.status)); } catch (err) { sendError(err, res, next); }
});

// GET /api/errors/settings — where alerts go (the address is masked)
router.get('/settings', async (_req, res, next) => {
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
