// Sign-in and roles. People sign in with an email and a password and get a session
// token the browser sends with every request. A role decides what a person may change:
//
//   sales        projects, pumps and quotes
//   engineering  the above, plus the catalog and model engineering data
//   admin        everything, including prices, company settings and users
//
// Each person belongs to one company and can read everything of it, and nothing of any other
// (lib/prisma.ts). A company starts with whoever signs it up, as its admin; others join by an
// invitation link. The app always needs sign-in, except on a developer's machine and in the
// tests, where SIGN_IN=off opens the main company until its first account exists.
//
// The pure functions at the top hold the rules; the functions below load and save.

import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { MAIN_COMPANY, currentCompanyId, prisma, systemPrisma } from '../lib/prisma.js';
import { copySampleCatalog } from './companies.js';
import { ModelPartError } from './modelParts.js';
import { cleanCode, matchingStep } from './totp.js';

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// --- Pure rules --------------------------------------------------------------

export const ROLES = ['admin', 'engineering', 'sales'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABELS: Record<Role, string> = { admin: 'Admin', engineering: 'Engineering', sales: 'Sales' };

/** What a write changes. Each area lists the roles that may change it. */
export type Area = 'projects' | 'catalog' | 'prices' | 'settings' | 'users';
export const AREA_ROLES: Record<Area, readonly Role[]> = {
  projects: ['admin', 'engineering', 'sales'],
  catalog: ['admin', 'engineering'],
  prices: ['admin'],
  settings: ['admin'],
  users: ['admin'],
};
const AREA_LABELS: Record<Area, string> = {
  projects: 'projects and quotes', catalog: 'the catalog and model data', prices: 'prices', settings: 'company settings', users: 'users',
};

/** POST routes that only calculate or look up, so every signed-in person may call them. */
const READ_ONLY_POSTS = ['/api/pumps/search', '/api/pumps/compare', '/api/numbering/preview', '/api/materials/validate', '/api/curves/operating-point'];

/**
 * The path as Express routes it: Express matches routes without regard to case, so
 * /API/Price-Books reaches the price book routes. Every check on the path must see it
 * the same way, or a different spelling slips past the role rules.
 */
export function normalizePath(path: string): string {
  return path.split('?')[0].toLowerCase().replace(/\/+$/, '');
}

/** The area a request changes, or null when it changes nothing. `path` is the full path, e.g. /api/quotes/1. */
export function areaOf(method: string, path: string): Area | null {
  const m = method.toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return null;
  const p = normalizePath(path);
  // A preview works something out and saves nothing (e.g. /api/geometry/models/:id/scale/preview)
  if (READ_ONLY_POSTS.includes(p) || p.endsWith('/preview')) return null;
  if (p.startsWith('/api/auth/users') || p.startsWith('/api/auth/invites')) return 'users';
  if (p.startsWith('/api/auth')) return null;
  if (p.startsWith('/api/price-books')) return 'prices';
  // Bulk import: checking a file changes nothing; loading prices needs the prices role
  if (/^\/api\/import\/[^/]+\/preview$/.test(p)) return null;
  if (p.startsWith('/api/import/prices')) return 'prices';
  if (p.startsWith('/api/settings')) return 'settings';
  // Error monitoring: anyone's browser may report a problem; managing the list is for admins
  if (p === '/api/errors/report') return null;
  // Customer links are used without an account; the token in the address is checked instead
  if (p.startsWith('/api/public/')) return null;
  if (p.startsWith('/api/errors')) return 'settings';
  if (p.startsWith('/api/projects') || p.startsWith('/api/demo') || p.startsWith('/api/configurations') || p.startsWith('/api/quotes') || p.startsWith('/api/orders') || p.startsWith('/api/special-requests')) return 'projects';
  // Everything else is catalog or engineering data: models, materials, curves, geometry, numbering, documents
  return 'catalog';
}

/** Internal cost and margin are for admins. While sign-in is off (no role) nothing is hidden. */
export function seesCost(role: string | null | undefined): boolean {
  return !role || role === 'admin';
}

export function can(role: Role, area: Area): boolean {
  return AREA_ROLES[area].includes(role);
}

/** Why a role may not make a request, or null when it may. */
export function refusal(role: Role, method: string, path: string): string | null {
  const area = areaOf(method, path);
  if (!area || can(role, area)) return null;
  const allowed = AREA_ROLES[area].map(r => ROLE_LABELS[r]).join(' or ');
  return `Your role (${ROLE_LABELS[role]}) cannot change ${AREA_LABELS[area]}. Ask someone with the ${allowed} role.`;
}

export function hashPassword(password: string, salt = randomBytes(16).toString('hex')): string {
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}

export function passwordMatches(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = scryptSync(password, salt, 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export interface UserInput { name?: unknown; email?: unknown; password?: unknown; role?: unknown; active?: unknown }

/** Validate the fields of a user. With `all`, name, email and password are required. */
export function parseUser(input: UserInput | null | undefined, all: boolean) {
  const out: { name?: string; email?: string; password?: string; role?: Role; active?: boolean } = {};
  const i = input ?? {};
  if (i.name !== undefined || all) {
    if (typeof i.name !== 'string' || !i.name.trim() || i.name.trim().length > 100) throw new ModelPartError(400, 'Enter a name, up to 100 characters');
    out.name = i.name.trim();
  }
  if (i.email !== undefined || all) {
    if (typeof i.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(i.email.trim()) || i.email.trim().length > 200) throw new ModelPartError(400, 'Enter a valid email address');
    out.email = i.email.trim().toLowerCase();
  }
  if (i.password !== undefined || all) {
    if (typeof i.password !== 'string' || i.password.length < 10 || i.password.length > 200) throw new ModelPartError(400, 'The password must be at least 10 characters');
    out.password = i.password;
  }
  if (i.role !== undefined) {
    if (!(ROLES as readonly unknown[]).includes(i.role)) throw new ModelPartError(400, `Role must be one of: ${ROLES.join(', ')}`);
    out.role = i.role as Role;
  }
  if (i.active !== undefined) {
    if (typeof i.active !== 'boolean') throw new ModelPartError(400, 'active must be true or false');
    out.active = i.active;
  }
  return out;
}

/** The company name typed at sign-up. */
export function parseCompanyName(v: unknown): string {
  if (typeof v !== 'string' || !v.trim() || v.trim().length > 100) throw new ModelPartError(400, 'Enter your company name, up to 100 characters');
  return v.trim();
}

/** Whether the code typed is the one set on the server. Without one on the server nothing matches. */
export function claimCodeMatches(typed: unknown, expected: string | undefined): boolean {
  if (typeof typed !== 'string' || !expected || expected.length < 12) return false;
  return timingSafeEqual(Buffer.from(hashToken(typed.trim())), Buffer.from(hashToken(expected)));
}

/** Too many wrong passwords for one email: wait before trying again. */
export class LoginThrottle {
  private fails = new Map<string, { count: number; until: number }>();
  constructor(private limit = 5, private waitMs = 60_000) {}
  blockedFor(key: string, now = Date.now()): number {
    const f = this.fails.get(key);
    return f && f.count >= this.limit && f.until > now ? Math.ceil((f.until - now) / 1000) : 0;
  }
  fail(key: string, now = Date.now()) {
    const f = this.fails.get(key);
    const count = f && f.until > now ? f.count + 1 : 1;
    // Many different emails must not grow the list without end
    if (!f && this.fails.size > 10_000) for (const [k, v] of this.fails) if (v.until <= now) this.fails.delete(k);
    this.fails.set(key, { count, until: now + this.waitMs });
  }
  clear(key: string) { this.fails.delete(key); }
}

// --- Data access -------------------------------------------------------------

const SESSION_DAYS = 14;
const DUMMY_HASH = hashPassword(randomBytes(16).toString('hex'));
const throttle = new LoginThrottle();
/** Wrong codes, and wrong passwords typed while signed in, per account. Six digits can be guessed, so the wait is long. */
export const codeThrottle = new LoginThrottle(5, 15 * 60_000);
/** After a password reset the person need not wait for earlier wrong passwords. */
export const clearThrottle = (email: string) => throttle.clear(email);

export interface SessionUser {
  id: string; name: string; email: string; role: Role;
  company: { id: string; name: string; two_step_required: boolean };
  /** Belongs to the company that runs the site, which looks after the problem list */
  runs_site: boolean;
  /** Has opened a link sent to their address */
  email_verified: boolean;
  /** Signs in with a code from an authenticator app as well */
  two_step: boolean;
}
type UserRow = { id: string; name: string; email: string; role: string; emailVerifiedAt: Date | null; twoStepOnAt: Date | null; company: { id: string; name: string; twoStepRequired: boolean } };
export const publicUser = (u: UserRow): SessionUser => ({
  id: u.id, name: u.name, email: u.email, role: u.role as Role,
  company: { id: u.company.id, name: u.company.name, two_step_required: u.company.twoStepRequired }, runs_site: u.company.id === MAIN_COMPANY,
  email_verified: u.emailVerifiedAt !== null, two_step: u.twoStepOnAt !== null,
});

/** SIGN_IN=off: for development and tests only, and ignored on Render. Otherwise sign-in is needed. */
const signInOff = () => process.env.SIGN_IN === 'off' && !process.env.RENDER;

/** Whether requests without an account are let in, on the main company's data. */
export async function appIsOpen(): Promise<boolean> {
  return signInOff() && !(await mainHasUsers());
}

// Asked on every request while SIGN_IN=off, so remember it briefly
let known: { any: boolean; at: number } | null = null;
async function mainHasUsers(): Promise<boolean> {
  if (known && Date.now() - known.at < 5000) return known.any;
  known = { any: (await prisma.appUser.count({ where: { companyId: MAIN_COMPANY } })) > 0, at: Date.now() };
  return known.any;
}
/** Forget the remembered answer; used when users are created. */
function forgetUsers() { known = null; }

export async function startSession(userId: string): Promise<string> {
  const token = randomBytes(32).toString('hex');
  await prisma.appSession.create({
    data: { userId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + SESSION_DAYS * 86400000) },
  });
  return token;
}

/** The user a token belongs to, or null when it is unknown, expired or the user is switched off. */
export async function userForToken(token: string | null | undefined): Promise<SessionUser | null> {
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  const session = await prisma.appSession.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: { include: { company: true } } } });
  if (!session || session.expiresAt < new Date() || !session.user.active) return null;
  return publicUser(session.user);
}

