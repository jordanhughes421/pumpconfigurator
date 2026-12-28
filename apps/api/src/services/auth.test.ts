import { describe, expect, it } from 'vitest';
import { LoginThrottle, areaOf, can, seesCost, hashPassword, parseUser, passwordMatches, refusal } from './auth.js';

describe('areaOf', () => {
  it('treats reads and calculations as changing nothing', () => {
    expect(areaOf('GET', '/api/price-books')).toBeNull();
    expect(areaOf('POST', '/api/pumps/search')).toBeNull();
    expect(areaOf('POST', '/api/pumps/compare')).toBeNull();
    expect(areaOf('POST', '/api/numbering/preview')).toBeNull();
    expect(areaOf('POST', '/api/import/materials/preview')).toBeNull();
    expect(areaOf('POST', '/api/import/prices/preview')).toBeNull();
    expect(areaOf('POST', '/api/import/materials/apply')).toBe('catalog');
    expect(areaOf('POST', '/api/import/prices/apply')).toBe('prices');
    expect(areaOf('POST', '/api/geometry/models/abc/scale/preview')).toBeNull();
    expect(areaOf('POST', '/api/geometry/models/abc/scale')).toBe('catalog');
    expect(areaOf('POST', '/api/errors/report')).toBeNull();
    expect(areaOf('PUT', '/api/errors/settings')).toBe('settings');
    expect(areaOf('PUT', '/api/errors/3f2a')).toBe('settings');
    expect(areaOf('POST', '/api/auth/login')).toBeNull();
  });
  it('sorts writes into areas', () => {
    expect(areaOf('POST', '/api/quotes')).toBe('projects');
    expect(areaOf('PUT', '/api/configurations/abc')).toBe('projects');
    expect(areaOf('PUT', '/api/price-books/abc/entries')).toBe('prices');
    expect(areaOf('PUT', '/api/settings/company')).toBe('settings');
    expect(areaOf('POST', '/api/auth/users')).toBe('users');
    expect(areaOf('POST', '/api/pumps/models/abc/revisions')).toBe('catalog');
    expect(areaOf('DELETE', '/api/documents/abc')).toBe('catalog');
  });
  it('reads the path without regard to case, as Express routes it', () => {
    // Express sends /API/Auth/Users to the user routes, so the rule must apply to it too
    expect(areaOf('POST', '/API/Auth/Users')).toBe('users');
    expect(areaOf('PUT', '/api/Auth/users/abc')).toBe('users');
    expect(areaOf('POST', '/api/PRICE-BOOKS/sample')).toBe('prices');
    expect(areaOf('PUT', '/api/Settings/company')).toBe('settings');
    expect(areaOf('POST', '/api/Import/Prices/apply')).toBe('prices');
    expect(areaOf('PUT', '/api/price-books/abc/?x=1')).toBe('prices');
    expect(refusal('engineering', 'POST', '/API/Auth/Users')).toContain('Admin');
    expect(refusal('engineering', 'PUT', '/api/Price-Books/abc')).toContain('Admin');
  });
});

describe('roles', () => {
  it('lets sales quote but not change the catalog or prices', () => {
    expect(refusal('sales', 'POST', '/api/quotes')).toBeNull();
    expect(refusal('sales', 'PUT', '/api/pumps/parts/abc')).toContain('Engineering');
    expect(refusal('sales', 'PUT', '/api/price-books/abc')).toContain('Admin');
  });
  it('lets engineering change the catalog but not prices or users', () => {
    expect(can('engineering', 'catalog')).toBe(true);
    expect(can('engineering', 'prices')).toBe(false);
    expect(can('engineering', 'users')).toBe(false);
  });
  it('lets an admin change everything', () => {
    for (const path of ['/api/quotes', '/api/pumps/models', '/api/price-books', '/api/settings/company', '/api/auth/users']) {
      expect(refusal('admin', 'POST', path)).toBeNull();
    }
  });
});

describe('passwords', () => {
  it('match only the right password, and are salted', () => {
    const stored = hashPassword('correct horse battery');
    expect(passwordMatches('correct horse battery', stored)).toBe(true);
    expect(passwordMatches('wrong horse battery', stored)).toBe(false);
    expect(hashPassword('correct horse battery')).not.toBe(stored);
    expect(passwordMatches('x', 'garbage')).toBe(false);
  });
});

describe('parseUser', () => {
  it('cleans a new user and needs a long password', () => {
    expect(parseUser({ name: ' Jo ', email: ' Jo@Example.com ', password: '0123456789', role: 'sales' }, true))
      .toEqual({ name: 'Jo', email: 'jo@example.com', password: '0123456789', role: 'sales' });
    expect(() => parseUser({ name: 'Jo', email: 'jo@example.com', password: 'short' }, true)).toThrow();
    expect(() => parseUser({ role: 'owner' }, false)).toThrow();
  });
});

describe('LoginThrottle', () => {
  it('blocks after repeated failures and recovers after the wait', () => {
    const t = new LoginThrottle(3, 1000);
    t.fail('a', 0); t.fail('a', 10);
    expect(t.blockedFor('a', 20)).toBe(0);
    t.fail('a', 20);
    expect(t.blockedFor('a', 30)).toBe(1);
    expect(t.blockedFor('a', 2000)).toBe(0);
  });
});

describe('seesCost', () => {
  it('shows cost to admins and while sign-in is off, to nobody else', () => {
    expect(seesCost('admin')).toBe(true);
    expect(seesCost(null)).toBe(true);
    expect(seesCost(undefined)).toBe(true);
    expect(seesCost('sales')).toBe(false);
    expect(seesCost('engineering')).toBe(false);
  });
});
