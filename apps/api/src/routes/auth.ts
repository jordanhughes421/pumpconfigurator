import { Router, type NextFunction, type Request, type Response } from 'express';
import { ReportLimiter } from '../services/errorMonitor.js';
import { tokenOf } from '../middleware/auth.js';
import { ModelPartError } from '../services/modelParts.js';
import {
  AREA_ROLES, ROLE_LABELS, acceptInvite, appIsOpen, claimMainCompany, claimOpen, createUser, deleteInvite,
  getInvite, listUsers, login, logout, signUp, signUpOpen, updateUser, userForToken, type SessionUser,
} from '../services/auth.js';
import { clearTwoStep, confirmTwoStep, renewBackupCodes, requireTwoStep, startTwoStep, stopTwoStep, twoStepState } from '../services/twoStep.js';
import { emailOn } from '../services/email.js';
import { confirmSignUp, getSignUp, invite, requestReset, requestSignUp, requestVerify, resetPassword, verifyEmail } from '../services/emailLinks.js';

const router: Router = Router();
// Per address, on top of the per-email wait in login(): stops one machine trying many emails
const attempts = new ReportLimiter(20, 60_000);
// A new company copies the whole sample catalog, so one address gets only a few
const signUps = new ReportLimiter(5, 60 * 60_000);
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
    res.json({
      sign_in_required: !(await appIsOpen()),
      sign_up_open: signUpOpen(),
      claim_open: await claimOpen(),
      email_on: emailOn(),
      user: await userForToken(tokenOf(req)),
      roles: ROLE_LABELS,
      areas: AREA_ROLES,
    });
  } catch (err) { fail(err, res, next); }
});

// POST /api/auth/signup — { company, name, email, password } a new company with this person as its admin.
// Where the server sends email, no password: it answers 202 and sends a link to finish with.
router.post('/signup', limited, async (req, res, next) => {
  try {
    if (!signUps.allow(req.ip || 'unknown')) { res.status(429).json({ error: 'Too many new accounts from here. Try again in an hour.' }); return; }
    if (emailOn()) {
      await requestSignUp(req.body ?? {});
      res.status(202).json({ email_sent: true });
      return;
    }
    res.status(201).json(await signUp(req.body ?? {}));
  } catch (err) { fail(err, res, next); }
});

// POST /api/auth/signup/link — { token } what was typed when asking for the link
router.post('/signup/link', limited, async (req, res, next) => {
  try { res.json(await getSignUp(req.body?.token)); } catch (err) { fail(err, res, next); }
});

// POST /api/auth/signup/confirm — { token, company, name, password } make the company
router.post('/signup/confirm', limited, async (req, res, next) => {
  try { res.status(201).json(await confirmSignUp(req.body ?? {})); } catch (err) { fail(err, res, next); }
});

// POST /api/auth/password/forgot — { email } answers the same whether or not there is an account
router.post('/password/forgot', limited, (req, res) => {
  if (!emailOn()) { res.status(404).json({ error: 'This server does not send email. Ask an admin of your company to set a new password.' }); return; }
  // sendMail records its own failures; anything else is recorded as an unhandled rejection
  void requestReset(req.body?.email).catch(err => { if (!(err instanceof ModelPartError)) throw err; });
  res.status(202).json({ ok: true });
});

// POST /api/auth/password/reset — { token, password } the new password, and a session
router.post('/password/reset', limited, async (req, res, next) => {
  try { res.json(await resetPassword(req.body ?? {})); } catch (err) { fail(err, res, next); }
});

// POST /api/auth/email/send — Send the signed-in person a link to confirm their address
router.post('/email/send', limited, async (req, res, next) => {
  try {
    if (!req.user) { res.status(401).json({ error: 'Sign in to continue' }); return; }
    await requestVerify(req.user);
    res.status(202).json({ ok: true });
  } catch (err) { fail(err, res, next); }
});

// POST /api/auth/email/confirm — { token } the address is confirmed
router.post('/email/confirm', limited, async (req, res, next) => {
  try { await verifyEmail(req.body?.token); res.json({ ok: true }); } catch (err) { fail(err, res, next); }
});

