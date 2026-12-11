import { describe, expect, it } from 'vitest';
import { compareSnapshots, nextQuoteNumber, parseQuoteFields, quoteTotals, type QuoteSnapshot, type SnapshotLine } from './quotes.js';

const line = (over: Partial<SnapshotLine> = {}): SnapshotLine => ({
  configuration_id: 'c1', tag: 'P-101', service: null, model_code: 'OH1-4x3-10', size: '4x3-10', hi_type_code: 'OH1',
  duty_flow_m3h: 85, duty_head_m: 32, impeller_trim_mm: 240, speed_rpm: 1780, motor: 'WEG W22', motor_power_kw: 15,
  construction: null, hydraulic_code: 'A', seal_type: 'single_mechanical', quantity: 1, unit_price: 1000, extended: 1000,
  complete: true, unpriced: 0,
  price_lines: [{ layer: 'base', description: 'Pump', quantity: 1, unit_price: 1000, extended: 1000 }],
  ...over,
});
const snap = (lines: SnapshotLine[], over: Partial<QuoteSnapshot['quote']> = {}, discount = 0): QuoteSnapshot => ({
  quote: { number: 'Q-0001', customer_name: 'Acme', customer_ref: null, validity_days: 30, lead_time: null, notes: null, ...over },
  project: { id: 'p', name: 'Project' },
  price_book: { name: 'Book', currency: 'USD', is_sample: false },
  lines,
  totals: quoteTotals(lines, discount),
});

describe('nextQuoteNumber', () => {
  it('starts at Q-0001 and counts up from the highest', () => {
    expect(nextQuoteNumber([])).toBe('Q-0001');
    expect(nextQuoteNumber(['Q-0001', 'Q-0007', 'other'])).toBe('Q-0008');
  });
});

describe('quoteTotals', () => {
  it('applies the discount to the subtotal', () => {
    expect(quoteTotals([{ extended: 1000, complete: true }, { extended: 500, complete: true }], 10))
      .toEqual({ subtotal: 1500, discount_pct: 10, discount: 150, total: 1350, complete: true });
  });
  it('is incomplete while any pump has an unpriced item, or there are no pumps', () => {
    expect(quoteTotals([{ extended: 1000, complete: false }], 0).complete).toBe(false);
    expect(quoteTotals([], 0).complete).toBe(false);
  });
});

describe('parseQuoteFields', () => {
  it('cleans text and checks numbers', () => {
    expect(parseQuoteFields({ customer_name: ' Acme ', discount_pct: 5, validity_days: 60 }))
      .toEqual({ customerName: 'Acme', discountPct: 5, validityDays: 60 });
    expect(() => parseQuoteFields({ discount_pct: 120 })).toThrow();
    expect(() => parseQuoteFields({ status: 'sent' })).toThrow();
  });
});

