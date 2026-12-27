import express, { Router, type Response, type NextFunction } from 'express';
import { ModelPartError } from '../services/modelParts.js';
import { applyImport, buildTemplate, isImportKind, listKinds, previewImport, type ImportKind } from '../services/bulkImport.js';

// Bulk import from Excel or CSV. The file is sent as the raw request body, first to
// /preview (changes nothing) and then, unchanged, to /apply.

import { seesCost } from '../services/auth.js';

const router: Router = Router();
const upload = express.raw({ type: () => true, limit: '10mb' });

const sendError = (err: unknown, res: Response, next: NextFunction) => {
  if (err instanceof ModelPartError) { res.status(err.status).json({ error: err.message }); return; }
  next(err);
};

function kindOf(value: string): ImportKind {
  if (!isImportKind(value)) throw new ModelPartError(404, `Unknown import: ${value}`);
  return value;
}

function fileOf(body: unknown): Buffer {
  if (!Buffer.isBuffer(body) || body.length === 0) throw new ModelPartError(400, 'Send the file as the request body.');
  return body;
}

// GET /api/import/kinds — What can be imported, with the columns of each
router.get('/kinds', (_req, res) => {
  res.json(listKinds());
});

// GET /api/import/:kind/template?format=xlsx|csv&filled=1&book_id= — Blank template or current data
router.get('/:kind/template', async (req, res, next) => {
  try {
    const kind = kindOf(req.params.kind);
    if (kind === 'prices' && req.query.filled === '1' && !seesCost(req.user?.role)) {
      res.status(403).json({ error: 'The price download holds internal costs, so only an admin can take it' });
      return;
    }
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
    const file = await buildTemplate(kind, format, req.query.filled === '1', { book_id: req.query.book_id, sees_cost: seesCost(req.user?.role) });
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.body);
  } catch (err) { sendError(err, res, next); }
});

// POST /api/import/:kind/preview?book_id= — Check a file and list what it would change
router.post('/:kind/preview', upload, async (req, res, next) => {
  try {
    // The check lists current costs next to the new ones
    if (req.params.kind === 'prices' && !seesCost(req.user?.role)) {
      res.status(403).json({ error: 'A price file is checked against internal costs, so only an admin can load one' });
      return;
    }
    res.json(await previewImport(kindOf(req.params.kind), fileOf(req.body), { book_id: req.query.book_id, sees_cost: seesCost(req.user?.role) }));
  } catch (err) { sendError(err, res, next); }
});

// POST /api/import/:kind/apply?book_id=&skip_errors=1 — Save the new and changed rows
router.post('/:kind/apply', upload, async (req, res, next) => {
  try {
    const result = await applyImport(kindOf(req.params.kind), fileOf(req.body), {
      book_id: req.query.book_id,
      sees_cost: seesCost(req.user?.role),
      skipErrors: req.query.skip_errors === '1',
    });
    res.status(result.applied ? 200 : 422).json(result);
  } catch (err) { sendError(err, res, next); }
});

export default router;
