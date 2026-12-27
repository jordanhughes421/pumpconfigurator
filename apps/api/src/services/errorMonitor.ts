// Error monitoring — record what breaks on the live site and tell someone.
//
// Problems from the API (unhandled errors) and from the web app (uncaught errors,
// crashed screens) are grouped: the same message in the same place is one group with
// a count, so a burst of one failure reads as one line. A new group, or one that
// comes back after being marked resolved, sends an alert to the configured webhook.
// Everything is stored in this app's own database; no outside service is needed.
//
// Pure rules are at the top (unit tested); data access is below. Recording must never
// throw: a failure to record an error is logged and swallowed.

import { createHash } from 'node:crypto';
import { MAIN_COMPANY, currentCompanyId, prisma } from '../lib/prisma.js';
import { ModelPartError } from './modelParts.js';


// --- Pure rules --------------------------------------------------------------

export type ErrorSource = 'api' | 'web';

export interface ErrorReport {
  source: ErrorSource;
  message: string;
  stack?: string | null;
  location?: string | null;
  release?: string | null;
  userAgent?: string | null;
  userName?: string | null;
}

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Replace the parts of a message that differ between occurrences (ids, numbers, quoted values). */
export function normalizeMessage(message: string): string {
  return message
    .replace(UUID_RE, '<id>')
    .replace(/(["'`])(?:(?!\1).){1,200}\1/g, '<value>')
    .replace(/\b\d+(\.\d+)?\b/g, '<n>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

/** "/api/quotes/3f2a.../lines/12?x=1" becomes "/api/quotes/:id/lines/:id". */
export function routePattern(path: string): string {
  return path.split('?')[0].split('#')[0]
    .split('/')
    .map(seg => (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(seg) || /^\d+$/.test(seg) ? ':id' : seg))
    .join('/')
    .slice(0, 300) || '/';
}

/** The first stack line that names a place in code, without line and column numbers. */
export function topFrame(stack: string | null | undefined): string {
  if (!stack) return '';
  const line = stack.split('\n').map(l => l.trim()).find(l => /^at\s|@/.test(l)) ?? '';
  return line
    .replace(/\?[^):\s]*/g, '')
    // Built file names carry a content hash that changes with every deploy
    .replace(/-[A-Za-z0-9_-]{8}\.js/g, '.js')
    .replace(/:\d+:\d+/g, '')
    .slice(0, 200);
}

/** Two reports with the same fingerprint are the same problem. */
export function fingerprintOf(r: Pick<ErrorReport, 'source' | 'message' | 'stack' | 'location'>): string {
  const parts = [r.source, normalizeMessage(r.message), r.location ?? '', topFrame(r.stack)];
  return createHash('sha256').update(parts.join('\n')).digest('hex');
}

/** Browser noise that is not a fault in this app. */
const IGNORED = [
  /^Script error\.?$/i,
  /ResizeObserver loop/i,
  /^(TypeError: )?(Failed to fetch|NetworkError when attempting to fetch|Load failed)/i,
  /The (user aborted a request|operation was aborted)/i,
  /(chrome|moz|safari(-web)?)-extension:\/\//i,
];
export function isNoise(message: string, stack?: string | null): boolean {
  return IGNORED.some(re => re.test(message) || (stack ? re.test(stack.split('\n').slice(0, 3).join('\n')) : false));
}

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
};

/** Check and trim a report sent by the web app. Returns null when there is nothing worth keeping. */
export function parseClientReport(body: unknown, userAgent?: string | null): ErrorReport | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  const message = text(b.message, 2000);
  if (!message) return null;
  const stack = text(b.stack, 8000);
  if (isNoise(message, stack)) return null;
  const page = text(b.url, 500);
  return {
    source: 'web',
    message,
    stack,
    location: page ? routePattern(page.replace(/^https?:\/\/[^/]+/i, '')) : null,
    release: text(b.release, 40),
    userAgent: text(userAgent, 300),
  };
}

/**
 * A database refusal the client caused, as the status and plain message to answer
 * with: a record that is not there (P2025), a value that must be unique and is taken
 * (P2002), or a record still used elsewhere or pointing at one that is gone (P2003).
 * Anything else is a fault and gives null.
 */
export function knownDatabaseError(err: unknown): { status: number; message: string } | null {
  if (!err || typeof err !== 'object') return null;
  const { code, name } = err as { code?: unknown; name?: unknown };
  if (name !== 'PrismaClientKnownRequestError' || typeof code !== 'string') return null;
  switch (code) {
    case 'P2025': return { status: 404, message: 'That record was not found. It may have been deleted.' };
    case 'P2002': return { status: 409, message: 'Something with the same name or number already exists.' };
    case 'P2003': return { status: 409, message: 'This is still used elsewhere, or refers to something that no longer exists.' };
    default: return null;
  }
}

/** A fixed-window limit per key, so one broken browser cannot flood the table. */
export class ReportLimiter {
  private hits = new Map<string, { windowStart: number; count: number }>();
  constructor(private readonly max = 30, private readonly windowMs = 60_000) {}
  allow(key: string, now = Date.now()): boolean {
    const h = this.hits.get(key);
    if (!h || now - h.windowStart >= this.windowMs) {
      if (this.hits.size > 5000) this.hits.clear();
      this.hits.set(key, { windowStart: now, count: 1 });
      return true;
    }
    h.count++;
    return h.count <= this.max;
  }
}

/** Minimum gap between two alerts for the same problem. */
export const ALERT_GAP_MS = 60 * 60 * 1000;

/**
 * Whether an occurrence should send an alert: the first time a problem is seen, and
 * when it comes back after being marked resolved, but never more than once an hour
 * for the same problem.
 */
export function shouldAlert(g: { isNew: boolean; reopened: boolean; alertedAt: Date | null }, now = new Date()): boolean {
  if (!g.isNew && !g.reopened) return false;
  return !g.alertedAt || now.getTime() - g.alertedAt.getTime() >= ALERT_GAP_MS;
}

/** Check a webhook address: https only, and not this machine or a private network. */
export function webhookProblem(url: unknown): string | null {
  if (typeof url !== 'string' || url.length > 500) return 'Enter a web address of at most 500 characters.';
  let u: URL;
  try { u = new URL(url); } catch { return 'That is not a web address. It should start with https://'; }
  if (u.protocol !== 'https:') return 'The address must start with https://';
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || host === '::1'
    || /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || /^f[cd][0-9a-f]{2}:/.test(host)) {
    return 'The address must be on the public internet.';
  }
  return null;
}

/** Show enough of a saved webhook to recognise it without giving the secret part away. */
export function maskWebhook(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.hostname}/…${url.slice(-4)}`;
  } catch { return '…'; }
}

export interface AlertGroup {
  source: string; message: string; location: string | null; count: number; release: string | null; reopened?: boolean;
}

/** The alert body. `text` is read by Slack and Teams, `content` by Discord. */
export function alertPayload(g: AlertGroup, appUrl: string | null): { text: string; content: string } {
  const where = g.source === 'api' ? 'API' : 'Web app';
  const lines = [
    `${g.reopened ? 'Problem is back' : 'New problem'} on the pump configurator (${where})`,
    g.message.replace(/\s*\n\s*/g, ' ').trim().slice(0, 500),
    [g.location ? `Where: ${g.location}` : null, g.count > 1 ? `Seen ${g.count} times` : null, g.release ? `Version ${g.release.slice(0, 7)}` : null].filter(Boolean).join(' · '),
    appUrl ? `Details: ${appUrl.replace(/\/+$/, '')}/settings` : null,
  ].filter(Boolean);
  const body = lines.join('\n');
  return { text: body, content: body.slice(0, 1900) };
}

// --- Data access -------------------------------------------------------------

const SETTINGS_ID = 'monitoring';
const RELEASE = process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT || null;

async function webhookUrl(): Promise<string | null> {
  const row = await prisma.monitoringSettings.findUnique({ where: { id: SETTINGS_ID } });
  return row?.webhookUrl || process.env.ALERT_WEBHOOK_URL || null;
}

function appUrl(): string | null {
  return (process.env.WEB_ORIGIN || '').split(',')[0].trim() || null;
}

async function postAlert(url: string, payload: unknown): Promise<{ ok: boolean; detail: string }> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
      redirect: 'error',
    });
    return { ok: res.ok, detail: res.ok ? 'Sent' : `The address answered ${res.status}` };
  } catch (e) {
    return { ok: false, detail: `Could not reach the address: ${(e as Error).message}` };
  }
}

/** Tell the alert webhook about something that is not a problem, e.g. an accepted quote. Never throws. */
export async function sendNotice(text: string, path = ''): Promise<void> {
  try {
    // The webhook belongs to the company that runs the site; another company's news must not go there
    if (currentCompanyId() !== MAIN_COMPANY) return;
    const url = await webhookUrl();
    if (!url) return;
    const base = appUrl();
    const body = base ? `${text}\n${base.replace(/\/+$/, '')}${path}` : text;
    const r = await postAlert(url, { text: body, content: body.slice(0, 1900) });
    if (!r.ok) console.error('Notice was not delivered:', r.detail);
  } catch (e) {
    console.error('Could not send a notice:', (e as Error).message);
  }
}

/**
 * Record one occurrence. Never throws. Returns the group id, or null when the report
 * could not be stored.
 */
export async function recordError(report: ErrorReport): Promise<string | null> {
  try {
    const fingerprint = fingerprintOf(report);
    const now = new Date();
    const before = await prisma.errorGroup.findUnique({ where: { fingerprint } });
    const shared = {
      lastSeenAt: now,
      release: report.release ?? (report.source === 'api' ? RELEASE : null) ?? before?.release ?? null,
      userAgent: report.userAgent ?? before?.userAgent ?? null,
      userName: report.userName ?? before?.userName ?? null,
    };
    const group = await prisma.errorGroup.upsert({
      where: { fingerprint },
      create: {
        fingerprint, source: report.source, message: report.message.slice(0, 2000), stack: report.stack?.slice(0, 8000) ?? null,
        location: report.location?.slice(0, 300) ?? null, ...shared,
      },
      update: { count: { increment: 1 }, resolvedAt: null, stack: report.stack?.slice(0, 8000) ?? before?.stack ?? null, message: report.message.slice(0, 2000), ...shared },
    });

    const state = { isNew: !before, reopened: !!before?.resolvedAt, alertedAt: before?.alertedAt ?? null };
    if (shouldAlert(state, now)) {
      const url = await webhookUrl();
      if (url) {
        // Mark first, so a burst of the same new problem sends one alert
        await prisma.errorGroup.update({ where: { id: group.id }, data: { alertedAt: now } });
        void postAlert(url, alertPayload({ ...group, reopened: state.reopened }, appUrl())).then(r => {
          if (!r.ok) console.error('Error alert was not delivered:', r.detail);
        });
      }
    }
    return group.id;
  } catch (e) {
    console.error('Could not record an error:', (e as Error).message);
    return null;
  }
}

function describe(g: {
  id: string; source: string; message: string; stack: string | null; location: string | null; release: string | null;
  userAgent: string | null; userName: string | null; count: number; firstSeenAt: Date; lastSeenAt: Date; resolvedAt: Date | null;
}) {
  return {
    id: g.id, source: g.source, message: g.message, stack: g.stack, location: g.location, release: g.release,
    user_agent: g.userAgent, user_name: g.userName, count: g.count,
    first_seen_at: g.firstSeenAt.toISOString(), last_seen_at: g.lastSeenAt.toISOString(),
    resolved_at: g.resolvedAt ? g.resolvedAt.toISOString() : null,
  };
}

export async function listErrors(status: unknown) {
  const resolved = status === 'resolved';
  const [groups, open, resolvedCount] = await Promise.all([
    prisma.errorGroup.findMany({ where: { resolvedAt: resolved ? { not: null } : null }, orderBy: { lastSeenAt: 'desc' }, take: 200 }),
    prisma.errorGroup.count({ where: { resolvedAt: null } }),
    prisma.errorGroup.count({ where: { resolvedAt: { not: null } } }),
  ]);
  return { open, resolved: resolvedCount, errors: groups.map(describe) };
}

export async function errorSummary() {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [open, recent] = await Promise.all([
    prisma.errorGroup.count({ where: { resolvedAt: null } }),
    prisma.errorGroup.count({ where: { resolvedAt: null, lastSeenAt: { gte: since } } }),
  ]);
  return { open, open_last_24h: recent };
}

export async function setResolved(id: string, resolved: unknown) {
  if (typeof resolved !== 'boolean') throw new ModelPartError(400, 'resolved must be true or false');
  const group = await prisma.errorGroup.findUnique({ where: { id } }).catch(() => null);
  if (!group) throw new ModelPartError(404, 'That problem is no longer in the list.');
  return describe(await prisma.errorGroup.update({ where: { id }, data: { resolvedAt: resolved ? new Date() : null } }));
}

/** Mark every open problem resolved, for clearing the list after a fix is deployed. */
export async function resolveAll() {
  const r = await prisma.errorGroup.updateMany({ where: { resolvedAt: null }, data: { resolvedAt: new Date() } });
  return { resolved: r.count };
}

export async function getMonitoringSettings() {
  const row = await prisma.monitoringSettings.findUnique({ where: { id: SETTINGS_ID } });
  const fromEnv = !row?.webhookUrl && !!process.env.ALERT_WEBHOOK_URL;
  return { webhook: maskWebhook(row?.webhookUrl || process.env.ALERT_WEBHOOK_URL), webhook_set: !!(row?.webhookUrl || fromEnv), webhook_from_environment: fromEnv };
}

export async function setWebhook(url: unknown) {
  let value: string | null = null;
  if (url !== null && url !== '') {
    const problem = webhookProblem(url);
    if (problem) throw new ModelPartError(400, problem);
    value = (url as string).trim();
  }
  await prisma.monitoringSettings.upsert({ where: { id: SETTINGS_ID }, create: { id: SETTINGS_ID, webhookUrl: value }, update: { webhookUrl: value } });
  return getMonitoringSettings();
}

export async function sendTestAlert() {
  const url = await webhookUrl();
  if (!url) throw new ModelPartError(400, 'Save an alert address first.');
  const body = 'Test alert from the pump configurator. Alerts for new problems will arrive here.';
  const r = await postAlert(url, { text: body, content: body });
  if (!r.ok) throw new ModelPartError(502, `The test alert was not delivered. ${r.detail}.`);
  return { sent: true };
}
