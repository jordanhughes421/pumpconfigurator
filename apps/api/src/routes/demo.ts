import { Router, type NextFunction, type Response } from 'express';
import { ModelPartError } from '../services/modelParts.js';
import { getDemo, removeDemo, startDemo } from '../services/demo.js';

// Demo mode: the sample project the guided tour walks through.

const router: Router = Router();

function fail(err: unknown, res: Response, next: NextFunction) {
  if (err instanceof ModelPartError) { res.status(err.status).json({ error: err.message }); return; }
  next(err);
}

// GET /api/demo — Whether the sample project exists, and where the tour goes
router.get('/', async (_req, res, next) => {
  try { res.json(await getDemo()); } catch (err) { fail(err, res, next); }
});

// POST /api/demo — Build the sample project, or return the one that is there
router.post('/', async (req, res, next) => {
  try { res.status(201).json(await startDemo(req.user?.role ?? null, req.user?.name ?? null)); } catch (err) { fail(err, res, next); }
});

// DELETE /api/demo — Remove the sample project and everything the tour made
router.delete('/', async (_req, res, next) => {
  try { res.json(await removeDemo()); } catch (err) { fail(err, res, next); }
});

export default router;
