import { describe, expect, it } from 'vitest';
import { copyOrder, copyStatement } from './companies.js';
import { claimCodeMatches, parseCompanyName, areaOf } from './auth.js';
import { currentCompanyId, prisma, runInCompany } from '../lib/prisma.js';

describe('copying the sample catalog', () => {
  it('puts every table after the ones it refers to', () => {
    const order = copyOrder(['size', 'family', 'model'], [{ from: 'model', to: 'family' }, { from: 'size', to: 'model' }, { from: 'model', to: 'model' }]);
    expect(order).toEqual(['family', 'model', 'size']);
  });
  it('says so when tables refer to each other in a circle', () => {
    expect(() => copyOrder(['a', 'b'], [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }])).toThrow('circle');
  });
  it('gives rows new ids and the new company, and keeps the rest', () => {
    const sql = copyStatement('model', ['id', 'company_id', 'family_id', 'code'], new Set(['id', 'family_id']));
    expect(sql).toBe('INSERT INTO "model" ("id", "company_id", "family_id", "code") SELECT md5($2 || "id")::uuid::text, $2, md5($2 || "family_id")::uuid::text, "code" FROM "model" WHERE company_id = $1');
  });
});

describe('the company of a request', () => {
  it('is kept apart between things running at the same time', async () => {
    const seen = await Promise.all(['a', 'b', 'c'].map(id => runInCompany(id, async () => {
      await new Promise(r => setTimeout(r, id === 'a' ? 10 : 1));
      return currentCompanyId();
    })));
    expect(seen).toEqual(['a', 'b', 'c']);
  });
  it('is required: a query outside a company is refused before it reaches the database', async () => {
    await expect(prisma.project.findMany()).rejects.toThrow('needs a company');
    await expect(prisma.$transaction([])).rejects.toThrow('needs a company');
    expect(() => runInCompany('', () => 1)).toThrow();
  });
});

describe('account rules', () => {
  it('matches a claim code only when the server has a real one', () => {
    expect(claimCodeMatches('correct-horse', 'correct-horse')).toBe(true);
    expect(claimCodeMatches('wrong', 'correct-horse')).toBe(false);
    expect(claimCodeMatches('', '')).toBe(false);
    expect(claimCodeMatches(undefined, undefined)).toBe(false);
    expect(claimCodeMatches('short', 'short')).toBe(false);
  });
  it('needs a company name', () => {
    expect(parseCompanyName(' Acme Pumps ')).toBe('Acme Pumps');
    expect(() => parseCompanyName(' ')).toThrow('company name');
  });
  it('leaves invitations to admins', () => {
    expect(areaOf('POST', '/api/auth/invites')).toBe('users');
    expect(areaOf('DELETE', '/API/auth/Invites/1')).toBe('users');
    expect(areaOf('POST', '/api/auth/signup')).toBeNull();
  });
});
