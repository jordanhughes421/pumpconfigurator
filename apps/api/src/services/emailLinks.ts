// Links sent by email. A link carries a random token and the database keeps only its hash.
// Each address has at most one open link per purpose: asking again replaces the last one.
//
//   signup  a new company; nothing is made until the link is opened and a password chosen
//   reset   a new password for someone who forgot theirs
//   verify  confirms the address of an account made without email

import { randomBytes } from 'node:crypto';
import { currentCompanyId, prisma, systemPrisma } from '../lib/prisma.js';
import {
  INVITE_DAYS, clearThrottle, createCompany, createInvite, hashPassword, hashToken, parseCompanyName, parseUser, signUpOpen, startSession, publicUser,
  type SessionUser, type UserInput,
} from './auth.js';
import { emailOn, sendMail, webAddress } from './email.js';
import { ReportLimiter } from './errorMonitor.js';
import { ModelPartError } from './modelParts.js';

type Purpose = 'signup' | 'reset' | 'verify';
const HOURS: Record<Purpose, number> = { signup: 24, reset: 1, verify: 24 };
const PAGES: Record<Purpose, string> = { signup: 'confirm-signup', reset: 'reset-password', verify: 'verify-email' };

/** Nobody's mailbox can be flooded through the app, whoever asks. */
const perAddress = new ReportLimiter(3, 60 * 60_000);
/** Nor can a company mail strangers in bulk with invitations. */
const perCompany = new ReportLimiter(30, 24 * 60 * 60_000);
const tooMany = () => new ModelPartError(429, 'Several emails went to this address already. Look in the spam folder, or try again in an hour.');

const site = () => webAddress(process.env.WEB_ORIGIN);

/** The token follows a #, so browsers keep it out of server logs and of links to other sites. */
async function makeLink(purpose: Purpose, email: string, data: { userId?: string; company?: string; name?: string } = {}): Promise<string> {
  const token = randomBytes(32).toString('hex');
  const row = {
    tokenHash: hashToken(token), userId: data.userId ?? null, company: data.company ?? null, name: data.name ?? null,
    expiresAt: new Date(Date.now() + HOURS[purpose] * 3_600_000),
  };
  await prisma.appEmailLink.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await prisma.appEmailLink.upsert({ where: { purpose_email: { purpose, email } }, create: { purpose, email, ...row }, update: row });
  return `${site()}/${PAGES[purpose]}#${token}`;
}

const spent = () => new ModelPartError(404, 'This link has been used or has expired. Ask for a new one.');

async function openLink(purpose: Purpose, token: unknown) {
  const link = typeof token === 'string' && /^[0-9a-f]{64}$/.test(token)
    ? await prisma.appEmailLink.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } }) : null;
  if (!link || link.purpose !== purpose || link.expiresAt < new Date()) throw spent();
  return link;
}

/** The same, for a link to an account: it must still be in use and still have that address. */
async function openUserLink(purpose: 'reset' | 'verify', token: unknown) {
  const { user, ...link } = await openLink(purpose, token);
  if (!user || !user.active || user.email !== link.email) throw spent();
  return { link, user };
}

// --- Sign-up -----------------------------------------------------------------

/** First step: send the link. The answer is the same whether or not the address has an account. */
export async function requestSignUp(input: UserInput & { company?: unknown }): Promise<void> {
  if (!signUpOpen()) throw new ModelPartError(403, 'New accounts are not open. Ask your company admin for an invitation.');
  const company = parseCompanyName(input.company);
  const { name, email } = parseUser({ name: input.name ?? '', email: input.email ?? '' }, false);
  if (!perAddress.allow(`signup ${email}`)) throw tooMany();
  if (await prisma.appUser.findUnique({ where: { email: email! } })) {
    await sendMail(email!, { kind: 'has_account', signIn: site(), reset: `${site()}/forgot-password` });
    return;
  }
  await sendMail(email!, { kind: 'signup', link: await makeLink('signup', email!, { company, name }) });
}

export async function getSignUp(token: unknown) {
  const link = await openLink('signup', token);
  return { email: link.email, company: link.company, name: link.name };
}

