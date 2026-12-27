// Unit tests for the rules corrected to Magnum Opus v4.1 (audit §6, items 3–7 and 16).
import { describe, expect, it } from 'vitest';
import { CERTIFICATION_CODES } from '@magnum-opus/shared';
import {
  API610_MATERIAL_CLASSES,
  annotateBabaOrigin,
  api610Role,
  calculateDomesticCostShare,
  calculateWeightedLeadContent,
  evaluateApi610Class,
  evaluateBaba,
  evaluateNsf372,
  expandMutualRequirements,
  filterByApi610Class,
  flagLeadAdvisory,
  isAllowedForApi610Class,
  passesDomesticCostTest,
  type ClassMaterial,
  type LeadComponent,
} from './complianceRules.js';
import { certifications } from '../../prisma/seed/fixtures/certifications.js';

// --- fixtures ---------------------------------------------------------------

const comp = (
  componentKey: string,
  o: Partial<LeadComponent & { isPressureBoundary: boolean }> = {}
) => ({
  componentKey,
  isWetted: true,
  isPerStage: false,
  isRequired: true,
  isPressureBoundary: false,
  ...o,
});

const CASING = comp('casing', { isPressureBoundary: true });
const IMPELLER = comp('impeller');
const WEAR_RING = comp('wear_ring_casing');
const SHAFT = comp('shaft');
const BEARING = comp('bearing_housing', { isWetted: false });

const MAT: Record<string, ClassMaterial & { lead_content_pct: number | null; domestic_source_available: boolean }> = {
  castIron: { material_group: 'cast_iron', material_code: 'CI_A48_CL30', common_name: 'Gray Cast Iron', specification: 'ASTM A48 Class 30', lead_content_pct: 0, domestic_source_available: true },
  ductile: { material_group: 'ductile_iron', material_code: 'DI_A536_65', common_name: 'Ductile Iron 65-45-12', lead_content_pct: 0, domestic_source_available: true },
  wcb: { material_group: 'carbon_steel', material_code: 'CS_WCB', common_name: 'Carbon Steel (Cast)', specification: 'ASTM A216 WCB', lead_content_pct: 0, domestic_source_available: true },
  ca15: { material_group: 'ss_martensitic', material_code: 'SS_CA15', common_name: '12% Chrome (Cast)', specification: 'ASTM A217 CA15', lead_content_pct: 0, domestic_source_available: true },
  cf8: { material_group: 'ss_austenitic', material_code: 'SS_CF8', common_name: '304 Stainless Steel (Cast)', specification: 'ASTM A351 CF8', uns_number: 'J92600', lead_content_pct: 0, domestic_source_available: true },
  cf8m: { material_group: 'ss_austenitic', material_code: 'SS_CF8M', common_name: '316 Stainless Steel (Cast)', specification: 'ASTM A351 CF8M', uns_number: 'J92900', lead_content_pct: 0, domestic_source_available: true },
  duplex: { material_group: 'ss_duplex', material_code: 'DSS_4A', common_name: 'Duplex Stainless Steel', lead_content_pct: 0, domestic_source_available: true },
  superDuplex: { material_group: 'ss_super_duplex', material_code: 'SDSS_5A', common_name: 'Super Duplex', lead_content_pct: 0, domestic_source_available: true },
  c83600: { material_group: 'bronze_tin', material_code: 'BRZ_C83600', common_name: 'Leaded Red Brass', uns_number: 'C83600', lead_content_pct: 5.0, domestic_source_available: true },
  c89833: { material_group: 'bronze_tin', material_code: 'BRZ_C89833', common_name: 'Lead-Free Bismuth Bronze', uns_number: 'C89833', lead_content_pct: 0.09, domestic_source_available: true },
  monel: { material_group: 'nickel_alloy', material_code: 'NI_M35_1', common_name: 'Monel (Cast)', specification: 'ASTM A494 M-35-1', uns_number: 'N24135', lead_content_pct: 0, domestic_source_available: false },
  hastelloy: { material_group: 'nickel_alloy', material_code: 'NI_CW12MW', common_name: 'Hastelloy C (Cast)', uns_number: 'N30002', lead_content_pct: 0, domestic_source_available: true },
  niResist: { material_group: 'cast_iron', material_code: 'NIRESIST_D2', common_name: 'Ni-Resist Type D-2', specification: 'ASTM A439 D-2', lead_content_pct: 0, domestic_source_available: true },
  epdm: { material_group: 'elastomer', material_code: 'EPDM', common_name: 'EPDM', lead_content_pct: null, domestic_source_available: true },
};

