// Sign-in and roles. People sign in with an email and a password and get a session
// token the browser sends with every request. A role decides what a person may change:
//
//   sales        projects, pumps and quotes
//   engineering  the above, plus the catalog and model engineering data
//   admin        everything, including prices, company settings and users
//
// Everyone who is signed in can read everything. Until the first user exists the app is
// open, so an installation is never locked before an admin account is created.
//
// The pure functions at the top hold the rules; the functions below load and save.

import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { ModelPartError } from './modelParts.js';

const prisma = new PrismaClient();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
const READ_ONLY_POSTS = ['/api/pumps/search', '/api/numbering/preview', '/api/materials/validate', '/api/curves/operating-point'];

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
  if (p.startsWith('/api/auth/users')) return 'users';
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

export interface SessionUser { id: string; name: string; email: string; role: Role }
const publicUser = (u: { id: string; name: string; email: string; role: string }): SessionUser => ({ id: u.id, name: u.name, email: u.email, role: u.role as Role });

// Whether any user exists is asked on every request, so remember it briefly
let known: { any: boolean; at: number } | null = null;
export async function anyUsers(): Promise<boolean> {
  if (known && Date.now() - known.at < 5000) return known.any;
  known = { any: (await prisma.appUser.count()) > 0, at: Date.now() };
  return known.any;
}
/** Forget the remembered answer; used when users are created or removed. */
export function forgetUsers() { known = null; }

async function startSession(userId: string): Promise<string> {
  const token = randomBytes(32).toString('hex');
  await prisma.appSession.create({
    data: { userId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + SESSION_DAYS * 86400000) },
  });
  return token;
}

/** The user a token belongs to, or null when it is unknown, expired or the user is switched off. */
export async function userForToken(token: string | null | undefined): Promise<SessionUser | null> {
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  const session = await prisma.appSession.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
  if (!session || session.expiresAt < new Date() || !session.user.active) return null;
  return publicUser(session.user);
}

/** Create the first account, an admin. Only possible while no user exists. */
export async function setupFirstAdmin(input: UserInput) {
  const fields = parseUser(input, true);
  forgetUsers();
  if (await anyUsers()) throw new ModelPartError(409, 'Sign-in is already set up. Ask an admin for an account.');
  const user = await prisma.appUser.create({
    data: { name: fields.name!, email: fields.email!, role: 'admin', passwordHash: hashPassword(fields.password!), lastLoginAt: new Date() },
  });
  forgetUsers();
  return { token: await startSession(user.id), user: publicUser(user) };
}

export async function login(emailIn: unknown, password: unknown) {
  const email = typeof emailIn === 'string' ? emailIn.trim().toLowerCase() : '';
  const wait = throttle.blockedFor(email);
  if (wait > 0) throw new ModelPartError(429, `Too many attempts. Try again in ${wait} seconds.`);
  const user = email ? await prisma.appUser.findUnique({ where: { email } }) : null;
  // Check a password even when there is no such account, so the answer takes as long
  // either way and the timing does not tell which email addresses have an account
  const matches = typeof password === 'string' && passwordMatches(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !user.active || !matches) {
    throttle.fail(email);
    throw new ModelPartError(401, 'The email or password is not right');
  }
  throttle.clear(email);
  await prisma.appUser.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await prisma.appSession.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  return { token: await startSession(user.id), user: publicUser(user) };
}

export async function logout(token: string | null | undefined) {
  if (token) await prisma.appSession.deleteMany({ where: { tokenHash: hashToken(token) } });
}

export async function listUsers() {
  const rows = await prisma.appUser.findMany({ orderBy: { name: 'asc' } });
  return { users: rows.map(u => ({ ...publicUser(u), active: u.active, last_login_at: u.lastLoginAt, created_at: u.createdAt })) };
}

export async function createUser(input: UserInput) {
  const fields = parseUser({ role: 'sales', ...input }, true);
  if (await prisma.appUser.findUnique({ where: { email: fields.email! } })) throw new ModelPartError(409, 'Someone already has that email address');
  await prisma.appUser.create({ data: { name: fields.name!, email: fields.email!, role: fields.role!, passwordHash: hashPassword(fields.password!) } });
  forgetUsers();
}

/** Change a user. The last active admin cannot be demoted or switched off, so nobody is locked out. */
export async function updateUser(id: string, input: UserInput) {
  const user = UUID.test(id) ? await prisma.appUser.findUnique({ where: { id } }) : null;
  if (!user) throw new ModelPartError(404, 'User not found');
  const fields = parseUser(input, false);
  const losesAdmin = user.role === 'admin' && user.active && ((fields.role && fields.role !== 'admin') || fields.active === false);
  if (losesAdmin && (await prisma.appUser.count({ where: { role: 'admin', active: true, id: { not: id } } })) === 0) {
    throw new ModelPartError(409, 'This is the only active admin. Make someone else an admin first.');
  }
  if (fields.email && fields.email !== user.email && (await prisma.appUser.findUnique({ where: { email: fields.email } }))) {
    throw new ModelPartError(409, 'Someone already has that email address');
  }
  const { password, ...rest } = fields;
  await prisma.appUser.update({ where: { id }, data: { ...rest, ...(password ? { passwordHash: hashPassword(password) } : {}) } });
  // A new password or a switched-off account signs the person out everywhere
  if (password || fields.active === false) await prisma.appSession.deleteMany({ where: { userId: id } });
}