// GET /api/auth/join/:token — Who the invitation is for
router.get('/join/:token', limited, async (req, res, next) => {
  try { res.json(await getInvite(String(req.params.token))); } catch (err) { fail(err, res, next); }
});

// POST /api/auth/join/:token — { name, password } accept the invitation
router.post('/join/:token', limited, async (req, res, next) => {
  try { res.status(201).json(await acceptInvite(String(req.params.token), req.body ?? {})); } catch (err) { fail(err, res, next); }
});

// POST /api/auth/setup — { name, email, password, claim_code } the first admin of the main company
router.post('/setup', limited, async (req, res, next) => {
  try { res.status(201).json(await claimMainCompany(req.body ?? {})); } catch (err) { fail(err, res, next); }
});

// POST /api/auth/login — { email, password, code } answers { two_step: true } when the code is still to be typed
router.post('/login', limited, async (req, res, next) => {
  try { res.json(await login(req.body?.email, req.body?.password, req.body?.code)); } catch (err) { fail(err, res, next); }
});

// POST /api/auth/logout — End this session
router.post('/logout', async (req, res, next) => {
  try {
    await logout(tokenOf(req));
    res.json({ ok: true });
  } catch (err) { fail(err, res, next); }
});

/** Routes about the signed-in person's own two-step sign-in. */
const own = (work: (req: Request & { user: SessionUser }) => Promise<unknown>) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) { res.status(401).json({ error: 'Sign in to continue' }); return; }
    res.json((await work(req as Request & { user: SessionUser })) ?? { ok: true });
  } catch (err) { fail(err, res, next); }
};
// GET /api/auth/two-step — Since when it is on, and how many backup codes are left
router.get('/two-step', own(req => twoStepState(req.user)));
// POST /api/auth/two-step/start — { password } a secret for the authenticator app
router.post('/two-step/start', limited, own(req => startTwoStep(req.user, req.body ?? {})));
// POST /api/auth/two-step/confirm — { code } turns it on and answers the backup codes
router.post('/two-step/confirm', limited, own(req => confirmTwoStep(req.user, req.body ?? {}, tokenOf(req) ?? '')));
// POST /api/auth/two-step/codes — { password, code } new backup codes; the old ones stop working
router.post('/two-step/codes', limited, own(req => renewBackupCodes(req.user, req.body ?? {})));
// POST /api/auth/two-step/off — { password, code }
router.post('/two-step/off', limited, own(req => stopTwoStep(req.user, req.body ?? {})));
// PUT /api/auth/two-step/required — { required } for everyone in the company (admin)
router.put('/two-step/required', own(req => {
  if (req.user.role !== 'admin') throw new ModelPartError(403, 'Only an admin can change this');
  return requireTwoStep(req.user, req.body?.required);
}));
// DELETE /api/auth/users/:id/two-step — Turn it off for a colleague who lost their phone (admin)
router.delete('/users/:id/two-step', async (req, res, next) => {
  try {
    if (req.user?.role !== 'admin') { res.status(403).json({ error: 'Only an admin can change users' }); return; }
    await clearTwoStep(req.params.id, req.user);
    res.json(await listUsers());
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
    if (req.user?.role !== 'admin') { res.status(403).json({ error: 'Only an admin can add users' }); return; }
    await createUser(req.body ?? {});
    res.status(201).json(await listUsers());
  } catch (err) { fail(err, res, next); }
});

// POST /api/auth/invites — { email, role, send_email } (admin). Sent by email, or else the token is in this answer only.
router.post('/invites', async (req, res, next) => {
  try {
    if (req.user?.role !== 'admin') { res.status(403).json({ error: 'Only an admin can invite people' }); return; }
    const made = await invite(req.body ?? {}, req.user.name);
    res.status(201).json({ ...made, ...(await listUsers()) });
  } catch (err) { fail(err, res, next); }
});

// DELETE /api/auth/invites/:id — Withdraw an invitation (admin)
router.delete('/invites/:id', async (req, res, next) => {
  try {
    if (req.user?.role !== 'admin') { res.status(403).json({ error: 'Only an admin can withdraw an invitation' }); return; }
    await deleteInvite(req.params.id);
    res.json(await listUsers());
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