/** New accounts can be made unless the server says SIGN_UP=off. Invitations always work. */
export const signUpOpen = () => process.env.SIGN_UP !== 'off';

const emailTaken = () => new ModelPartError(409, 'That email address already has an account. Sign in instead.');

/** Whether the main company has data waiting for its owner: nobody has an account there and a claim code is set. */
export async function claimOpen(): Promise<boolean> {
  return !!process.env.CLAIM_CODE && !(await mainHasUsers());
}

/**
 * Create the first account of the main company, which owns the data from before accounts
 * existed. It takes the claim code set on the server, so a passer-by cannot take the data over.
 */
export async function claimMainCompany(input: UserInput & { claim_code?: unknown }) {
  if (!(await appIsOpen()) && !claimCodeMatches(input.claim_code, process.env.CLAIM_CODE)) throw new ModelPartError(403, 'The claim code is not right.');
  const fields = parseUser(input, true);
  const user = await systemPrisma.$transaction(async tx => {
    // One claim at a time, so two cannot both find the company empty
    await tx.$queryRaw`SELECT id FROM company WHERE id = ${MAIN_COMPANY} FOR UPDATE`;
    if (await tx.appUser.count({ where: { companyId: MAIN_COMPANY } })) throw new ModelPartError(409, 'This company already has an admin. Ask them for an invitation.');
    if (await tx.appUser.findUnique({ where: { email: fields.email! } })) throw emailTaken();
    return tx.appUser.create({ data: newUser(fields, 'admin', MAIN_COMPANY), include: { company: true } });
  });
  forgetUsers();
  return { token: await startSession(user.id), user: publicUser(user) };
}

