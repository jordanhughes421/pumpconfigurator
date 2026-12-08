import { Router, type NextFunction, type Response } from 'express';
import { ModelPartError } from '../services/modelParts.js';
import { createDocument, deleteDocument, listDocuments, updateDocument } from '../services/documentLinks.js';

const router: Router = Router();

function fail(err: unknown, res: Response, next: NextFunction) {
  if (err instanceof ModelPartError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  next(err);
}

// GET /api/documents?ownerKind=part|impeller|volute&ownerId= — Drawings and documents of one record
router.get('/', async (req, res, next) => {
  try { res.json(await listDocuments(req.query.ownerKind, req.query.ownerId)); } catch (err) { fail(err, res, next); }
});

// POST /api/documents?ownerKind=&ownerId= — { kind, number, title, url, revision }
router.post('/', async (req, res, next) => {
  try { res.status(201).json(await createDocument(req.query.ownerKind ?? req.body?.owner_kind, req.query.ownerId ?? req.body?.owner_id, req.body ?? {})); } catch (err) { fail(err, res, next); }
});

// PUT /api/documents/:id — Change a document link; returns the owner's fresh list
router.put('/:id', async (req, res, next) => {
  try { res.json(await updateDocument(req.params.id, req.body ?? {})); } catch (err) { fail(err, res, next); }
});

// DELETE /api/documents/:id — Remove a document link; returns the owner's fresh list
router.delete('/:id', async (req, res, next) => {
  try { res.json(await deleteDocument(req.params.id)); } catch (err) { fail(err, res, next); }
});

export default router;
