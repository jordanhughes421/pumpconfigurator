// Unit tests for the pricing rules (no database needed).
import { describe, expect, it } from 'vitest';
import { buildPrice, parsePriceEntries, sampleFormulas } from './pricing.js';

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
