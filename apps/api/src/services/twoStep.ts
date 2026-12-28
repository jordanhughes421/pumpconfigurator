// Two-step sign-in: turning it on and off, backup codes, and a company that requires it.
// Checking the code at sign-in is `secondStepMatches` in services/auth.ts.

import { currentCompanyId, prisma } from '../lib/prisma.js';
import { codeThrottle, hashToken, passwordMatches, secondStepMatches, UUID, type SessionUser } from './auth.js';
import { ModelPartError } from './modelParts.js';
import { cleanCode, matchingStep, newBackupCodes, newSecret, setupAddress } from './totp.js';

const OFF = { twoStepSecret: null, twoStepOnAt: null, twoStepLastUsed: null, twoStepCodes: [] as string[] };
const wrong = () => new ModelPartError(400, 'The password or the code is not right.');

/** The account, after checking the password again: a session left open must not change how people sign in. */
async function withPassword(user: SessionUser, password: unknown) {
  const wait = codeThrottle.blockedFor(user.id);
  if (wait > 0) throw new ModelPartError(429, `Too many attempts. Try again in ${Math.ceil(wait / 60)} minutes.`);
  const row = await prisma.appUser.findUniqueOrThrow({ where: { id: user.id } });
  if (typeof password !== 'string' || !passwordMatches(password, row.passwordHash)) {
    codeThrottle.fail(user.id);
    throw wrong();
  }
  return row;
}

async function withBoth(user: SessionUser, input: { password?: unknown; code?: unknown }) {
  const row = await withPassword(user, input.password);
  if (!row.twoStepOnAt) throw new ModelPartError(409, 'Two-step sign-in is not on.');
  if (!(await secondStepMatches(row, input.code))) throw wrong();
}

export async function twoStepState(user: SessionUser) {
  const row = await prisma.appUser.findUniqueOrThrow({ where: { id: user.id } });
  return { on_since: row.twoStepOnAt, codes_left: row.twoStepOnAt ? row.twoStepCodes.length : 0 };
}

/** First half of turning it on: a secret for the app. It changes nothing until a code from the app is typed. */
export async function startTwoStep(user: SessionUser, input: { password?: unknown }) {
  const row = await withPassword(user, input.password);
  if (row.twoStepOnAt) throw new ModelPartError(409, 'Two-step sign-in is already on.');
  codeThrottle.clear(user.id);
  const secret = newSecret();
  await prisma.appUser.updateMany({ where: { id: user.id, twoStepOnAt: null }, data: { twoStepSecret: secret } });
  return { secret, address: setupAddress(secret, user.email) };
}

/** Second half: the app shows the right code, so turn it on. Answers the backup codes, this once. */
export async function confirmTwoStep(user: SessionUser, input: { code?: unknown }, token: string) {
  const row = await prisma.appUser.findUniqueOrThrow({ where: { id: user.id } });
  if (row.twoStepOnAt) throw new ModelPartError(409, 'Two-step sign-in is already on.');
  const step = row.twoStepSecret ? matchingStep(row.twoStepSecret, cleanCode(input.code), null) : null;
  if (step === null) throw new ModelPartError(400, 'That code is not right. Type the one the app shows now, and check that the time on your phone is set automatically.');
  const codes = newBackupCodes();
  const on = await prisma.appUser.updateMany({
    where: { id: user.id, twoStepOnAt: null, twoStepSecret: row.twoStepSecret },
    data: { twoStepOnAt: new Date(), twoStepLastUsed: step, twoStepCodes: codes.map(c => hashToken(cleanCode(c))) },
  });
  if (on.count === 0) throw new ModelPartError(409, 'Two-step sign-in was changed somewhere else. Reload the page.');
  // Browsers signed in with the password alone sign in again
  await prisma.appSession.deleteMany({ where: { userId: user.id, tokenHash: { not: hashToken(token) } } });
  return { codes };
}

export async function renewBackupCodes(user: SessionUser, input: { password?: unknown; code?: unknown }) {
  await withBoth(user, input);
  const codes = newBackupCodes();
  await prisma.appUser.update({ where: { id: user.id }, data: { twoStepCodes: codes.map(c => hashToken(cleanCode(c))) } });
  return { codes };
}

export async function stopTwoStep(user: SessionUser, input: { password?: unknown; code?: unknown }) {
  if (user.company.two_step_required) throw new ModelPartError(409, 'Your company requires two-step sign-in, so it stays on.');
  await withBoth(user, input);
  await prisma.appUser.update({ where: { id: user.id }, data: OFF });
}

/** An admin lets a colleague who lost their phone and backup codes back in. */
export async function clearTwoStep(id: string, admin: SessionUser) {
  if (id === admin.id) throw new ModelPartError(409, 'Turn off your own two-step sign-in under "Two-step sign-in", with a code.');
  const user = UUID.test(id) ? await prisma.appUser.findFirst({ where: { id, companyId: currentCompanyId() } }) : null;
  if (!user) throw new ModelPartError(404, 'User not found');
  await prisma.appUser.update({ where: { id }, data: OFF });
  await prisma.appSession.deleteMany({ where: { userId: id } });
}

/** Whether everyone in the company must use it. The admin goes first, so they know it works. */
export async function requireTwoStep(admin: SessionUser, required: unknown) {
  if (typeof required !== 'boolean') throw new ModelPartError(400, 'required must be true or false');
  if (required && !admin.two_step) throw new ModelPartError(409, 'Turn on two-step sign-in for yourself first.');
  await prisma.company.update({ where: { id: currentCompanyId() }, data: { twoStepRequired: required } });
}