describe('compareSnapshots', () => {
  it('sees a renamed tag, so the quote can be issued again', () => {
    expect(compareSnapshots(snap([line()]), snap([line({ tag: 'P-101A' })])))
      .toEqual([{ where: 'P-101A', what: 'Tag', before: 'P-101', after: 'P-101A', quantity: undefined }]);
  });
  it('matches price items of the same name one by one', () => {
    const misc = (a: number, b: number) => line({ price_lines: [
      { layer: 'base', description: 'Pump', quantity: 1, unit_price: 1000, extended: 1000 },
      { layer: 'miscellaneous', description: 'Gasket', quantity: 1, unit_price: a, extended: a },
      { layer: 'miscellaneous', description: 'Gasket', quantity: 1, unit_price: b, extended: b },
    ] });
    // The first gasket went from 10 to 20; keyed by name alone, the second gasket (20) hid the change
    expect(compareSnapshots(snap([misc(10, 20)]), snap([misc(20, 20)])).map(c => c.what)).toEqual(['Price of Gasket']);
    expect(compareSnapshots(snap([misc(10, 20)]), snap([misc(10, 20)]))).toEqual([]);
  });
  it('finds nothing between identical states', () => {
    expect(compareSnapshots(snap([line()]), snap([line()]))).toEqual([]);
  });
  it('names the pump, the field and both values', () => {
    const changes = compareSnapshots(snap([line()]), snap([line({ impeller_trim_mm: 230, quantity: 2, extended: 2000 })]));
    expect(changes).toContainEqual({ where: 'P-101', what: 'Impeller diameter', before: 240, after: 230, quantity: 'length' });
    expect(changes).toContainEqual({ where: 'P-101', what: 'Quantity', before: 1, after: 2, quantity: undefined });
    expect(changes).toContainEqual({ where: 'Quote', what: 'Total', before: 1000, after: 2000, quantity: 'money' });
  });
  it('reports pumps added and removed, price items and terms', () => {
    const before = snap([line()]);
    const after = snap([
      line({ configuration_id: 'c2', tag: 'P-102' }),
    ], { lead_time: '12 weeks' }, 5);
    const whats = compareSnapshots(before, after).map(c => `${c.where}: ${c.what}`);
    expect(whats).toEqual(['Quote: Lead time', 'P-102: Pump added', 'P-101: Pump removed', 'Quote: Discount, %', 'Quote: Total']);
    const priced = compareSnapshots(before, snap([line({ unit_price: 1200, extended: 1200, price_lines: [
      { layer: 'base', description: 'Pump', quantity: 1, unit_price: 1100, extended: 1100 },
      { layer: 'motor', description: 'Motor', quantity: 1, unit_price: 100, extended: 100 },
    ] })])).map(c => c.what);
    expect(priced).toEqual(['Unit price', 'Price of Pump', 'Price item added: Motor', 'Total']);
  });
});

describe('discount limits', () => {
  const limits = { sales: 10, engineering: 20 };
  it('lets a role issue up to its limit', async () => {
    const { discountCheck } = await import('./quotes.js');
    expect(discountCheck(10, 'sales', limits, null)).toMatchObject({ limit: 10, over: false, blocked: false, approvable: false });
    expect(discountCheck(10.5, 'sales', limits, null)).toMatchObject({ over: true, blocked: true, approvable: true });
    expect(discountCheck(15, 'engineering', limits, null)).toMatchObject({ limit: 20, blocked: false, approvable: true });
  });
  it('has no limit for an admin or while sign-in is off', async () => {
    const { discountCheck } = await import('./quotes.js');
    expect(discountCheck(60, 'admin', limits, null)).toMatchObject({ limit: null, blocked: false, approvable: true });
    expect(discountCheck(60, null, limits, null).blocked).toBe(false);
    expect(discountCheck(60, 'sales', { sales: null, engineering: null }, null)).toMatchObject({ blocked: false, approvable: false });
  });
  it('unblocks up to the approved discount and no further', async () => {
    const { discountCheck } = await import('./quotes.js');
    expect(discountCheck(15, 'sales', limits, 15)).toMatchObject({ over: true, approved: true, blocked: false, approvable: false });
    expect(discountCheck(16, 'sales', limits, 15)).toMatchObject({ approved: false, blocked: true });
    expect(discountCheck(12, 'sales', limits, 15).blocked).toBe(false);
  });
  it('checks the limits typed in settings', async () => {
    const { parseDiscountLimits } = await import('./quotes.js');
    expect(parseDiscountLimits({ sales: '12.345', engineering: '' })).toEqual({ sales: 12.35, engineering: null });
    expect(parseDiscountLimits({})).toEqual({});
    expect(() => parseDiscountLimits({ sales: 101 })).toThrow();
    expect(() => parseDiscountLimits({ engineering: 'lots' })).toThrow();
  });
});

describe('lead time in compareSnapshots', () => {
  it('reports a changed lead time of a pump', () => {
    const changes = compareSnapshots(snap([line({ lead_time_weeks: 8 })]), snap([line({ lead_time_weeks: 12 })]));
    expect(changes).toEqual([expect.objectContaining({ what: 'Lead time, weeks', before: 8, after: 12 })]);
  });
  it('says nothing against a revision issued before lead times were recorded', () => {
    expect(compareSnapshots(snap([line()]), snap([line({ lead_time_weeks: 12 })]))).toEqual([]);
  });
  it('reports a lead time that became unknown', () => {
    expect(compareSnapshots(snap([line({ lead_time_weeks: 8 })]), snap([line({ lead_time_weeks: null })]))).toHaveLength(1);
  });
});
