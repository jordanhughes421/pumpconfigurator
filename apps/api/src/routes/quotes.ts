import { Router, type NextFunction, type Response } from 'express';
import { ModelPartError } from '../services/modelParts.js';
import {
  approveDiscount, compareRevisions, createQuote, deleteQuote, getQuote, getRevision, issueRevision, listQuotes, quoteReadiness,
  removeQuoteLine, setQuoteLine, updateQuote,
} from '../services/quotes.js';
import { removeShare, setShare } from '../services/quoteShare.js';
import { createOrderPack } from '../services/orderPacks.js';

const router: Router = Router();

function fail(err: unknown, res: Response, next: NextFunction) {
  if (err instanceof ModelPartError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  next(err);
}

// GET /api/quotes?projectId= — Quotes, newest number first
router.get('/', async (req, res, next) => {
  try { res.json(await listQuotes(req.query.projectId)); } catch (err) { fail(err, res, next); }
});

// POST /api/quotes — { project_id, configuration_ids?, ...fields } a draft with every pump of the project, or only the pumps listed
router.post('/', async (req, res, next) => {
  try {
    const id = await createQuote(req.body?.project_id, req.body);
    res.status(201).json(await getQuote(id, req.user?.role ?? null));
  } catch (err) { fail(err, res, next); }
});

// GET /api/quotes/:id — The quote as it stands, its revisions and what changed since the last one
router.get('/:id', async (req, res, next) => {
  try { res.json(await getQuote(req.params.id, req.user?.role ?? null)); } catch (err) { fail(err, res, next); }
});

// PUT /api/quotes/:id — Customer, terms, discount, status
router.put('/:id', async (req, res, next) => {
  try {
    await updateQuote(req.params.id, req.body ?? {});
    res.json(await getQuote(req.params.id, req.user?.role ?? null));
  } catch (err) { fail(err, res, next); }
});

// DELETE /api/quotes/:id — Only before the first issue
router.delete('/:id', async (req, res, next) => {
  try { res.json({ project_id: await deleteQuote(req.params.id) }); } catch (err) { fail(err, res, next); }
});

// PUT /api/quotes/:id/lines — { configuration_id, quantity } add a pump or change its quantity
router.put('/:id/lines', async (req, res, next) => {
  try {
    await setQuoteLine(req.params.id, req.body?.configuration_id, req.body?.quantity);
    res.json(await getQuote(req.params.id, req.user?.role ?? null));
  } catch (err) { fail(err, res, next); }
});

// DELETE /api/quotes/:id/lines/:configurationId — Take a pump off the quote
router.delete('/:id/lines/:configurationId', async (req, res, next) => {
  try {
    await removeQuoteLine(req.params.id, req.params.configurationId);
    res.json(await getQuote(req.params.id, req.user?.role ?? null));
  } catch (err) { fail(err, res, next); }
});

// GET /api/quotes/:id/readiness — What stops the pumps on the quote from being offered
router.get('/:id/readiness', async (req, res, next) => {
  try { res.json(await quoteReadiness(req.params.id, req.user?.role ?? null)); } catch (err) { fail(err, res, next); }
});

// POST /api/quotes/:id/issue — { note, override_reason? } freeze the quote as the next revision
router.post('/:id/issue', async (req, res, next) => {
  try {
    const revision = await issueRevision(req.params.id, req.body?.note, req.user?.name ?? null, req.user?.role ?? null, { override: req.body?.override_reason });
    res.status(201).json({ issued: revision, ...(await getQuote(req.params.id, req.user?.role ?? null)) });
  } catch (err) { fail(err, res, next); }
});

// POST /api/quotes/:id/approve-discount — An admin approves the discount as it stands
router.post('/:id/approve-discount', async (req, res, next) => {
  try {
    if (!req.user) { res.status(409).json({ error: 'Turn on sign-in under Settings first: an approval needs a named admin' }); return; }
    if (req.user.role !== 'admin') { res.status(403).json({ error: 'Only an admin can approve a discount' }); return; }
    await approveDiscount(req.params.id, req.user.name);
    res.json(await getQuote(req.params.id, req.user.role));
  } catch (err) { fail(err, res, next); }
});

// PUT /api/quotes/:id/share — { show_prices? } turn the customer link on, or change what it shows
router.put('/:id/share', async (req, res, next) => {
  try {
    await setShare(req.params.id, req.body, req.user?.name ?? null);
    res.json(await getQuote(req.params.id, req.user?.role ?? null));
  } catch (err) { fail(err, res, next); }
});

// DELETE /api/quotes/:id/share — Turn the customer link off
router.delete('/:id/share', async (req, res, next) => {
  try {
    await removeShare(req.params.id);
    res.json(await getQuote(req.params.id, req.user?.role ?? null));
  } catch (err) { fail(err, res, next); }
});

// POST /api/quotes/:id/order-pack — { po_number? } freeze the ordered revision's pumps as the order pack
router.post('/:id/order-pack', async (req, res, next) => {
  try {
    const id = await createOrderPack(req.params.id, req.body, req.user?.name ?? null);
    res.status(201).json({ id });
  } catch (err) { fail(err, res, next); }
});

// GET /api/quotes/:id/compare?from=0&to=live — What changed between two states
router.get('/:id/compare', async (req, res, next) => {
  try { res.json(await compareRevisions(req.params.id, req.query.from, req.query.to)); } catch (err) { fail(err, res, next); }
});

// GET /api/quotes/:id/revisions/:revision — One revision as issued
router.get('/:id/revisions/:revision', async (req, res, next) => {
  try { res.json(await getRevision(req.params.id, req.params.revision)); } catch (err) { fail(err, res, next); }
});

export default router;