// --- NSF 372 (audit items 3 and 6) --------------------------------------------

describe('NSF 372 material list: advisory flag, not a filter (item 3)', () => {
  it('keeps a material above 0.25 % lead and flags it', () => {
    const out = flagLeadAdvisory([MAT.c83600, MAT.c89833, MAT.cf8m]);
    expect(out).toHaveLength(3);
    expect(out[0]).toMatchObject({ lead_advisory: true, nsf372_compliant: false });
    expect(out[1]).toMatchObject({ lead_advisory: false, nsf372_compliant: true });
  });

  it('treats exactly 0.25 % and unknown lead content as not flagged', () => {
    const out = flagLeadAdvisory([{ lead_content_pct: 0.25 }, { lead_content_pct: null }]);
    expect(out.map(m => m.lead_advisory)).toEqual([false, false]);
  });
});

describe('NSF 372 wetted-area-weighted average lead (item 6)', () => {
  const components = [CASING, IMPELLER, WEAR_RING, BEARING];
  const areas = new Map([['casing', 9000], ['impeller', 900], ['wear_ring_casing', 100]]);
  const sel = (key: string, pct: number | null) => ({ component_key: key, lead_content_pct: pct, material_name: key });

  it('weights by wetted area, not by component count', () => {
    // Arithmetic mean = (0 + 0 + 5) / 3 = 1.67 % (old rule: fail).
    // Weighted = 5 x 100 / 10,000 = 0.05 % (pass).
    const r = calculateWeightedLeadContent(
      components, [sel('casing', 0), sel('impeller', 0), sel('wear_ring_casing', 5)], areas);
    expect(r).toMatchObject({ status: 'evaluated', total_area_cm2: 10000 });
    expect(r.status === 'evaluated' && r.weighted_lead_pct).toBeCloseTo(0.05, 10);
  });

  it('fails when a large wetted part is leaded, with an advisory on that part', () => {
    // 5 x 900 / 10,000 = 0.45 %
    const msgs = evaluateNsf372(
      components, [sel('casing', 0), sel('impeller', 5), sel('wear_ring_casing', 0)], areas);
    expect(msgs.find(m => m.code === 'NSF372_VIOLATION')).toMatchObject({ tier: 'cert_block' });
    expect(msgs.find(m => m.code === 'NSF372_VIOLATION')!.message).toContain('0.450%');
    expect(msgs.find(m => m.code === 'NSF372_LEAD_ADVISORY')).toMatchObject({ tier: 'advisory', component_key: 'impeller' });
  });

  it('passes with one leaded small part but still raises the advisory', () => {
    const msgs = evaluateNsf372(
      components, [sel('casing', 0), sel('impeller', 0), sel('wear_ring_casing', 5)], areas);
    expect(msgs.map(m => m.code)).toEqual(['NSF372_LEAD_ADVISORY']);
  });

  it('passes at exactly 0.25 % (limit is "at most")', () => {
    const msgs = evaluateNsf372([CASING], [sel('casing', 0.25)], new Map([['casing', 1]]));
    expect(msgs).toEqual([]);
  });

  it('reports "not evaluated" when a wetted area is missing, never an unweighted mean', () => {
    const noWearRingArea = new Map([['casing', 9000], ['impeller', 900]]);
    const selections = [sel('casing', 0), sel('impeller', 0), sel('wear_ring_casing', 0)];
    expect(calculateWeightedLeadContent(components, selections, noWearRingArea)).toEqual({
      status: 'not_evaluated', missing_area: ['wear_ring_casing'], missing_material: [], missing_lead: [],
    });
    const msgs = evaluateNsf372(components, selections, noWearRingArea);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ tier: 'warning', code: 'NSF372_NOT_EVALUATED' });
  });

  it('reports "not evaluated" when a required wetted component has no material', () => {
    const r = calculateWeightedLeadContent(components, [sel('casing', 0), sel('impeller', 0)], areas);
    expect(r).toMatchObject({ status: 'not_evaluated', missing_material: ['wear_ring_casing'] });
  });

  it('ignores non-wetted components and optional components that are not fitted', () => {
    const withOptional = [...components, comp('shaft_sleeve', { isRequired: false })];
    const r = calculateWeightedLeadContent(
      withOptional, [sel('casing', 0), sel('impeller', 0), sel('wear_ring_casing', 0), sel('bearing_housing', 5)], areas);
    expect(r).toMatchObject({ status: 'evaluated', weighted_lead_pct: 0, total_area_cm2: 10000 });
  });

  it('counts every piece of a part used more than once', () => {
    const r = calculateWeightedLeadContent(
      [CASING, { ...WEAR_RING, quantity: 2 }], [sel('casing', 0), sel('wear_ring_casing', 5)],
      new Map([['casing', 800], ['wear_ring_casing', 100]]));
    expect(r).toMatchObject({ status: 'evaluated', total_area_cm2: 1000, weighted_lead_pct: 1 });
  });

  it('does not take unknown lead in a metal as zero, but does in a gasket', () => {
    const area = new Map([['casing', 1]]);
    const pick = (material_group: string) => [{ ...sel('casing', null), material_group }];
    expect(calculateWeightedLeadContent([CASING], pick('bronze_tin'), area)).toMatchObject({ status: 'not_evaluated', missing_lead: ['casing'] });
    expect(calculateWeightedLeadContent([CASING], pick('gasket'), area)).toMatchObject({ status: 'evaluated', weighted_lead_pct: 0 });
  });

  it('multiplies per-stage components by the stage count', () => {
    const staged = [CASING, comp('impeller', { isPerStage: true })];
    const a = new Map([['casing', 1000], ['impeller', 100]]);
    const r = calculateWeightedLeadContent(staged, [sel('casing', 0), sel('impeller', 5)], a, 10);
    // 5 x 100 x 10 / (1000 + 1000) = 2.5 %
    expect(r).toMatchObject({ status: 'evaluated', total_area_cm2: 2000 });
    expect(r.status === 'evaluated' && r.weighted_lead_pct).toBeCloseTo(2.5, 10);
  });
});

