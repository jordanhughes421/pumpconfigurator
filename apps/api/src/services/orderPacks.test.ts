import { describe, expect, it } from 'vitest';
import { changesSincePack, orderNumber, technicalDifferences, testRequirements, type PackPump } from './orderPacks.js';
import { areaOf } from './auth.js';
import type { QuoteSnapshot } from './quotes.js';

const keys = (r: { key: string }[]) => r.map(x => x.key);

describe('orderNumber', () => {
  it('follows the quote number', () => {
    expect(orderNumber('Q-0007')).toBe('O-0007');
    expect(orderNumber('DEMO-0001')).toBe('O-DEMO-0001');
  });
});

describe('testRequirements', () => {
  it('gives every pump a hydrostatic test and a grade 2B performance test', () => {
    const r = testRequirements({ certifications: [] });
    expect(keys(r)).toEqual(['hydrostatic', 'performance']);
    expect(r[1].text).toContain('grade 2B');
  });

  it('uses API 610 acceptance and adds the mechanical run test', () => {
    const r = testRequirements({ certifications: ['API610'] });
    expect(keys(r)).toEqual(['hydrostatic', 'performance', 'mechanical_run']);
    expect(r[1].text).toContain('1B');
  });

  it('tests a listed fire pump at churn, rated and 150 % and asks for the listing papers', () => {
    const r = testRequirements({ certifications: ['NFPA20', 'UL448'] });
    expect(r.find(x => x.key === 'performance')!.text).toContain('150 %');
    expect(r.find(x => x.key === 'listing')!.because).toBe('NFPA20, UL448');
  });

  it('asks for an NPSH test only when the margin is below 1.3', () => {
    expect(keys(testRequirements({ certifications: [], npsha_m: 5, npshr_m: 4.5 }))).toContain('npsh');
    expect(keys(testRequirements({ certifications: [], npsha_m: 8, npshr_m: 4 }))).not.toContain('npsh');
    expect(keys(testRequirements({ certifications: [], npsha_m: 5, npshr_m: null }))).not.toContain('npsh');
  });

  it('lists material reports at the higher level asked for, PMI and certificates', () => {
    const r = testRequirements({ certifications: ['CMTR_31', 'PMI', 'NSF61', 'BABA'], cmtr_level: '3.2' });
    expect(r.find(x => x.key === 'cmtr')!.text).toContain('3.2');
    expect(keys(r)).toEqual(expect.arrayContaining(['pmi', 'nsf61', 'baba']));
    expect(r.find(x => x.key === 'nsf61')!.kind).toBe('document');
  });
});

const pump: PackPump = {
  configuration_id: 'c1', tag: 'P-101', service: 'Transfer', quantity: 2, model_code: 'MO-OH1', size: '3x2-8', hi_type_code: 'OH1',
  model_revision: 3, num_stages: 1, duty_flow_m3h: 100, duty_head_m: 50, impeller_trim_mm: 190, speed_rpm: 2950,
  hydraulic_code: 'A', construction: 'S1 · Standard', rated: { efficiency_pct: 72, power_kw: 19, npshr_m: 3 },
  liquid: { name: 'Water', sg: 1, temp_c: 20, viscosity_cst: null, vapor_pressure_bar: null, suction_pressure_bar: null, npsha_m: 8 },
  driver: { motor: 'WEG 22 kW', motor_power_kw: 22, drive: null },
  options: [{ item: 'Seal', description: 'single_mechanical' }],
  bom: [
    { line: 1, description: 'Casing', quantity: 1, material: 'CI · Cast iron', part_number: '100-1', pattern_number: 'P1', revision: 'A', spare_class: null, documents: [] },
    { line: 2, description: 'Impeller', quantity: 1, material: 'BRZ · Bronze', part_number: '200-1', pattern_number: null, revision: 'A', spare_class: '1', documents: [] },
  ],
  misc: [], open_items: [], requirements: [], data_sheet_format: null,
};

describe('changesSincePack', () => {
  it('finds nothing when the pumps are as they were', () => {
    expect(changesSincePack([pump], [structuredClone(pump)])).toEqual([]);
  });

  it('ignores the order of keys, which the database does not keep', () => {
    const reordered = JSON.parse(JSON.stringify({ ...pump, driver: { drive: null, motor_power_kw: 22, motor: 'WEG 22 kW' } }));
    expect(changesSincePack([pump], [reordered])).toEqual([]);
  });

  it('names the changed fields, materials, part numbers and BOM lines', () => {
    const now = structuredClone(pump);
    now.impeller_trim_mm = 185;
    now.bom[1].material = 'SS316 · Stainless 316';
    now.bom[0].revision = 'B';
    now.bom.push({ ...now.bom[1], line: 3, description: 'Wear ring' });
    const c = changesSincePack([pump], [now]);
    expect(c).toEqual(expect.arrayContaining([
      { where: 'P-101', what: 'Impeller diameter', before: '190', after: '185' },
      { where: 'P-101', what: 'Material of Impeller', before: 'BRZ · Bronze', after: 'SS316 · Stainless 316' },
      { where: 'P-101', what: 'Part number of Casing', before: '100-1 rev A', after: '100-1 rev B' },
      { where: 'P-101', what: 'BOM line added: Wear ring', before: null, after: '200-1' },
    ]));
  });

  it('reports a pump that is gone', () => {
    expect(changesSincePack([pump], [])[0].what).toContain('removed');
  });
});

describe('technicalDifferences', () => {
  const line = {
    configuration_id: 'c1', tag: 'P-101', service: null, model_code: 'M', size: 'S', hi_type_code: 'OH1', duty_flow_m3h: 100, duty_head_m: 50,
    impeller_trim_mm: 190, speed_rpm: 2950, motor: null, motor_power_kw: null, construction: null, hydraulic_code: null, seal_type: null,
    quantity: 1, unit_price: 100, extended: 100, complete: true, unpriced: 0, price_lines: [], lead_time_weeks: 4,
  };
  const snap = (l: typeof line): QuoteSnapshot => ({
    quote: { number: 'Q-1', customer_name: null, customer_ref: null, validity_days: 30, lead_time: null, notes: null },
    project: { id: 'p', name: 'P' }, price_book: null, lines: [l], totals: { subtotal: l.extended, discount_pct: 0, discount: 0, total: l.extended, complete: true },
  });

  it('leaves price changes out and keeps the engineering ones', () => {
    const d = technicalDifferences(snap(line), snap({ ...line, unit_price: 120, extended: 120, lead_time_weeks: 6, impeller_trim_mm: 180 }));
    expect(d.map(x => x.what)).toEqual(['Impeller diameter']);
  });
});

describe('areaOf order packs', () => {
  it('lets the projects roles make and annotate packs', () => {
    expect(areaOf('PUT', '/api/orders/1')).toBe('projects');
    expect(areaOf('POST', '/api/quotes/1/order-pack')).toBe('projects');
    expect(areaOf('GET', '/api/orders')).toBeNull();
  });
});
