import { describe, expect, it } from 'vitest';
import { canDecide, parseDecision, parseRequest, pendingBlock, specialPriceItem, toApi, withLeadTimeAdders } from './specialRequests.js';
import { buildPrice } from './pricing.js';
import { areaOf } from './auth.js';

describe('parseRequest', () => {
  it('needs what is asked for and a known kind', () => {
    expect(parseRequest({ category: 'trim', title: ' 238 mm impeller ' })).toEqual({ category: 'trim', title: '238 mm impeller', details: null });
    expect(() => parseRequest({ title: '' })).toThrow(/required/);
    expect(() => parseRequest({ category: 'magic', title: 'x' })).toThrow(/Kind/);
  });
  it('checks only the fields sent on an edit', () => {
    expect(parseRequest({ details: 'Witnessed' }, true)).toEqual({ details: 'Witnessed' });
  });
});

describe('parseDecision', () => {
  it('approves with a price adder, optional cost and whole weeks', () => {
    expect(parseDecision({ status: 'approved', price_adder: '1250.555', cost_adder: 800, lead_time_adder_weeks: 3 }))
      .toEqual({ status: 'approved', note: null, priceAdder: 1250.56, costAdder: 800, leadTimeAdderWeeks: 3 });
    expect(parseDecision({ status: 'approved', price_adder: 0 })).toMatchObject({ priceAdder: 0, costAdder: undefined });
  });
  it('needs a price adder to approve, and a reason to reject', () => {
    expect(() => parseDecision({ status: 'approved' })).toThrow(/price adder/);
    expect(() => parseDecision({ status: 'rejected' })).toThrow(/why/);
    expect(parseDecision({ status: 'rejected', note: 'Casting not available', price_adder: 5 })).toMatchObject({ status: 'rejected', priceAdder: null });
  });
  it('refuses odd numbers', () => {
    expect(() => parseDecision({ status: 'approved', price_adder: -1 })).toThrow();
    expect(() => parseDecision({ status: 'approved', price_adder: 1, lead_time_adder_weeks: 2.5 })).toThrow(/whole/);
    expect(() => parseDecision({ status: 'approved', price_adder: true })).toThrow();
  });
});

describe('who decides', () => {
  it('is engineering or admin, or anyone while sign-in is off', () => {
    expect(canDecide('engineering')).toBe(true);
    expect(canDecide('admin')).toBe(true);
    expect(canDecide(null)).toBe(true);
    expect(canDecide('sales')).toBe(false);
  });
  it('sales may ask, so the routes are in the projects area', () => {
    expect(areaOf('POST', '/api/special-requests/pump/1')).toBe('projects');
    expect(areaOf('POST', '/api/special-requests/1/decide')).toBe('projects');
  });
});

describe('pendingBlock', () => {
  it('blocks issuing while a request waits and names it', () => {
    expect(pendingBlock([{ status: 'approved', title: 'A', pump: 'P-1' }])).toBeNull();
    expect(pendingBlock([{ status: 'pending', title: 'Duplex shaft', pump: 'P-1' }])).toContain('"Duplex shaft" on P-1');
    expect(pendingBlock([1, 2, 3, 4].map(i => ({ status: 'pending', title: `R${i}`, pump: 'P' })))).toMatch(/^4 special requests.*and more/);
  });
});

describe('price and lead time', () => {
  it('puts an approved special in the build-up with its cost', () => {
    const p = buildPrice([
      { layer: 'base', description: 'Pump', price: { price: 1000, cost: 600, lead_time_weeks: 6 } },
      specialPriceItem({ title: 'Duplex shaft', priceAdder: 400, costAdder: 250 }),
    ]);
    expect(p.total).toBe(1400);
    expect(p.total_cost).toBe(850);
    expect(p.lines[1]).toMatchObject({ layer: 'special', description: 'Special: Duplex shaft', unit_price: 400 });
  });
  it('adds weeks on top of the slowest item, and never invents a lead time', () => {
    expect(withLeadTimeAdders({ lead_time_weeks: 6, lead_time_item: 'Casing' }, [2, null, 1])).toEqual({ lead_time_weeks: 9, lead_time_item: 'Casing plus special requests' });
    expect(withLeadTimeAdders({ lead_time_weeks: 6, lead_time_item: 'Casing' }, [null])).toEqual({ lead_time_weeks: 6, lead_time_item: 'Casing' });
    expect(withLeadTimeAdders({ lead_time_weeks: null, lead_time_item: null }, [4]).lead_time_weeks).toBeNull();
  });
});

describe('toApi', () => {
  const row = {
    id: 'r', configurationId: 'c', category: 'material', title: 'Duplex shaft', details: null, status: 'approved', requestedBy: 'Sam',
    decidedBy: 'Eve', decidedAt: new Date(), decisionNote: null, priceAdder: 400 as never, costAdder: 250 as never, leadTimeAdderWeeks: 2,
    createdAt: new Date(), updatedAt: new Date(),
  };
  it('gives cost only to people who see cost', () => {
    expect(toApi(row, 'sales')).not.toHaveProperty('cost_adder');
    expect(toApi(row, 'engineering')).not.toHaveProperty('cost_adder');
    expect(toApi(row, 'admin').cost_adder).toBe(250);
    expect(toApi(row, 'sales').price_adder).toBe(400);
  });
});
