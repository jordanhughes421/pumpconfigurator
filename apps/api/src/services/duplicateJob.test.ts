import { describe, expect, it } from 'vitest';
import { copyProjectName, copyTagNumber, draftQuoteFields, nextQuoteNumbers } from './duplicateJob.js';
import { areaOf } from './auth.js';

describe('duplicating a job', () => {
  it('names the copy after the original unless a name is typed', () => {
    expect(copyProjectName('Plant 4 cooling water')).toBe('Copy of Plant 4 cooling water');
    expect(copyProjectName('Plant 4', '  Plant 5 ')).toBe('Plant 5');
    expect(copyProjectName('Plant 4', '   ')).toBe('Copy of Plant 4');
    expect(copyProjectName('x'.repeat(200))).toHaveLength(200);
    expect(() => copyProjectName('Plant 4', 'y'.repeat(201))).toThrow(/at most 200/);
    expect(() => copyProjectName('Plant 4', 12)).toThrow(/text/);
  });

  it('marks a pump copied in its own project and keeps the tag within 50 characters', () => {
    expect(copyTagNumber('P-101A')).toBe('P-101A (copy)');
    expect(copyTagNumber(null)).toBeNull();
    expect(copyTagNumber('T'.repeat(50))!.length).toBe(50);
  });

  it('brings a quote over as a draft with no approval or acceptance', () => {
    const fields = draftQuoteFields({
      customerName: 'Acme Water', customerRef: 'RFQ 12', discountPct: 12, validityDays: 60, leadTime: '10 weeks', notes: 'FOB works',
      // Anything else on the source quote is left behind
      ...({ status: 'won', discountApprovedPct: 15, discountApprovedBy: 'Admin', acceptedAt: new Date(), acceptedPo: 'PO-1' } as object),
    } as Parameters<typeof draftQuoteFields>[0]);
    expect(fields).toEqual({
      customerName: 'Acme Water', customerRef: 'RFQ 12', discountPct: 12, validityDays: 60, leadTime: '10 weeks', notes: 'FOB works', status: 'draft',
    });
  });

  it('numbers copied quotes after the highest in use', () => {
    expect(nextQuoteNumbers(['Q-0007', 'DEMO-0001'], 2)).toEqual(['Q-0008', 'Q-0009']);
    expect(nextQuoteNumbers([], 0)).toEqual([]);
  });

  it('needs the projects role to copy a job or a pump', () => {
    expect(areaOf('POST', '/api/projects/abc/duplicate')).toBe('projects');
    expect(areaOf('POST', '/api/configurations/abc/duplicate')).toBe('projects');
  });
});
