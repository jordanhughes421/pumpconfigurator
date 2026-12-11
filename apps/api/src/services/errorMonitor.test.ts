import { describe, expect, it } from 'vitest';
import {
  knownDatabaseError,
  ALERT_GAP_MS, ReportLimiter, alertPayload, fingerprintOf, isNoise, maskWebhook, normalizeMessage, parseClientReport,
  routePattern, shouldAlert, topFrame, webhookProblem,
} from './errorMonitor.js';

describe('grouping', () => {
  it('takes ids, numbers and quoted values out of a message', () => {
    expect(normalizeMessage('Pump 3f2a1b9c-1111-2222-3333-444455556666 has 12 stages'))
      .toBe('Pump <id> has <n> stages');
    expect(normalizeMessage(`Cannot read properties of undefined (reading 'trim')`))
      .toBe('Cannot read properties of undefined (reading <value>)');
  });

  it('turns a path into its route', () => {
    expect(routePattern('/api/quotes/3f2a1b9c-1111-2222-3333-444455556666/lines/12?x=1')).toBe('/api/quotes/:id/lines/:id');
    expect(routePattern('/catalog')).toBe('/catalog');
    expect(routePattern('')).toBe('/');
  });

  it('reads the first code line of a stack without line numbers or build hashes', () => {
    const stack = 'TypeError: x is undefined\n    at BomPage (https://site/assets/BomPage-Ab3dEf9h.js:12:3456)\n    at div';
    expect(topFrame(stack)).toBe('at BomPage (https://site/assets/BomPage.js)');
    expect(topFrame(null)).toBe('');
  });

  it('groups the same failure and separates different ones', () => {
    const a = fingerprintOf({ source: 'api', message: 'Quote 12 not found', stack: 'Error\n at f (a.js:1:2)', location: 'GET /api/quotes/:id' });
    const b = fingerprintOf({ source: 'api', message: 'Quote 98 not found', stack: 'Error\n at f (a.js:9:9)', location: 'GET /api/quotes/:id' });
    const c = fingerprintOf({ source: 'api', message: 'Quote 98 not found', stack: 'Error\n at f (a.js:9:9)', location: 'GET /api/projects/:id' });
    const d = fingerprintOf({ source: 'web', message: 'Quote 98 not found', stack: 'Error\n at f (a.js:9:9)', location: 'GET /api/quotes/:id' });
    expect(a).toBe(b);
    expect(c).not.toBe(a);
    expect(d).not.toBe(a);
  });
});

describe('reports from the web app', () => {
  it('drops browser noise', () => {
    expect(isNoise('Script error.')).toBe(true);
    expect(isNoise('ResizeObserver loop limit exceeded')).toBe(true);
    expect(isNoise('TypeError: Failed to fetch')).toBe(true);
    expect(isNoise('x is not a function', 'at a (chrome-extension://abc/content.js:1:1)')).toBe(true);
    expect(isNoise('x is not a function', 'at a (https://site/assets/index.js:1:1)')).toBe(false);
  });

  it('keeps a real report, trimmed, with the page as a route', () => {
    const r = parseClientReport(
      { message: ' boom ', stack: 'Error: boom\n at X (app.js:1:1)', url: 'https://site.example/quotes/3f2a1b9c-1111-2222-3333-444455556666?rev=1', release: 'abc1234' },
      'Mozilla/5.0',
    );
    expect(r).toEqual({
      source: 'web', message: 'boom', stack: 'Error: boom\n at X (app.js:1:1)', location: '/quotes/:id', release: 'abc1234', userAgent: 'Mozilla/5.0',
    });
  });

  it('refuses a report without a message, and cuts long ones', () => {
    expect(parseClientReport(null)).toBeNull();
    expect(parseClientReport({ message: '   ' })).toBeNull();
    expect(parseClientReport({ message: 42 })).toBeNull();
    expect(parseClientReport({ message: 'x'.repeat(5000) })?.message).toHaveLength(2000);
  });

  it('limits reports per sender in a window', () => {
    const l = new ReportLimiter(2, 1000);
    expect(l.allow('a', 0)).toBe(true);
    expect(l.allow('a', 10)).toBe(true);
    expect(l.allow('a', 20)).toBe(false);
    expect(l.allow('b', 20)).toBe(true);
    expect(l.allow('a', 1000)).toBe(true);
  });
});