// --- BABA (audit items 4 and 7) -----------------------------------------------

describe('BABA material list: origin annotation, nothing exempt (item 4)', () => {
  it('annotates non-ferrous materials the same way as ferrous ones', () => {
    const out = annotateBabaOrigin([MAT.castIron, MAT.c89833, MAT.monel]);
    expect(out.map(m => m.baba_status)).toEqual(
      ['domestic_available', 'domestic_available', 'no_domestic_source']);
    expect(out).toHaveLength(3);
  });
});

describe('BABA manufactured-product test (item 7)', () => {
  const line = (key: string, cost: number | null, dom: boolean | null) =>
    ({ component_key: key, component_cost: cost, is_domestic: dom });

  it('computes the domestic share of component cost', () => {
    expect(calculateDomesticCostShare([line('casing', 600, true), line('impeller', 400, false)])).toBeCloseTo(60);
  });

  it('returns null when a cost or an origin is missing, or there is nothing to total', () => {
    expect(calculateDomesticCostShare([line('casing', 600, true), line('impeller', null, false)])).toBeNull();
    expect(calculateDomesticCostShare([line('casing', 600, true), line('impeller', 400, null)])).toBeNull();
    expect(calculateDomesticCostShare([])).toBeNull();
    expect(calculateDomesticCostShare([line('casing', 0, true)])).toBeNull();
  });

  it('passes above 55 % when the pump is made in the US', () => {
    const msgs = evaluateBaba({ manufactured_in_us: true, selections: [line('casing', 56, true), line('impeller', 44, false)] });
    expect(msgs).toEqual([]);
  });

  it('fails at exactly 55 % (the share must exceed 55 %)', () => {
    const msgs = evaluateBaba({ manufactured_in_us: true, selections: [line('casing', 55, true), line('impeller', 45, false)] });
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ tier: 'cert_block', code: 'BABA_VIOLATION' });
    expect(msgs[0].message).toContain('55.0%');
  });

  it('decides the 55 % boundary exactly, without floating-point drift', () => {
    expect(passesDomesticCostTest([line('a', 55, true), line('b', 45, false)])).toBe(false);
    expect(passesDomesticCostTest([line('a', 55.01, true), line('b', 44.99, false)])).toBe(true);
    expect(passesDomesticCostTest([line('a', 0.1, true), line('b', 0.2, true), line('c', 0.3, false)])).toBe(false); // 50 %
    expect(passesDomesticCostTest([line('a', 1, true), line('b', null, true)])).toBeNull();
  });

  it('fails when the pump is not made in the US, whatever the cost share', () => {
    const msgs = evaluateBaba({ manufactured_in_us: false, selections: [line('casing', 100, true)] });
    expect(msgs).toEqual([expect.objectContaining({ tier: 'cert_block', code: 'BABA_VIOLATION' })]);
  });

  it('reports "not evaluated" when place of manufacture, cost or origin is unknown', () => {
    expect(evaluateBaba({ selections: [line('casing', 100, true)] })[0])
      .toMatchObject({ tier: 'warning', code: 'BABA_NOT_EVALUATED' });
    const msgs = evaluateBaba({ manufactured_in_us: true, selections: [line('casing', 100, true), line('impeller', null, null)] });
    expect(msgs[0]).toMatchObject({ tier: 'warning', code: 'BABA_NOT_EVALUATED' });
    expect(msgs[0].message).toContain('impeller');
  });

  it('names everything that is missing at once and points to the model data', () => {
    const [msg] = evaluateBaba({ selections: [line('casing', 100, null), line('impeller', null, true)] });
    expect(msg.message).toBe('BABA not evaluated: place of manufacture of the pump is not declared; no cost for impeller; no origin for casing. Enter this in Model setup, Certification data.');
  });

  it('reports a failed cost share even while the place of manufacture is not declared', () => {
    const msgs = evaluateBaba({ selections: [line('casing', 10, true), line('impeller', 90, false)] });
    expect(msgs.map(m => m.code)).toEqual(['BABA_VIOLATION']);
  });

  it('no longer blocks a ferrous component just because the material has no US source', () => {
    const msgs = evaluateBaba({
      manufactured_in_us: true,
      selections: [
        { ...line('casing', 80, true), domestic_source_available: true },
        { ...line('impeller', 20, false), domestic_source_available: false, material_name: 'Imported steel' },
      ],
    });
    expect(msgs.filter(m => m.tier === 'cert_block')).toEqual([]);
    expect(msgs).toEqual([expect.objectContaining({ tier: 'advisory', code: 'BABA_NO_DOMESTIC_SOURCE', component_key: 'impeller' })]);
  });
});

