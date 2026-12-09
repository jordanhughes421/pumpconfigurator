import { Router, type NextFunction, type Response } from 'express';
import { ModelPartError } from '../services/modelParts.js';
import { getOrderPack, listOrderPacks, updateOrderPack } from '../services/orderPacks.js';

// Order packs: what engineering builds from once a quote is won. Made from the quote
// (POST /api/quotes/:id/order-pack) or automatically when the customer accepts online.

const router: Router = Router();

function fail(err: unknown, res: Response, next: NextFunction) {
  if (err instanceof ModelPartError) { res.status(err.status).json({ error: err.message }); return; }
  next(err);
}

// GET /api/orders — Every order pack, newest first
router.get('/', async (_req, res, next) => {
  try { res.json(await listOrderPacks()); } catch (err) { fail(err, res, next); }
});

// GET /api/orders/:id — The frozen pack and what has changed on its pumps since
router.get('/:id', async (req, res, next) => {
  try { res.json(await getOrderPack(req.params.id)); } catch (err) { fail(err, res, next); }
});

// PUT /api/orders/:id — { notes } engineering's notes on the order
router.put('/:id', async (req, res, next) => {
  try {
    await updateOrderPack(req.params.id, req.body);
    res.json(await getOrderPack(req.params.id));
  } catch (err) { fail(err, res, next); }
});

export default router;
