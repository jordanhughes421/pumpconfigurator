// Unit tests for the pricing rules (no database needed).
import { describe, expect, it } from 'vitest';
import { buildPrice, longestLeadTime, parsePriceEntries, quoteMargin, sampleFormulas, withoutCost } from './pricing.js';

const ID = '11111111-1111-4111-8111-111111111111';

describe('parsePriceEntries', () => {
  it('accepts prices with optional cost and lead time, rounded to cents', () => {
    expect(parsePriceEntries([{ kind: 'pump_size', ref_id: ID, price: '1234.567', cost: 800, lead_time_weeks: 6 }, { kind: 'seal_type', ref_id: 'packed', price: 0 }]))
      .toEqual({ entries: [
        { kind: 'pump_size', ref_id: ID, price: 1234.57, cost: 800, lead_time_weeks: 6 },
        { kind: 'seal_type', ref_id: 'packed', price: 0, cost: null, lead_time_weeks: null },
      ] });
  });
  it('rejects unknown kinds, missing or negative prices and bad ids', () => {
    expect(parsePriceEntries([{ kind: 'gizmo', ref_id: ID, price: 1 }])).toHaveProperty('error');
    expect(parsePriceEntries([{ kind: 'motor', ref_id: ID, price: -1 }])).toHaveProperty('error');
    expect(parsePriceEntries([{ kind: 'motor', ref_id: ID, price: '' }])).toHaveProperty('error');
    expect(parsePriceEntries([{ kind: 'motor', ref_id: 'not-an-id', price: 1 }])).toHaveProperty('error');
    expect(parsePriceEntries([])).toHaveProperty('error');
  });
  it('rejects the same item twice', () => {
    expect(parsePriceEntries([{ kind: 'motor', ref_id: ID, price: 1 }, { kind: 'motor', ref_id: ID, price: 2 }])).toMatchObject({ error: expect.stringMatching(/twice/) });
  });
});

describe('buildPrice', () => {
  it('adds up priced lines with quantities and reports margin when every line has a cost', () => {
    const r = buildPrice([
      { layer: 'base', description: 'Pump', price: { price: 10000, cost: 6000 } },
      { layer: 'driver', description: 'Motor', price: { price: 2000, cost: 1500 } },
    ]);
    expect(r).toMatchObject({ total: 12000, total_cost: 7500, margin_pct: 37.5, complete: true, unpriced: 0 });
  });
  it('lists a required item with no price and marks the total incomplete', () => {
    const r = buildPrice([
      { layer: 'base', description: 'Pump', price: { price: 10000, cost: null } },
      { layer: 'driver', description: 'Motor', price: null },
    ]);
    expect(r.lines[1]).toMatchObject({ unit_price: null, extended: null, unpriced: true });
    expect(r).toMatchObject({ total: 10000, total_cost: null, margin_pct: null, complete: false, unpriced: 1 });
  });
  it('leaves off optional adders that have no price', () => {
    const r = buildPrice([
      { layer: 'base', description: 'Pump', price: { price: 100, cost: null } },
      { layer: 'construction', description: 'Bronze fitted', price: null, optional_adder: true },
      { layer: 'miscellaneous', description: 'Bolts', quantity: 8, price: { price: 1.25, cost: null } },
    ]);
    expect(r.lines.map(l => l.description)).toEqual(['Pump', 'Bolts']);
    expect(r.total).toBe(110);
    expect(r.complete).toBe(true);
  });
  it('is not complete when there is nothing to price', () => {
    expect(buildPrice([])).toMatchObject({ total: 0, complete: false, lines: [] });
  });
});

describe('sampleFormulas', () => {
  it('prices bigger, multi-stage and between-bearings pumps higher', () => {
    const oh = sampleFormulas.pumpSize({ impellerDiameterMm: 250, ratedPowerKw: 15, numStages: 1, hiTypeCode: 'OH1' });
    expect(oh).toBe(5900);
    expect(sampleFormulas.pumpSize({ impellerDiameterMm: 250, ratedPowerKw: 15, numStages: 1, hiTypeCode: 'BB1' })).toBeGreaterThan(oh);
    expect(sampleFormulas.pumpSize({ impellerDiameterMm: 250, ratedPowerKw: 15, numStages: 4, hiTypeCode: 'OH1' })).toBeGreaterThan(oh);
  });
  it('adds for dearer construction materials only', () => {
    expect(sampleFormulas.construction([1, 1, 1])).toBe(0);
    expect(sampleFormulas.construction([1, 2, 4])).toBe(600);
  });
});

