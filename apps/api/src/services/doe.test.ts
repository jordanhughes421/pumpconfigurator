import { describe, expect, it } from 'vitest';
import { doeNominalSpeed, doeRating, likelyDoeClass, parsePei, peiText, type DoeModelValues } from '@magnum-opus/shared';
import { parseDoeInput } from './doe.js';
import { PUMP_COLUMNS, planPumps } from './importPumps.js';

const model = (over: Partial<DoeModelValues> = {}): DoeModelValues => ({ doe_class: null, basic_model: null, pei_cl: null, pei_vl: null, ...over });
const size = (over: Partial<{ speed_rpm: number; basic_model: string | null; pei_cl: number | null; pei_vl: number | null }> = {}) =>
  ({ speed_rpm: 1780, basic_model: null, pei_cl: null, pei_vl: null, ...over });

describe('DOE nominal speed and class hints', () => {
  it('puts speeds in the 1800 and 3600 bands', () => {
    expect(doeNominalSpeed(1750)).toBe(1800);
    expect(doeNominalSpeed(1450)).toBe(1800);
    expect(doeNominalSpeed(3550)).toBe(3600);
    expect(doeNominalSpeed(1180)).toBeNull();
    expect(doeNominalSpeed(2400)).toBeNull();
  });
  it('suggests a class only for the usual covered types', () => {
    expect(likelyDoeClass('OH1')).toBe('ESFM');
    expect(likelyDoeClass('OH4')).toBe('IL');
    expect(likelyDoeClass('BB1')).toBeNull();
    expect(likelyDoeClass('OH2')).toBeNull();
  });
});

describe('doeRating', () => {
  it('uses the model values and adds the nominal speed to the class', () => {
    const r = doeRating('OH1', model({ doe_class: 'ESFM', basic_model: 'ES-64', pei_cl: 0.92, pei_vl: 0.45 }), size());
    expect(r).toMatchObject({ status: 'rated', equipment_class: 'ESFM.1800', basic_model: 'ES-64', pei_cl: 0.92, pei_vl: 0.45, source: 'model', note: null });
  });
  it("prefers a size's own values, falling back per value", () => {
    const r = doeRating('OH1', model({ doe_class: 'ESFM', basic_model: 'ES-64', pei_cl: 0.92, pei_vl: 0.45 }), size({ speed_rpm: 3560, pei_cl: 0.97 }));
    expect(r).toMatchObject({ equipment_class: 'ESFM.3600', pei_cl: 0.97, pei_vl: 0.45, basic_model: 'ES-64', source: 'size' });
  });
  it('flags a covered model with no PEI', () => {
    const r = doeRating('OH1', model({ doe_class: 'ESFM' }), size());
    expect(r.status).toBe('missing');
    expect(r.note).toContain('ESFM.1800');
  });
  it('flags a PEI above 1.00', () => {
    expect(doeRating('OH3', model({ doe_class: 'IL', pei_cl: 1.04 }), size()).status).toBe('above_limit');
    expect(doeRating('OH3', model({ doe_class: 'IL', pei_cl: 1.0 }), size()).status).toBe('rated');
  });
  it('flags a usually covered type that has not been decided', () => {
    expect(doeRating('OH1', model(), size()).status).toBe('unset');
    expect(doeRating('OH1', model(), size({ speed_rpm: 1180 })).status).toBe('not_applicable');
    expect(doeRating('BB1', model(), size()).status).toBe('not_applicable');
  });
  it('says nothing more for a model marked not covered', () => {
    expect(doeRating('OH1', model({ doe_class: 'not_covered' }), size())).toMatchObject({ status: 'not_covered', note: null });
  });
  it('notes a speed outside both bands', () => {
    const r = doeRating('OH1', model({ doe_class: 'ESFM' }), size({ speed_rpm: 1180 }));
    expect(r).toMatchObject({ status: 'not_applicable', equipment_class: null });
    expect(r.note).toContain('1180 rpm');
  });
});

describe('typed DOE values', () => {
  it('reads PEI and rounds to two places', () => {
    expect(parsePei('0.924')).toBe(0.92);
    expect(parsePei('')).toBeNull();
    expect(() => parsePei('-1')).toThrow(/above 0/);
    expect(() => parsePei('abc', 'PEIvl')).toThrow(/PEIvl/);
  });
  it('checks the class and keeps only keys sent', () => {
    expect(parseDoeInput({ doe_class: 'IL', pei_cl: '0.9' }, true)).toEqual({ doe_class: 'IL', pei_cl: 0.9 });
    expect(parseDoeInput({ basic_model: '  ' }, false)).toEqual({ basic_model: null });
    expect(() => parseDoeInput({ doe_class: 'XX' }, true)).toThrow(/DOE class/);
    expect(parseDoeInput({ doe_class: 'IL' }, false)).toEqual({});
  });
  it('prints both values', () => {
    expect(peiText({ pei_cl: 0.9, pei_vl: null })).toBe('PEIcl 0.90');
    expect(peiText({ pei_cl: null, pei_vl: null })).toBeNull();
  });
});

describe('pump import with DOE columns', () => {
  it('sets DOE values on an existing model and its size', () => {
    const existing = {
      families: [{ id: 'f1', name: 'End suction', hi_type_code: 'OH1' }],
      models: [{ id: 'm1', family_id: 'f1', model_code: 'ES-64', values: { pei_cl: null } }],
      sizes: [{ id: 's1', model_id: 'm1', size_designation: '300', values: { size_pei_cl: null } }],
    };
    const { plan, ops } = planPumps([{ line: 2, values: { family: 'End suction', hi_type_code: 'OH1', model_code: 'ES-64', size_designation: '300', doe_class: 'ESFM', pei_cl: 0.92, size_pei_vl: 0.41 }, issues: [] }], existing);
    expect(plan[0].action).toBe('update');
    expect(ops.get(2)!.model.set).toMatchObject({ doe_class: 'ESFM', pei_cl: 0.92 });
    expect(ops.get(2)!.size.set).toMatchObject({ size_pei_vl: 0.41 });
    expect(PUMP_COLUMNS.find(c => c.key === 'doe_class')!.options).toContain('not_covered');
  });
});
