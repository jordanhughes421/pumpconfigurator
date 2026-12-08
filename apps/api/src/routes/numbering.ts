import { Router } from 'express';
import { HI_TYPE_CODES } from '@magnum-opus/shared';
import { ModelPartError } from '../services/modelParts.js';
import {
  DEFAULT_SCOPE,
  deleteScheme,
  listSchemes,
  parseScheme,
  previewScheme,
  saveScheme,
} from '../services/partNumbering.js';

const router: Router = Router();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isScope(v: unknown): v is string {
  return v === DEFAULT_SCOPE || (typeof v === 'string' && (HI_TYPE_CODES as readonly string[]).includes(v));
}

// GET /api/numbering/schemes — The default pattern and any per pump type overrides
router.get('/schemes', async (_req, res, next) => {
  try {
    res.json(await listSchemes());
  } catch (err) { next(err); }
});

// POST /api/numbering/preview — Sample numbers a pattern would produce; saves nothing
router.post('/preview', async (req, res, next) => {
  try {
    const { segments, separator, model_id } = req.body ?? {};
    const parsed = parseScheme(segments, separator);
    if ('error' in parsed) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    if (model_id != null && (typeof model_id !== 'string' || !UUID_RE.test(model_id))) {
      res.status(400).json({ error: 'model_id must be a UUID' });
      return;
    }
    res.json(await previewScheme(parsed.scheme, model_id));
  } catch (err) {
    if (err instanceof ModelPartError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// PUT /api/numbering/schemes/:scope — Save the default pattern or a pump type override
router.put('/schemes/:scope', async (req, res, next) => {
  try {
    const scope = req.params.scope;
    if (!isScope(scope)) {
      res.status(400).json({ error: `scope must be "default" or a pump type code` });
      return;
    }
    const parsed = parseScheme(req.body?.segments, req.body?.separator);
    if ('error' in parsed) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    await saveScheme(scope, parsed.scheme);
    res.json(await listSchemes());
  } catch (err) { next(err); }
});

// DELETE /api/numbering/schemes/:scope — Remove a saved pattern (back to the default or built-in one)
router.delete('/schemes/:scope', async (req, res, next) => {
  try {
    if (!isScope(req.params.scope)) {
      res.status(400).json({ error: `scope must be "default" or a pump type code` });
      return;
    }
    await deleteScheme(req.params.scope);
    res.json(await listSchemes());
  } catch (err) { next(err); }
});

export default router;