describe('quoteMargin', () => {
  it('takes the discount off the price, not off the cost', () => {
    const m = quoteMargin([{ quantity: 2, unit_price: 1000, unit_cost: 600 }, { quantity: 1, unit_price: 500, unit_cost: 400 }], 10);
    expect(m.net).toBe(2250);
    expect(m.cost).toBe(1600);
    expect(m.margin).toBe(650);
    expect(m.margin_pct).toBe(28.9);
    expect(m.line_margin_pct).toEqual([40, 20]);
    expect(m.complete).toBe(true);
  });

  it('gives no quote margin while one pump has no cost', () => {
    const m = quoteMargin([{ quantity: 1, unit_price: 1000, unit_cost: 600 }, { quantity: 1, unit_price: 500, unit_cost: null }], 0);
    expect(m.cost).toBeNull();
    expect(m.margin).toBeNull();
    expect(m.margin_pct).toBeNull();
    expect(m.line_margin_pct).toEqual([40, null]);
    expect(m.complete).toBe(false);
  });

  it('nets the discount exactly as the quote total does, to the cent', () => {
    // 1.10 less 5 %: the quote total is 1.10 - 0.06 = 1.04; netting 1.10 x 0.95 directly gave 1.05
    expect(quoteMargin([{ quantity: 1, unit_price: 1.1, unit_cost: 0.5 }], 5).net).toBe(1.04);
    expect(quoteMargin([{ quantity: 1, unit_price: 0.44, unit_cost: 0.2 }], 12.5).net).toBe(0.38);
  });

  it('shows a loss as a negative margin', () => {
    const m = quoteMargin([{ quantity: 1, unit_price: 1000, unit_cost: 900 }], 20);
    expect(m.margin).toBe(-100);
    expect(m.margin_pct).toBe(-12.5);
  });

  it('has nothing to say about an empty or unpriced quote', () => {
    expect(quoteMargin([], 0).margin_pct).toBeNull();
    expect(quoteMargin([{ quantity: 1, unit_price: 0, unit_cost: 10 }], 0).margin_pct).toBeNull();
  });
});

describe('withoutCost', () => {
  it('removes every cost and the margin and keeps the prices', () => {
    const price = { total: 100, total_cost: 60, margin_pct: 40, lines: [{ label: 'Pump', unit_price: 100, unit_cost: 60 }] };
    const out = withoutCost(price);
    expect(out).toEqual({ total: 100, total_cost: null, margin_pct: null, lines: [{ label: 'Pump', unit_price: 100, unit_cost: null }] });
    expect(JSON.stringify(out)).not.toContain('60');
    expect(price.total_cost).toBe(60);
  });
});

describe('lead time', () => {
  it('is the lead time of the slowest item, and names it', () => {
    const p = buildPrice([
      { layer: 'base', description: 'Pump', price: { price: 5000, cost: null, lead_time_weeks: 8 } },
      { layer: 'driver', description: 'Motor 15 kW', price: { price: 1800, cost: null, lead_time_weeks: 10 } },
      { layer: 'coupling', description: 'Coupling', price: { price: 350, cost: null } },
    ]);
    expect(p.lead_time_weeks).toBe(10);
    expect(p.lead_time_item).toBe('Motor 15 kW');
    expect(p.lines.map(l => l.lead_time_weeks)).toEqual([8, 10, null]);
  });

  it('is unknown while no item has one, and zero weeks counts as known', () => {
    expect(longestLeadTime([{ description: 'Pump' }, { description: 'Seal', lead_time_weeks: null }])).toEqual({ lead_time_weeks: null, lead_time_item: null });
    expect(longestLeadTime([{ description: 'Stock pump', lead_time_weeks: 0 }])).toEqual({ lead_time_weeks: 0, lead_time_item: 'Stock pump' });
  });

  it('names the first of two equally slow items', () => {
    expect(longestLeadTime([{ description: 'Pump', lead_time_weeks: 10 }, { description: 'Motor', lead_time_weeks: 10 }]).lead_time_item).toBe('Pump');
  });

  it('gives sample lead times that rise with the price', () => {
    expect(sampleFormulas.leadTimeWeeks('pump_size', 5000)).toBe(8);
    expect(sampleFormulas.leadTimeWeeks('pump_size', 20000)).toBe(14);
    expect(sampleFormulas.leadTimeWeeks('construction', 0)).toBeNull();
    expect(sampleFormulas.leadTimeWeeks('part', 100)).toBeNull();
  });
});
