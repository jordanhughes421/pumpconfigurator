// Unit tests for the certification answer of a search result (no database needed).
import { describe, expect, it } from 'vitest';
import type { CertificationCode } from '@magnum-opus/shared';
import { assessCertifications, type PartChoices } from './certificationFit.js';
import type { CertifiedLookup, MaterialOption } from './materialEngine.js';

const mat = (id: string, material_group: string, lead: number | null = 0): MaterialOption => ({
  id, material_code: id, common_name: id, material_group, max_temperature_c: null, lead_content_pct: lead,
  is_ferrous: false, domestic_source_available: true, is_default: false, is_standard: true, cost_tier: 1,
});
const IRON = mat('iron', 'cast_iron');
const STEEL = mat('steel', 'carbon_steel');
const BRONZE = mat('bronze', 'bronze_tin', 5);
const ALU = mat('alu', 'aluminum');
const part = (componentKey: string, materials: MaterialOption[], over: Partial<PartChoices> = {}): PartChoices =>
  ({ componentKey, displayName: componentKey, isWetted: true, isPressureBoundary: componentKey === 'casing', materials, ...over });
const certified = (code: string, ...mats: MaterialOption[]): CertifiedLookup =>
  new Map([[code, new Map(mats.map(m => [m.id, { requiresCoating: false, coatingSpec: null }]))]]);
const check = async (type: string, parts: PartChoices[], certs: CertificationCode[], lookup: CertifiedLookup = new Map(), cls: string | null = null) => {
  const fit = await assessCertifications(type, parts, certs, lookup, cls);
  return { status: fit.status, by: Object.fromEntries(fit.checks.map(c => [c.code, c])) };
};

describe('assessCertifications', () => {
  it('a pump can meet a certification when every part has a qualifying material', async () => {
    const parts = [part('casing', [IRON, STEEL]), part('impeller', [BRONZE, STEEL])];
    expect((await check('OH2', parts, ['NSF61'], certified('NSF61', STEEL))).status).toBe('can');
  });
  it('names the part that has none', async () => {
    const parts = [part('casing', [STEEL]), part('impeller', [BRONZE])];
    const r = await check('OH2', parts, ['NSF61'], certified('NSF61', STEEL));
    expect(r.by.NSF61).toMatchObject({ status: 'cannot', reason: 'No material for impeller meets NSF61' });
  });
  it('ignores dry parts for a drinking water certification', async () => {
    const parts = [part('casing', [STEEL]), part('guard', [IRON], { isWetted: false })];
    expect((await check('OH2', parts, ['NSF61'], certified('NSF61', STEEL))).status).toBe('can');
  });
  it('finds certifications that no single material meets together', async () => {
    const parts = [part('impeller', [ALU, STEEL])];
    const r = await check('OH1', parts, ['NSF61', 'FM'], certified('NSF61', ALU));
    expect(r.by.FM.reason).toBe('No material for impeller meets NSF61 and FM together');
  });
  it('rules out fire pump listings for types that are not fire pumps, custom types included', async () => {
    const parts = [part('casing', [STEEL])];
    expect((await check('OH2', parts, ['NFPA20'])).by.NFPA20.status).toBe('cannot');
    expect((await check('BB1', parts, ['NFPA20'])).status).toBe('can');
    expect((await check('OH1-MAG', parts, ['UL448'])).status).toBe('can');
  });
  it('API 610 without a class passes when some class fits, and a chosen class is held to', async () => {
    const parts = [part('casing', [IRON]), part('impeller', [IRON])];
    expect((await check('OH2', parts, ['API610'])).status).toBe('can');
    expect((await check('OH2', parts, ['API610'], new Map(), 'I-1')).status).toBe('can');
    expect((await check('OH2', parts, ['API610'], new Map(), 'S-6')).by.API610.status).toBe('cannot');
    expect((await check('OH1', parts, ['API610'])).by.API610.status).toBe('check');
  });
  it('NSF 372 is sure only when every wetted part can be low in lead', async () => {
    expect((await check('OH2', [part('impeller', [BRONZE, STEEL])], ['NSF372'])).status).toBe('can');
    expect((await check('OH2', [part('impeller', [BRONZE])], ['NSF372'])).status).toBe('check');
    expect((await check('OH2', [part('impeller', [mat('x', 'carbon_steel', null)])], ['NSF372'])).status).toBe('check');
  });
  it('never passes or fails a pump whose type has no parts list', async () => {
    const r = await check('BB', [], ['FM', 'NSF61']);
    expect([r.by.FM.status, r.by.NSF61.status]).toEqual(['check', 'check']);
    expect(r.by.FM.reason).toMatch(/no parts list for pump type BB$/);
  });
  it('says so when the catalog has no data to answer with', async () => {
    expect((await check('OH2', [part('casing', [STEEL])], ['BABA'])).status).toBe('check');
    expect((await check('OH2', [part('casing', [])], ['NSF61'])).by.NSF61.status).toBe('check');
  });
});