// --- API 610 material classes (audit item 5) ----------------------------------

describe('API 610 material classes (item 5)', () => {
  it('lists the 14 Annex H classes', () => {
    expect(API610_MATERIAL_CLASSES).toEqual(
      ['I-1', 'I-2', 'S-1', 'S-3', 'S-4', 'S-5', 'S-6', 'S-8', 'S-9', 'C-6', 'A-7', 'A-8', 'D-1', 'D-2']);
  });

  it('assigns components to the casing, impeller and wear-part columns', () => {
    expect(api610Role(CASING)).toBe('casing');
    expect(api610Role(comp('seal_plate', { isPressureBoundary: true }))).toBe('casing');
    expect(api610Role(IMPELLER)).toBe('impeller');
    expect(api610Role(comp('wear_ring_impeller'))).toBe('wear_parts');
    expect(api610Role(comp('upper_casing', { isPressureBoundary: true }))).toBe('casing');
    expect(api610Role(comp('mechanical_seal', { isPressureBoundary: true }))).toBe('unclassified');
    expect(api610Role(comp('casing_gasket', { isPressureBoundary: true }))).toBe('unclassified');
    expect(api610Role(comp('casing_drain_plug', { isPressureBoundary: true }))).toBe('unclassified');
    expect(api610Role(comp('impeller_nut'))).toBe('unclassified');
    expect(api610Role(SHAFT)).toBe('unclassified');
  });

  it('allows a cast iron pressure casing only in I-1 and I-2', () => {
    const allowed = API610_MATERIAL_CLASSES.filter(c => isAllowedForApi610Class(MAT.castIron, CASING, c));
    expect(allowed).toEqual(['I-1', 'I-2']);
  });

  // [class, casing material, impeller material, wear-part material]
  const table: [typeof API610_MATERIAL_CLASSES[number], string, string, string][] = [
    ['I-1', 'castIron', 'castIron', 'castIron'],
    ['I-2', 'castIron', 'c83600', 'c83600'],
    ['S-1', 'wcb', 'castIron', 'castIron'],
    ['S-3', 'wcb', 'niResist', 'niResist'],
    ['S-4', 'wcb', 'wcb', 'wcb'],
    ['S-5', 'wcb', 'wcb', 'ca15'],
    ['S-6', 'wcb', 'ca15', 'ca15'],
    ['S-8', 'wcb', 'cf8m', 'cf8m'],
    ['S-9', 'wcb', 'monel', 'monel'],
    ['C-6', 'ca15', 'ca15', 'ca15'],
    ['A-7', 'cf8', 'cf8', 'cf8'],
    ['A-8', 'cf8m', 'cf8m', 'cf8m'],
    ['D-1', 'duplex', 'duplex', 'duplex'],
    ['D-2', 'superDuplex', 'superDuplex', 'superDuplex'],
  ];
  const metals = ['castIron', 'ductile', 'wcb', 'ca15', 'cf8', 'cf8m', 'duplex', 'superDuplex', 'c83600', 'monel', 'hastelloy', 'niResist'];

  it.each(table)('class %s allows exactly casing=%s, impeller=%s, wear parts=%s', (cls, casing, impeller, wear) => {
    const names = (c: typeof CASING) => metals.filter(n => isAllowedForApi610Class(MAT[n], c, cls));
    expect(names(CASING)).toEqual([casing]);
    expect(names(IMPELLER)).toEqual([impeller]);
    expect(names(WEAR_RING)).toEqual([wear]);
  });

  it('tells 304 from 316 (A-7 vs A-8) and Ni-Cu from other nickel alloys (S-9)', () => {
    expect(isAllowedForApi610Class(MAT.cf8, CASING, 'A-8')).toBe(false);
    expect(isAllowedForApi610Class(MAT.cf8m, CASING, 'A-7')).toBe(false);
    expect(isAllowedForApi610Class(MAT.hastelloy, IMPELLER, 'S-9')).toBe(false);
  });

  it('leaves non-metallic materials and unclassified components alone', () => {
    expect(isAllowedForApi610Class(MAT.epdm, comp('seal_plate', { isPressureBoundary: true }), 'S-6')).toBe(true);
    expect(isAllowedForApi610Class(MAT.cf8m, SHAFT, 'S-1')).toBe(true);
  });

  it('filters a material list by class, and does not filter when no class is selected', () => {
    const list = [MAT.castIron, MAT.wcb, MAT.cf8m];
    expect(filterByApi610Class(list, CASING, 'S-6')).toEqual([MAT.wcb]);
    expect(filterByApi610Class(list, CASING, 'I-1')).toEqual([MAT.castIron]);
    expect(filterByApi610Class(list, CASING, null)).toEqual(list);
  });

  it('validation blocks a material outside the class and a missing or unknown class', () => {
    const picks = [{ component: CASING, material: MAT.castIron }, { component: IMPELLER, material: MAT.ca15 }];
    expect(evaluateApi610Class('S-6', picks)).toEqual([
      expect.objectContaining({ tier: 'cert_block', code: 'API610_MATERIAL_CLASS', component_key: 'casing' }),
    ]);
    expect(evaluateApi610Class('I-1', [picks[0]])).toEqual([]);
    expect(evaluateApi610Class(null, picks)[0]).toMatchObject({ tier: 'cert_block', code: 'API610_CLASS_NOT_SELECTED' });
    expect(evaluateApi610Class('S-2', picks)[0]).toMatchObject({ tier: 'cert_block', code: 'API610_CLASS_NOT_SELECTED' });
  });
});