describe('alerts', () => {
  const now = new Date('2026-12-08T12:00:00Z');
  it('alerts for a new problem and one that came back, not for a repeat', () => {
    expect(shouldAlert({ isNew: true, reopened: false, alertedAt: null }, now)).toBe(true);
    expect(shouldAlert({ isNew: false, reopened: true, alertedAt: null }, now)).toBe(true);
    expect(shouldAlert({ isNew: false, reopened: false, alertedAt: null }, now)).toBe(false);
  });

  it('does not alert twice within the hour for the same problem', () => {
    const recent = new Date(now.getTime() - ALERT_GAP_MS + 1000);
    const old = new Date(now.getTime() - ALERT_GAP_MS);
    expect(shouldAlert({ isNew: false, reopened: true, alertedAt: recent }, now)).toBe(false);
    expect(shouldAlert({ isNew: false, reopened: true, alertedAt: old }, now)).toBe(true);
  });

  it('accepts only public https addresses', () => {
    expect(webhookProblem('https://hooks.slack.com/services/T/B/x')).toBeNull();
    expect(webhookProblem('http://hooks.slack.com/x')).toMatch(/https/);
    expect(webhookProblem('not an address')).toMatch(/not a web address/);
    expect(webhookProblem('https://localhost/x')).toMatch(/public/);
    expect(webhookProblem('https://10.0.0.5/x')).toMatch(/public/);
    expect(webhookProblem('https://172.20.1.1/x')).toMatch(/public/);
    expect(webhookProblem('https://192.168.1.1/x')).toMatch(/public/);
    expect(webhookProblem(12)).not.toBeNull();
  });

  it('hides the secret part of a saved address', () => {
    expect(maskWebhook('https://hooks.slack.com/services/T000/B000/secretABCD')).toBe('https://hooks.slack.com/…ABCD');
    expect(maskWebhook(null)).toBeNull();
  });

  it('writes an alert that Slack, Teams and Discord can show', () => {
    const p = alertPayload({ source: 'api', message: 'boom', location: 'GET /api/quotes/:id', count: 3, release: 'abcdef1234567', reopened: true }, 'https://app.example/');
    expect(p.text).toBe('Problem is back on the pump configurator (API)\nboom\nWhere: GET /api/quotes/:id · Seen 3 times · Version abcdef1\nDetails: https://app.example/settings');
    expect(p.content).toBe(p.text);
    const q = alertPayload({ source: 'web', message: 'crash', location: null, count: 1, release: null }, null);
    expect(q.text).toBe('New problem on the pump configurator (Web app)\ncrash');
  });
});

describe('database refusals the client caused', () => {
  const prismaError = (code: string) => Object.assign(new Error('Invalid `prisma.x.update()` invocation'), { name: 'PrismaClientKnownRequestError', code });

  it('answers a missing record with 404, a taken value or a record in use with 409', () => {
    expect(knownDatabaseError(prismaError('P2025'))?.status).toBe(404);
    expect(knownDatabaseError(prismaError('P2002'))?.status).toBe(409);
    expect(knownDatabaseError(prismaError('P2003'))?.status).toBe(409);
  });

  it('leaves every other error to be recorded as a fault', () => {
    expect(knownDatabaseError(prismaError('P1001'))).toBeNull();
    expect(knownDatabaseError(Object.assign(new Error('x'), { code: 'P2025' }))).toBeNull();
    expect(knownDatabaseError(new Error('boom'))).toBeNull();
    expect(knownDatabaseError(null)).toBeNull();
  });
});
