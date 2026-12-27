import type { RequestHandler } from 'express';
import { conflictMessage, reconcile, recordOfSave } from '../services/editConflicts.js';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** Refuses a save (409, code EDIT_CONFLICT) over a value someone else changed since the person loaded it. */
export const refuseEditConflicts: RequestHandler = async (req, res, next) => {
  if (req.method !== 'PUT' || !isObject(req.body) || !('based_on' in req.body)) { next(); return; }
  const { based_on: basedOn, ...body } = req.body;
  req.body = body;
  // A wrong id or a wrong body is answered by the route itself
  if (!isObject(basedOn) || (!UUID.test(req.path) && !req.path.startsWith('/settings/'))) { next(); return; }
  if ('configuration_id' in body && !UUID.test(String(body.configuration_id))) { next(); return; }
  try {
    const current = await recordOfSave(req.path, body);
    if (current) {
      const result = reconcile(body, basedOn, current);
      if (result.conflicts.length > 0) {
        res.status(409).json({ error: conflictMessage(result.conflicts), code: 'EDIT_CONFLICT', fields: result.conflicts });
        return;
      }
      req.body = result.body;
    }
    next();
  } catch (err) { next(err); }
};
