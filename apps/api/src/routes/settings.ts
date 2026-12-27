import { Router } from 'express';
import { currentCompanyId, prisma } from '../lib/prisma.js';

import { ModelPartError } from '../services/modelParts.js';
import { getDiscountLimits, setDiscountLimits } from '../services/quotes.js';

const router: Router = Router();

/** About 400 KB of image once decoded; the web app shrinks a logo well below this. */
const MAX_LOGO_CHARS = 550_000;
const LOGO_RE = /^data:image\/(png|jpeg|svg\+xml|webp);base64,[A-Za-z0-9+/=]+$/;

const clean = (v: unknown, max: number) => {
  if (v == null) return null;
  const text = String(v).trim().slice(0, max);
  return text === '' ? null : text;
};

// GET /api/settings/company — company details for printed documents (empty until set)
router.get('/company', async (_req, res, next) => {
  try {
    const row = await prisma.companySettings.findUnique({ where: { id: currentCompanyId() } });
    res.json({ name: row?.name ?? null, contactLine: row?.contactLine ?? null, logoDataUrl: row?.logoDataUrl ?? null });
  } catch (err) { next(err); }
});

// PUT /api/settings/company — set any of name, contact_line, logo_data_url (null clears)
router.put('/company', async (req, res, next) => {
  try {
    const b = req.body ?? {};
    const data: { name?: string | null; contactLine?: string | null; logoDataUrl?: string | null } = {};
    if (b.name !== undefined) data.name = clean(b.name, 200);
    if (b.contact_line !== undefined) data.contactLine = clean(b.contact_line, 300);
    if (b.logo_data_url !== undefined) {
      if (b.logo_data_url === null || b.logo_data_url === '') data.logoDataUrl = null;
      else if (typeof b.logo_data_url !== 'string' || !LOGO_RE.test(b.logo_data_url)) {
        res.status(400).json({ error: 'The logo must be a PNG, JPEG, WebP or SVG image.' });
        return;
      } else if (b.logo_data_url.length > MAX_LOGO_CHARS) {
        res.status(400).json({ error: 'The logo is too large. Use an image under 400 KB.' });
        return;
      } else data.logoDataUrl = b.logo_data_url;
    }
    const row = await prisma.companySettings.upsert({ where: { id: currentCompanyId() }, create: { id: currentCompanyId(), ...data }, update: data });
    // The account goes by the name on the company's documents
    if (row.name) await prisma.company.update({ where: { id: row.id }, data: { name: row.name.slice(0, 100) } });
    res.json({ name: row.name, contactLine: row.contactLine, logoDataUrl: row.logoDataUrl });
  } catch (err) { next(err); }
});

// GET /api/settings/discount-limits — Largest quote discount per role without approval; null = no limit
router.get('/discount-limits', async (_req, res, next) => {
  try { res.json(await getDiscountLimits()); } catch (err) { next(err); }
});

// PUT /api/settings/discount-limits — { sales?, engineering? } in percent, null for no limit
router.put('/discount-limits', async (req, res, next) => {
  try { res.json(await setDiscountLimits(req.body)); }
  catch (err) {
    if (err instanceof ModelPartError) { res.status(err.status).json({ error: err.message }); return; }
    next(err);
  }
});

export default router;