const newUser = (f: { name?: string; email?: string; password?: string }, role: Role, companyId: string, verified = false) =>
  ({ name: f.name!, email: f.email!, role, companyId, passwordHash: hashPassword(f.password!), lastLoginAt: new Date(), emailVerifiedAt: verified ? new Date() : null });

/** Sign-up in one step, for a server that sends no email (services/emailLinks.ts has the other). */
export async function signUp(input: UserInput & { company?: unknown }) {
  if (!signUpOpen()) throw new ModelPartError(403, 'New accounts are not open. Ask your company admin for an invitation.');
  const name = parseCompanyName(input.company);
  return createCompany(name, parseUser(input, true));
}

/**
 * A new company with its own copy of the sample catalog; whoever signs up is its admin.
 * `useLink` uses up the emailed link in the same transaction, which confirms the address.
 */
export async function createCompany(name: string, fields: { name?: string; email?: string; password?: string }, useLink?: (tx: Prisma.TransactionClient) => Promise<void>) {
  if (await prisma.appUser.findUnique({ where: { email: fields.email! } })) throw emailTaken();
  try {
    const user = await systemPrisma.$transaction(async tx => {
      await useLink?.(tx);
      const company = await tx.company.create({ data: { name } });
      await copySampleCatalog(tx, company.id);
      // The same name goes on the company's documents until they change it in Settings
      await tx.$queryRaw`SELECT set_config('app.company_id', ${company.id}, true)`;
      await tx.companySettings.create({ data: { id: company.id, name } });
      return tx.appUser.create({ data: newUser(fields, 'admin', company.id, !!useLink), include: { company: true } });
    }, { timeout: 60_000, maxWait: 10_000 });
    forgetUsers();
    return { token: await startSession(user.id), user: publicUser(user) };
  } catch (err) {
    if ((err as { code?: string }).code === 'P2002') throw emailTaken();
    throw err;
  }
}

