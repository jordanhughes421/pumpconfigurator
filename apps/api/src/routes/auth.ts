import { Router, type NextFunction, type Request, type Response } from 'express';
import { ReportLimiter } from '../services/errorMonitor.js';
import { tokenOf } from '../middleware/auth.js';
import { ModelPartError } from '../services/modelParts.js';
import { AREA_ROLES, ROLE_LABELS, anyUsers, createUser, listUsers, login, logout, setupFirstAdmin, updateUser, userForToken } from '../services/auth.js';

const router: Router = Router();
// Per address, on top of the per-email wait in login(): stops one machine trying many emails
const attempts = new ReportLimiter(20, 60_000);
function limited(req: Request, res: Response, next: NextFunction) {
  if (attempts.allow(req.ip || 'unknown')) { next(); return; }
  res.status(429).json({ error: 'Too many attempts. Wait a minute and try again.' });
}

function fail(err: unknown, res: Response, next: NextFunction) {
  if (err instanceof ModelPartError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  next(err);
}

// GET /api/auth/status — Whether sign-in is set up, and who is signed in
router.get('/status', async (req, res, next) => {
  try {
    const setUp = await anyUsers();
    res.json({
      sign_in_required: setUp,
      user: setUp ? await userForToken(tokenOf(req)) : null,
      roles: ROLE_LABELS,
      areas: AREA_ROLES,
    });
  } catch (err) { fail(err, res, next); }
});

// POST /api/auth/setup — { name, email, password } create the first admin; turns sign-in on
router.post('/setup', limited, async (req, res, next) => {
  try { res.status(201).json(await setupFirstAdmin(req.body ?? {})); } catch (err) { fail(err, res, next); }
});

// POST /api/auth/login — { email, password }
router.post('/login', limited, async (req, res, next) => {
  try { res.json(await login(req.body?.email, req.body?.password)); } catch (err) { fail(err, res, next); }
});

// POST /api/auth/logout — End this session
router.post('/logout', async (req, res, next) => {
  try {
    await logout(tokenOf(req));
    res.json({ ok: true });
  } catch (err) { fail(err, res, next); }
});

// GET /api/auth/users — Everyone with an account (admin)
router.get('/users', async (req, res, next) => {
  try {
    if (req.user && req.user.role !== 'admin') { res.status(403).json({ error: 'Only an admin can see the users' }); return; }
    res.json(await listUsers());
  } catch (err) { fail(err, res, next); }
});

// POST /api/auth/users — { name, email, password, role } (admin)
router.post('/users', async (req, res, next) => {
  try {
    if (!(await anyUsers())) { res.status(409).json({ error: 'Create the first admin account first' }); return; }
    if (req.user?.role !== 'admin') { res.status(403).json({ error: 'Only an admin can add users' }); return; }
    await createUser(req.body ?? {});
    res.status(201).json(await listUsers());
  } catch (err) { fail(err, res, next); }
});

// PUT /api/auth/users/:id — Name, email, role, active, or a new password (admin)
router.put('/users/:id', async (req, res, next) => {
  try {
    // requireAuth already allows this for admins only; checked here too because it hands out roles
    if (req.user && req.user.role !== 'admin') { res.status(403).json({ error: 'Only an admin can change users' }); return; }
    await updateUser(req.params.id, req.body ?? {});
    res.json(await listUsers());
  } catch (err) { fail(err, res, next); }
});

export default router;
