// What the side-by-side comparison shows: the best of each row, and plain words where a value is missing.
import { describe, expect, it } from 'vitest';
import type { CandidateComparison, PumpCandidate, PumpComparison } from '@magnum-opus/shared';
import { compareRows, NO_NPSHA, NO_PRICE } from './comparePumps';
import { unitFormat } from './units';

const si = unitFormat('metric');

type AtDuty = NonNullable<PumpCandidate['at_duty']>;
const pump = (id: string, duty: Partial<AtDuty> | null = {}, over: Partial<PumpCandidate> = {}): PumpCandidate => ({
  pump_size_id: id, model_code: id, hi_type_code: 'OH1', flow_regime: 'radial', size_designation: '4x3-10', rated_flow_m3h: 100, rated_head_m: 40,
  rated_efficiency_pct: 78, rated_power_kw: 14, npshr_at_bep_m: 3, specific_speed_us: 1200, impeller_diameter_mm: 250, min_impeller_mm: 200, max_impeller_mm: 260,
  speed_rpm: 1780, score: 150, pct_of_bep: 100, operating_region: 'POR',
  at_duty: duty && { trim_mm: 240, head_m: 41, efficiency_pct: 80, power_kw: 15, npshr_m: 4, npsh_margin_m: 4, pct_of_bep: 95, bep_flow_m3h: 105, operating_region: 'POR', meets_head: true, ...duty },
  ...over,
} as PumpCandidate);
const extra = (id: string, over: Partial<CandidateComparison> = {}): CandidateComparison => ({
  pump_size_id: id,
  materials: [{ role: 'casing', part: 'Upper casing', material: 'Ductile iron' }, { role: 'impeller', part: 'Impeller', material: null }, { role: 'shaft', part: null, material: null }],
  motor: { status: 'found', motor: { id: 'm', name: 'Acme 18', power_kw: 18.5, speed_rpm: 1780, enclosure: 'TEFC', efficiency_class: 'IE3' }, required_kw: 16.5 },
  price: { pump: 9000, motor: 2000, total: 11000 }, ...over,
});
const book: PumpComparison['price_book'] = { name: '2027', currency: 'USD', is_sample: false };
const row = (key: string, pumps: PumpCandidate[], npsha: number | null = 8, extras: Parameters<typeof compareRows>[1] = 'loading') => {
  const { main, more } = compareRows(pumps, extras, npsha, si);
  return [...main, ...more].find(r => r.key === key)!.cells;
};
const best = (cells: { best?: boolean }[]) => cells.map(c => !!c.best);

describe('best in a row', () => {
  it('is the highest efficiency, the lowest power and the flow closest to 100% of BEP', () => {
    const pumps = [pump('a', { efficiency_pct: 82, power_kw: 16, pct_of_bep: 108 }), pump('b', { efficiency_pct: 79, power_kw: 14, pct_of_bep: 95 })];
    expect(best(row('efficiency', pumps))).toEqual([true, false]);
    expect(best(row('power', pumps))).toEqual([false, true]);
    expect(best(row('bep', pumps))).toEqual([false, true]);
  });
  it('is not given to one of two values that read the same', () => {
    expect(best(row('efficiency', [pump('a', { efficiency_pct: 80.04 }), pump('b', { efficiency_pct: 80.01 })]))).toEqual([false, false]);
  });
  it('is never a pump that would cavitate or run outside its range', () => {
    const margin = row('margin', [pump('a', { npsh_margin_m: -0.5 }), pump('b', { npsh_margin_m: -2 })]);
    expect(best(margin)).toEqual([false, false]);
    expect(margin[0]).toMatchObject({ text: '-0.5 m', note: 'Would cavitate', tone: 'bad' });
    expect(best(row('bep', [pump('a', { pct_of_bep: 125, operating_region: 'outside' }), pump('b', { pct_of_bep: 60, operating_region: 'outside' })]))).toEqual([false, false]);
  });
  it('is left out when a catalog rating stands beside a value at the duty', () => {
    const cells = row('efficiency', [pump('a'), pump('b', null)]);
    expect(best(cells)).toEqual([false, false]);
    expect(cells[1].note).toMatch(/Catalog rating/);
  });
});

describe('missing values are said in words', () => {
  it('NPSH available not given', () => {
    const cells = row('margin', [pump('a', { npsh_margin_m: null }), pump('b', { npsh_margin_m: null })], null);
    expect(cells.map(c => c.text)).toEqual([NO_NPSHA, NO_NPSHA]);
  });
  it('NPSH required not on file', () => {
    const pumps = [pump('a', null, { npshr_at_bep_m: 0 }), pump('b', null)];
    expect(row('npshr', pumps)[0].text).toBe('Not on file');
    expect(row('margin', pumps)[0].text).toBe('Cannot be checked');
    expect(best(row('margin', pumps))).toEqual([false, false]);
  });
  it('no price yet, with what is known beside it and no cheapest pump', () => {
    const pumps = [pump('a'), pump('b')];
    const cells = row('price', pumps, 8, { price_book: book, pumps: [extra('a'), extra('b', { price: { pump: 8000, motor: null, total: null } })] });
    expect(cells[0].text).toBe('$11,000.00');
    expect(cells[1]).toMatchObject({ text: NO_PRICE, note: 'Pump alone $8,000.00, its motor has no price' });
    expect(best(cells)).toEqual([false, false]);
    const none = { pump: null, motor: null, total: null };
    expect(row('price', pumps, 8, { price_book: null, pumps: [extra('a', { price: none }), extra('b', { price: none })] }).map(c => c.text)).toEqual([NO_PRICE, NO_PRICE]);
  });
  it('marks the lowest price when every pump has one', () => {
    const cells = row('price', [pump('a'), pump('b')], 8, { price_book: book, pumps: [extra('a'), extra('b', { price: { pump: 8000, motor: 2000, total: 10000 } })] });
    expect(best(cells)).toEqual([false, true]);
  });
  it('motor, materials and certifications', () => {
    const pumps = [pump('a'), pump('b', {}, { certification_fit: { status: 'cannot', checks: [{ code: 'FM', status: 'cannot', reason: 'OH2 is not a fire pump type' }] } })];
    const extras = { price_book: book, pumps: [extra('a'), extra('b', { motor: { status: 'none' as const, motor: null, required_kw: null } })] };
    expect(row('motor', pumps, 8, extras).map(c => c.text)).toEqual(['18.5 kW, 1780 rpm', 'None fits']);
    expect(row('casing', pumps, 8, extras)[0]).toEqual({ text: 'Ductile iron', note: 'Upper casing' });
    expect(row('impeller', pumps, 8, extras)[0].text).toBe('None qualifies');
    expect(row('shaft', pumps, 8, extras)[0].text).toBe('Not in the parts list');
    expect(row('certifications', pumps).map(c => c.text)).toEqual(['None asked for', 'Cannot meet FM']);
  });
  it('every cell has words while the rest loads or fails', () => {
    for (const extras of ['loading', 'failed'] as const) {
      const { main, more } = compareRows([pump('a'), pump('b', null)], extras, null, si);
      for (const r of [...main, ...more]) for (const c of r.cells) expect(c.text, r.key).not.toMatch(/^(|--|NaN.*)$/);
    }
  });
});
