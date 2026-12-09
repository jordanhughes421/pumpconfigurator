import { Router, type Response, type NextFunction } from 'express';
import { ModelPartError } from '../services/modelParts.js';
import {
  addPart, createPumpType, deletePumpType, getPumpType, listPumpTypes, removePart, setPartMaterials, updatePart, updatePumpType,
} from '../services/pumpTypes.js';

// Pump types: the standard HI types (read only) and custom types made from them.

const router: Router = Router();

const sendError = (err: unknown, res: Response, next: NextFunction) => {
  if (err instanceof ModelPartError) { res.status(err.status).json({ error: err.message }); return; }
  next(err);
};

router.get('/', async (_req, res, next) => {
  try { res.json(await listPumpTypes()); } catch (err) { sendError(err, res, next); }
});
router.post('/', async (req, res, next) => {
  try { res.status(201).json(await createPumpType(req.body)); } catch (err) { sendError(err, res, next); }
});
router.get('/:code', async (req, res, next) => {
  try { res.json(await getPumpType(req.params.code)); } catch (err) { sendError(err, res, next); }
});
router.put('/:code', async (req, res, next) => {
  try { res.json(await updatePumpType(req.params.code, req.body ?? {})); } catch (err) { sendError(err, res, next); }
});
router.delete('/:code', async (req, res, next) => {
  try { await deletePumpType(req.params.code); res.status(204).end(); } catch (err) { sendError(err, res, next); }
});
router.post('/:code/parts', async (req, res, next) => {
  try { res.status(201).json(await addPart(req.params.code, req.body ?? {})); } catch (err) { sendError(err, res, next); }
});
router.put('/:code/parts/:partId', async (req, res, next) => {
  try { res.json(await updatePart(req.params.code, req.params.partId, req.body ?? {})); } catch (err) { sendError(err, res, next); }
});
router.delete('/:code/parts/:partId', async (req, res, next) => {
  try { res.json(await removePart(req.params.code, req.params.partId)); } catch (err) { sendError(err, res, next); }
});
router.put('/:code/parts/:partId/materials', async (req, res, next) => {
  try { res.json(await setPartMaterials(req.params.code, req.params.partId, req.body ?? {})); } catch (err) { sendError(err, res, next); }
});

export default router;