export const INVITE_DAYS = 7;

/** Invite someone to the current company. The token is given out once; asking again replaces it. */
export async function createInvite(input: UserInput, createdBy: string | null, emailed: boolean): Promise<{ token: string; company: string }> {
  const fields = parseUser({ role: 'sales', name: 'x', password: 'not used yet', email: input?.email, ...(input?.role !== undefined ? { role: input.role } : {}) }, true);
  const email = fields.email!;
  const role = fields.role!;
  if (await prisma.appUser.findUnique({ where: { email } })) throw new ModelPartError(409, 'Someone already has an account with that email address');
  const companyId = currentCompanyId();
  const token = randomBytes(32).toString('hex');
  const data = { tokenHash: hashToken(token), role, createdBy, emailed, expiresAt: new Date(Date.now() + INVITE_DAYS * 86400000) };
  const invite = await prisma.appInvite.upsert({ where: { companyId_email: { companyId, email } }, create: { companyId, email, ...data }, update: data, include: { company: true } });
  return { token, company: invite.company.name };
}

export async function deleteInvite(id: string) {
  await prisma.appInvite.deleteMany({ where: { id, companyId: currentCompanyId() } });
}

async function openInvite(token: string) {
  const invite = /^[0-9a-f]{64}$/.test(token) ? await prisma.appInvite.findUnique({ where: { tokenHash: hashToken(token) }, include: { company: true } }) : null;
  if (!invite || invite.expiresAt < new Date()) throw new ModelPartError(404, 'This invitation has been used or has expired. Ask your company admin for a new one.');
  return invite;
}

export async function getInvite(token: string) {
  const invite = await openInvite(token);
  return { company: invite.company.name, email: invite.email, role: invite.role };
}

/** The invited person picks a name and password; company, email and role come from the invitation. */
export async function acceptInvite(token: string, input: UserInput) {
  const invite = await openInvite(token);
  const fields = parseUser({ name: input?.name, password: input?.password, email: invite.email }, true);
  const user = await systemPrisma.$transaction(async tx => {
    // Used up first, so that the same link cannot be accepted twice
    if ((await tx.appInvite.deleteMany({ where: { id: invite.id, tokenHash: invite.tokenHash } })).count === 0) throw new ModelPartError(409, 'This invitation has just been used.');
    if (await tx.appUser.findUnique({ where: { email: invite.email } })) throw emailTaken();
    return tx.appUser.create({ data: newUser(fields, invite.role as Role, invite.companyId, invite.emailed), include: { company: true } });
  });
  forgetUsers();
  return { token: await startSession(user.id), user: publicUser(user) };
}

/**
 * Whether a typed code is the one the person's app shows, or one of their backup codes. A code
 * that matches is used up in the same statement, so two sign-ins cannot share it.
 */
export async function secondStepMatches(user: { id: string; twoStepSecret: string | null; twoStepLastUsed: number | null; twoStepCodes: string[] }, typed: unknown): Promise<boolean> {
  const wait = codeThrottle.blockedFor(user.id);
  if (wait > 0) throw new ModelPartError(429, `Too many attempts. Try again in ${Math.ceil(wait / 60)} minutes.`);
  const code = cleanCode(typed);
  let used = 0;
  const step = user.twoStepSecret ? matchingStep(user.twoStepSecret, code, user.twoStepLastUsed) : null;
  if (step !== null) {
    used = (await prisma.appUser.updateMany({
      where: { id: user.id, OR: [{ twoStepLastUsed: null }, { twoStepLastUsed: { lt: step } }] }, data: { twoStepLastUsed: step },
    })).count;
  } else if (user.twoStepCodes.includes(hashToken(code))) {
    used = (await prisma.appUser.updateMany({
      where: { id: user.id, twoStepCodes: { equals: user.twoStepCodes } }, data: { twoStepCodes: user.twoStepCodes.filter(c => c !== hashToken(code)) },
    })).count;
  }
  if (used === 0) codeThrottle.fail(user.id); else codeThrottle.clear(user.id);
  return used > 0;
}