// --- Certification mutual requirements and names (audit item 16) ------------------

describe('certification mutual requirements', () => {
  const rows = certifications.map(c => ({ code: c.code, mutualRequirements: c.mutualRequirements ?? null }));

  it('NSF 61 requires NSF 372 (seed data)', () => {
    expect(expandMutualRequirements(['NSF61'], rows, CERTIFICATION_CODES).sort()).toEqual(['NSF372', 'NSF61']);
  });

  it('NSF 372 on its own does not pull in NSF 61', () => {
    expect(expandMutualRequirements(['NSF372'], rows, CERTIFICATION_CODES)).toEqual(['NSF372']);
  });

  it('follows chains, deduplicates and ignores unknown codes', () => {
    const chain = [
      { code: 'A', mutualRequirements: 'B, X' },
      { code: 'B', mutualRequirements: 'C,A' },
      { code: 'C', mutualRequirements: null },
    ];
    expect(expandMutualRequirements(['A'], chain, ['A', 'B', 'C'])).toEqual(['A', 'B', 'C']);
  });

  it('seed names use the NSF/ANSI/CAN titles and no fixed FM class number', () => {
    const name = (code: string) => certifications.find(c => c.code === code)!.fullName;
    expect(name('NSF61')).toMatch(/^NSF\/ANSI\/CAN 61/);
    expect(name('NSF372')).toMatch(/^NSF\/ANSI\/CAN 372/);
    expect(name('FM')).not.toMatch(/1319/);
  });
});
