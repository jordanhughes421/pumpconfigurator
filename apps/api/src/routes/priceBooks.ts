import { Router, type Response, type NextFunction } from 'express';
import { ModelPartError } from '../services/modelParts.js';
import {
  createPriceBook, deletePriceBook, deletePriceEntry, generateSamplePriceBook, getPriceBook,
  listPriceBooks, updatePriceBook, upsertPriceEntries,
} from '../services/pricing.js';

import { seesCost } from '../services/auth.js';

const router: Router = Router();

const sendError = (err: unknown, res: Response, next: NextFunction) => {
  if (err instanceof ModelPartError) { res.status(err.status).json({ error: err.message }); return; }
  next(err);
};

// GET /api/price-books — All books with their entry counts
router.get('/', async (_req, res, next) => {
  try { res.json(await listPriceBooks()); } catch (err) { sendError(err, res, next); }
});

// POST /api/price-books — { name, currency?, effective_from?, notes? }
router.post('/', async (req, res, next) => {
  try {
    const id = await createPriceBook(req.body);
    res.status(201).json(await getPriceBook(id));
  } catch (err) { sendError(err, res, next); }
});

// POST /api/price-books/sample — Create or refresh the sample book from catalog data
router.post('/sample', async (_req, res, next) => {
  try {
    const id = await generateSamplePriceBook();
    res.status(201).json(await getPriceBook(id));
  } catch (err) { sendError(err, res, next); }
});

// GET /api/price-books/:id — The book, every priceable item (priced or not) and coverage
router.get('/:id', async (req, res, next) => {
  try { res.json(await getPriceBook(req.params.id, seesCost(req.user?.role))); } catch (err) { sendError(err, res, next); }
});

// PUT /api/price-books/:id — name, currency, effective_from, notes, status
router.put('/:id', async (req, res, next) => {
  try {
    await updatePriceBook(req.params.id, req.body);
    res.json(await getPriceBook(req.params.id, seesCost(req.user?.role)));
  } catch (err) { sendError(err, res, next); }
});

// DELETE /api/price-books/:id — Not allowed for the active book
router.delete('/:id', async (req, res, next) => {
  try {
    await deletePriceBook(req.params.id);
    res.json(await listPriceBooks());
  } catch (err) { sendError(err, res, next); }
});

// PUT /api/price-books/:id/entries — { entries: [{ kind, ref_id, price, cost?, lead_time_weeks? }] }
router.put('/:id/entries', async (req, res, next) => {
  try {
    await upsertPriceEntries(req.params.id, req.body?.entries);
    res.json(await getPriceBook(req.params.id, seesCost(req.user?.role)));
  } catch (err) { sendError(err, res, next); }
});

// DELETE /api/price-books/:id/entries?kind=&ref_id= — Clear one price
router.delete('/:id/entries', async (req, res, next) => {
  try {
    await deletePriceEntry(req.params.id, req.query.kind, req.query.ref_id);
    res.json(await getPriceBook(req.params.id, seesCost(req.user?.role)));
  } catch (err) { sendError(err, res, next); }
});

export default router;
