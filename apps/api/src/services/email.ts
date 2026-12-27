// Email the app sends: confirm a sign-up, reset a password, confirm an address, invite a
// colleague. It goes out over SMTP, which every mail provider offers, set on the server with
// SMTP_HOST, SMTP_USER and SMTP_PASSWORD (docs/DEPLOYMENT.md). Without them the app works
// as before: sign-up is one step, and an admin hands out invitation links and passwords.
//
// The pure functions at the top are unit tested; the functions below talk to the mail server.

import nodemailer, { type Transporter } from 'nodemailer';
import { recordError } from './errorMonitor.js';
import { ModelPartError } from './modelParts.js';

// --- Pure rules --------------------------------------------------------------

export interface MailSettings { host: string; port: number; user: string; password: string; from: string }

/** The mail settings on the server, or null when email is not set up. */
export function mailSettings(env: Record<string, string | undefined>): MailSettings | null {
  const host = env.SMTP_HOST?.trim();
  const user = env.SMTP_USER?.trim() ?? '';
  const password = env.SMTP_PASSWORD?.trim() ?? '';
  const from = env.EMAIL_FROM?.trim() || user;
  if (!host || !from.includes('@')) return null;
  // A mail server on this machine (tests) takes mail without signing in
  if (!isLocal(host) && (!user || !password)) return null;
  const port = Number(env.SMTP_PORT?.trim() || 587);
  return { host, port: Number.isInteger(port) && port > 0 ? port : 587, user, password, from };
}
const isLocal = (host: string) => host === 'localhost' || host === '127.0.0.1';

/** The web app's address, for links. Never taken from the request, which anyone can forge. */
export function webAddress(webOrigin: string | undefined): string {
  return (webOrigin ?? '').split(',').map(o => o.trim()).filter(Boolean)[0]?.replace(/\/+$/, '') || 'http://localhost:5173';
}

export interface Mail { subject: string; text: string; html: string }
export type MailKind =
  | { kind: 'signup'; link: string }
  | { kind: 'has_account'; signIn: string; reset: string }
  | { kind: 'reset'; link: string }
  | { kind: 'verify'; link: string }
  | { kind: 'invite'; link: string; company: string; invitedBy: string | null; days: number };

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
/** A name somebody typed, on one line. */
const oneLine = (s: string) => s.replace(/[\s\p{Cc}]+/gu, ' ').trim();

function compose(subject: string, before: string[], button: { label: string; link: string }, after: string[]): Mail {
  const p = (s: string) => `<p style="margin:0 0 16px">${escapeHtml(s)}</p>`;
  return {
    subject,
    text: [...before, `${button.label}:\n${button.link}`, ...after, 'Magnum Opus'].join('\n\n'),
    html: `<!DOCTYPE html><html lang="en"><body style="margin:0;padding:24px;background:#f4f4f5;font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#18181b">
<div style="max-width:480px;margin:0 auto;padding:24px;background:#ffffff;border-radius:8px">
<p style="margin:0 0 16px;color:#52525b">Magnum Opus</p>
${before.map(p).join('\n')}
<p style="margin:0 0 16px"><a href="${escapeHtml(button.link)}" style="display:inline-block;padding:10px 16px;background:#2563eb;color:#ffffff;text-decoration:none;border-radius:4px">${escapeHtml(button.label)}</a></p>
<p style="margin:0 0 16px;font-size:13px;color:#52525b">If the button does not work, open this address:<br><a href="${escapeHtml(button.link)}" style="color:#1d4ed8;word-break:break-all">${escapeHtml(button.link)}</a></p>
${after.map(p).join('\n')}
</div></body></html>`,
  };
}

/**
 * The text of each email. The sign-up email goes to an address anyone may have typed, so it
 * repeats nothing they typed; otherwise the app could be used to send strangers messages.
 */
export function composeMail(m: MailKind): Mail {
  switch (m.kind) {
    case 'signup':
      return compose('Confirm your email address', ['Someone, probably you, is creating a company account with this email address.'],
        { label: 'Confirm and choose a password', link: m.link }, ['The link works once, for 24 hours. If this was not you, ignore this email and no account is made.']);
    case 'has_account':
      return compose('You already have an account', ['Someone, probably you, tried to create an account with this email address. It already has one.'],
        { label: 'Sign in', link: m.signIn }, [`Forgot your password? Reset it at ${m.reset}`, 'If this was not you, you can ignore this email.']);
    case 'reset':
      return compose('Reset your password', ['Someone, probably you, asked to reset the password of your account.'],
        { label: 'Choose a new password', link: m.link }, ['The link works once, for one hour. If this was not you, ignore this email and your password stays as it is.']);
    case 'verify':
      return compose('Confirm your email address', ['Confirm that this address is yours, so that you can reset your password with it.'],
        { label: 'Confirm my address', link: m.link }, ['The link works for 24 hours. If you have no account here, ignore this email.']);
    case 'invite': {
      const company = oneLine(m.company);
      return compose(`Invitation to join ${company}`,
        [`${m.invitedBy ? `${oneLine(m.invitedBy)} invites you` : 'You are invited'} to join ${company} on Magnum Opus, for selecting and quoting pumps.`],
        { label: 'Accept the invitation', link: m.link }, [`The link works once, for ${m.days} days. If you did not expect this, ignore this email.`]);
    }
  }
}

// --- Sending -----------------------------------------------------------------

const settings = mailSettings(process.env);
let transport: Transporter | null = null;

/** Whether the server can send email. Decides if a sign-up is confirmed by email. */
export const emailOn = () => settings !== null;

function transporter(s: MailSettings): Transporter {
  transport ??= nodemailer.createTransport({
    host: s.host, port: s.port, secure: s.port === 465,
    // The password never crosses the network unencrypted
    requireTLS: s.port !== 465 && !isLocal(s.host),
    auth: s.user ? { user: s.user, pass: s.password } : undefined,
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
    disableFileAccess: true, disableUrlAccess: true,
  });
  return transport;
}

const problem = (err: unknown) => recordError({
  source: 'api', message: `Email could not be sent: ${err instanceof Error ? err.message : String(err)}`, stack: null, location: 'email',
});

/** Send one email. A failure goes on the problem list and is thrown with a plain message. */
export async function sendMail(to: string, mail: MailKind): Promise<void> {
  if (!settings) throw new ModelPartError(503, 'This server does not send email.');
  try {
    // An address given as an object is taken as it is, never read as a list of people
    await transporter(settings).sendMail({ from: settings.from.includes('<') ? settings.from : { name: 'Magnum Opus', address: settings.from }, to: { name: '', address: to }, ...composeMail(mail) });
  } catch (err) {
    console.error('Email could not be sent:', err instanceof Error ? err.message : err);
    void problem(err);
    throw new ModelPartError(502, 'The email could not be sent. Try again in a few minutes.');
  }
}

/** Say in the log at start-up whether the mail settings work, so a typo shows at once. */
export async function checkMail(): Promise<void> {
  if (!settings) {
    console.log(process.env.SMTP_HOST ? 'Email: off, SMTP_USER or SMTP_PASSWORD is missing' : 'Email: off, SMTP_HOST is not set');
    return;
  }
  try {
    await transporter(settings).verify();
    console.log(`Email: ready, through ${settings.host}`);
  } catch (err) {
    console.error('Email: not working, check the SMTP settings:', err instanceof Error ? err.message : err);
    void problem(err);
  }
}