/**
 * Second step: the owner of the address checks the names and chooses the password, so
 * whoever asked for the link never knows the password of an account on someone else's address.
 */
export async function confirmSignUp(input: UserInput & { token?: unknown; company?: unknown }) {
  if (!signUpOpen()) throw new ModelPartError(403, 'New accounts are not open. Ask your company admin for an invitation.');
  const link = await openLink('signup', input.token);
  const company = parseCompanyName(input.company);
  const fields = parseUser({ name: input.name, password: input.password, email: link.email }, true);
  return createCompany(company, fields, async tx => {
    // Used up first, so that the same link cannot make two companies
    if ((await tx.appEmailLink.deleteMany({ where: { id: link.id, tokenHash: link.tokenHash } })).count === 0) throw spent();
  });
}

// --- Forgotten password ------------------------------------------------------

/**
 * Send a reset link when the address has an account. The caller answers the same either way
 * and does not wait for this, so neither the answer nor its timing tells who has an account.
 */
export async function requestReset(emailIn: unknown): Promise<void> {
  const email = typeof emailIn === 'string' ? emailIn.trim().toLowerCase() : '';
  const user = email ? await prisma.appUser.findUnique({ where: { email } }) : null;
  if (!user || !user.active || !perAddress.allow(`reset ${email}`)) return;
  await sendMail(email, { kind: 'reset', link: await makeLink('reset', email, { userId: user.id }) });
}

/** Set the new password and sign the person out everywhere else and in here; with two-step sign-in on they still need their code. */
export async function resetPassword(input: { token?: unknown; password?: unknown }) {
  const { link, user } = await openUserLink('reset', input.token);
  const { password } = parseUser({ password: input.password ?? '' }, false);
  const saved = await systemPrisma.$transaction(async tx => {
    if ((await tx.appEmailLink.deleteMany({ where: { id: link.id, tokenHash: link.tokenHash } })).count === 0) throw spent();
    await tx.appSession.deleteMany({ where: { userId: user.id } });
    // Opening the link also shows that the address is theirs
    return tx.appUser.update({
      where: { id: user.id }, include: { company: true },
      data: { passwordHash: hashPassword(password!), emailVerifiedAt: user.emailVerifiedAt ?? new Date(), lastLoginAt: new Date() },
    });
  });
  clearThrottle(user.email);
  if (user.twoStepOnAt) return { two_step: true as const };
  return { token: await startSession(user.id), user: publicUser(saved) };
}

// --- Confirming an address ---------------------------------------------------

export async function requestVerify(user: SessionUser): Promise<void> {
  if (user.email_verified) return;
  if (!perAddress.allow(`verify ${user.email}`)) throw tooMany();
  await sendMail(user.email, { kind: 'verify', link: await makeLink('verify', user.email, { userId: user.id }) });
}

export async function verifyEmail(token: unknown): Promise<void> {
  const { link, user } = await openUserLink('verify', token);
  await prisma.appUser.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
  await prisma.appEmailLink.deleteMany({ where: { id: link.id } });
}

// --- Invitations -------------------------------------------------------------

/**
 * Invite someone to the current company, by email where the server can send it. `token` is
 * for a link the admin passes on: when they ask for one, or when the email did not go out.
 */
export async function invite(input: UserInput & { send_email?: unknown }, invitedBy: string | null) {
  if (!emailOn() || input.send_email === false) return { emailed: false, token: (await createInvite(input, invitedBy, false)).token };
  const { email } = parseUser({ email: input.email ?? '' }, false);
  if (!perAddress.allow(`invite ${email}`) || !perCompany.allow(currentCompanyId())) {
    throw new ModelPartError(429, 'Too many invitations by email for now. Make a link and send it yourself, or try again later.');
  }
  const { token, company } = await createInvite(input, invitedBy, true);
  try {
    await sendMail(email!, { kind: 'invite', link: `${site()}/join/${token}`, company, invitedBy, days: INVITE_DAYS });
    return { emailed: true, token: null };
  } catch {
    // Shown to the admin instead, so opening it no longer proves whose address it is
    await prisma.appInvite.updateMany({ where: { tokenHash: hashToken(token) }, data: { emailed: false } });
    return { emailed: false, token };
  }
}