/** Sign in. With two-step sign-in on, the answer to a right password alone is that a code is needed. */
export async function login(emailIn: unknown, password: unknown, code?: unknown) {
  const email = typeof emailIn === 'string' ? emailIn.trim().toLowerCase() : '';
  const wait = throttle.blockedFor(email);
  if (wait > 0) throw new ModelPartError(429, `Too many attempts. Try again in ${wait} seconds.`);
  const user = email ? await prisma.appUser.findUnique({ where: { email }, include: { company: true } }) : null;
  // Check a password even when there is no such account, so the answer takes as long
  // either way and the timing does not tell which email addresses have an account
  const matches = typeof password === 'string' && passwordMatches(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !user.active || !matches) {
    throttle.fail(email);
    throw new ModelPartError(401, 'The email or password is not right');
  }
  throttle.clear(email);
  if (user.twoStepOnAt) {
    if (code === undefined) return { two_step: true as const };
    if (!(await secondStepMatches(user, code))) throw new ModelPartError(401, 'That code is not right or was used already. Type the one the app shows now.');
  }
  await prisma.appUser.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await prisma.appSession.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  return { token: await startSession(user.id), user: publicUser(user) };
}

export async function logout(token: string | null | undefined) {
  if (token) await prisma.appSession.deleteMany({ where: { tokenHash: hashToken(token) } });
}

export async function listUsers() {
  const companyId = currentCompanyId();
  const [rows, invites] = await Promise.all([
    prisma.appUser.findMany({ where: { companyId }, orderBy: { name: 'asc' } }),
    prisma.appInvite.findMany({ where: { companyId, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'asc' } }),
  ]);
  return {
    users: rows.map(u => ({ id: u.id, name: u.name, email: u.email, role: u.role, active: u.active, two_step: u.twoStepOnAt !== null, last_login_at: u.lastLoginAt, created_at: u.createdAt })),
    invites: invites.map(i => ({ id: i.id, email: i.email, role: i.role, created_by: i.createdBy, expires_at: i.expiresAt })),
  };
}

export async function createUser(input: UserInput) {
  const fields = parseUser({ role: 'sales', ...input }, true);
  if (await prisma.appUser.findUnique({ where: { email: fields.email! } })) throw new ModelPartError(409, 'Someone already has that email address');
  await prisma.appUser.create({ data: { name: fields.name!, email: fields.email!, role: fields.role!, companyId: currentCompanyId(), passwordHash: hashPassword(fields.password!) } });
  forgetUsers();
}

/** Change a user. The last active admin cannot be demoted or switched off, so nobody is locked out. */
export async function updateUser(id: string, input: UserInput) {
  const companyId = currentCompanyId();
  const user = UUID.test(id) ? await prisma.appUser.findFirst({ where: { id, companyId } }) : null;
  if (!user) throw new ModelPartError(404, 'User not found');
  const fields = parseUser(input, false);
  const losesAdmin = user.role === 'admin' && user.active && ((fields.role && fields.role !== 'admin') || fields.active === false);
  if (losesAdmin && (await prisma.appUser.count({ where: { companyId, role: 'admin', active: true, id: { not: id } } })) === 0) {
    throw new ModelPartError(409, 'This is the only active admin. Make someone else an admin first.');
  }
  if (fields.email && fields.email !== user.email && (await prisma.appUser.findUnique({ where: { email: fields.email } }))) {
    throw new ModelPartError(409, 'Someone already has that email address');
  }
  const { password, ...rest } = fields;
  await prisma.appUser.update({ where: { id }, data: { ...rest, ...(password ? { passwordHash: hashPassword(password) } : {}), ...(fields.email && fields.email !== user.email ? { emailVerifiedAt: null } : {}) } });
  // Links sent before the change must not undo it
  if (password || fields.email || fields.active === false) await prisma.appEmailLink.deleteMany({ where: { userId: id } });
  // A new password or a switched-off account signs the person out everywhere
  if (password || fields.active === false) await prisma.appSession.deleteMany({ where: { userId: id } });
}
