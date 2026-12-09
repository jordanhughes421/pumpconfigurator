import { Router, type NextFunction, type Response } from 'express';
import { ModelPartError } from '../services/modelParts.js';
import { canDecide, createRequest, decideRequest, deleteRequest, listForPump, listRequests, updateRequest } from '../services/specialRequests.js';

// Special requests: sales asks, engineering approves or rejects with adders.

const router: Router = Router();

function fail(err: unknown, res: Response, next: NextFunction) {
  if (err instanceof ModelPartError) { res.status(err.status).json({ error: err.message }); return; }
  next(err);
}

// GET /api/special-requests?status=pending — The engineering queue
router.get('/', async (req, res, next) => {
  try { res.json(await listRequests(req.query.status, req.user?.role ?? null)); } catch (err) { fail(err, res, next); }
});

// GET /api/special-requests/pump/:configId — The requests of one pump
router.get('/pump/:configId', async (req, res, next) => {
  try { res.json(await listForPump(req.params.configId, req.user?.role ?? null)); } catch (err) { fail(err, res, next); }
});

// POST /api/special-requests/pump/:configId — { category, title, details } ask for something special
router.post('/pump/:configId', async (req, res, next) => {
  try {
    await createRequest(req.params.configId, req.body, req.user?.name ?? null);
    res.status(201).json(await listForPump(req.params.configId, req.user?.role ?? null));
  } catch (err) { fail(err, res, next); }
});

// PUT /api/special-requests/:id — Change a request while it waits
router.put('/:id', async (req, res, next) => {
  try {
    const configId = await updateRequest(req.params.id, req.body);
    res.json(await listForPump(configId, req.user?.role ?? null));
  } catch (err) { fail(err, res, next); }
});

// DELETE /api/special-requests/:id — Withdraw a request while it waits
router.delete('/:id', async (req, res, next) => {
  try {
    const configId = await deleteRequest(req.params.id);
    res.json(await listForPump(configId, req.user?.role ?? null));
  } catch (err) { fail(err, res, next); }
});

// POST /api/special-requests/:id/decide — { status, note, price_adder, cost_adder, lead_time_adder_weeks } engineering's answer
router.post('/:id/decide', async (req, res, next) => {
  try {
    if (!canDecide(req.user?.role)) { res.status(403).json({ error: 'Only engineering or an admin can approve or reject a special request' }); return; }
    const configId = await decideRequest(req.params.id, req.body, req.user?.name ?? null, req.user?.role ?? null);
    res.json(await listForPump(configId, req.user?.role ?? null));
  } catch (err) { fail(err, res, next); }
});

export default router;
