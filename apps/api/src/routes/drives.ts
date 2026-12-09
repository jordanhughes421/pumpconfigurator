import { Router, type Response, type NextFunction } from 'express';
import { ModelPartError } from '../services/modelParts.js';
import { createDrive, deleteDrive, listDrives, updateDrive } from '../services/drives.js';

// Variable speed drives in the catalog. Sizing against a motor is done by the web app
// with the shared rules; the list is small enough to send whole.

const router: Router = Router();

const sendError = (err: unknown, res: Response, next: NextFunction) => {
  if (err instanceof ModelPartError) { res.status(err.status).json({ error: err.message }); return; }
  next(err);
};

// GET /api/drives — Every drive, smallest output current first
router.get('/', async (_req, res, next) => {
  try { res.json(await listDrives()); } catch (err) { sendError(err, res, next); }
});

// POST /api/drives
router.post('/', async (req, res, next) => {
  try { res.status(201).json(await createDrive(req.body)); } catch (err) { sendError(err, res, next); }
});

// PUT /api/drives/:id
router.put('/:id', async (req, res, next) => {
  try { res.json(await updateDrive(req.params.id, req.body)); } catch (err) { sendError(err, res, next); }
});

// DELETE /api/drives/:id — Pumps that use it go back to fixed speed
router.delete('/:id', async (req, res, next) => {
  try { await deleteDrive(req.params.id); res.status(204).end(); } catch (err) { sendError(err, res, next); }
});

export default router;
