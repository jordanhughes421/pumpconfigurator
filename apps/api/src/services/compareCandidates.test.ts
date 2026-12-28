// Unit tests for the side-by-side comparison rules (no database needed).
import { describe, expect, it } from 'vitest';
import { HI_TYPE_CODES, bestInRow, candidateFit, candidateNpshMargin, smallestFittingMotor } from '@magnum-opus/shared';
import { sampleComponentDefinitions } from '../../prisma/seed/fixtures/componentDefinitions.js';
import { v41ComponentDefinitions } from '../../prisma/seed/fixtures/componentDefinitionsV41.js';
import { ROLE_PARTS, mainMaterials, motorBasis, parseCompareRequest } from './compareCandidates.js';

const ID = '11111111-1111-4111-8111-111111111111';

describe('bestInRow', () => {
  const v = (...values: (number | null)[]) => values.map(value => ({ value }));
  it('marks the best value, and every pump that shares it', () => {
    expect(bestInRow(v(70, 82, 75), 'higher')).toEqual([false, true, false]);
    expect(bestInRow(v(12, 15, 12), 'lower')).toEqual([true, false, true]);
  });
  it('marks nothing when a value is missing, when all are equal or with one pump', () => {
    expect(bestInRow(v(70, null, 75), 'higher')).toEqual([false, false, false]);
    expect(bestInRow(v(70, 70), 'higher')).toEqual([false, false]);
    expect(bestInRow(v(70), 'higher')).toEqual([false]);
  });
  it('never marks a value that rules the pump out', () => {
    expect(bestInRow([{ value: -0.5, excluded: true }, { value: -2, excluded: true }], 'higher')).toEqual([false, false]);
  });
});

describe('without NPSH available', () => {
  const c = { at_duty: null, npshr_at_bep_m: 3, operating_region: 'POR' as const, certification_fit: null };
  it('gives no margin and never calls the pump a clean fit', () => {
    expect(candidateNpshMargin(c, null)).toBeNull();
    expect(candidateFit(c, null)).toBe('marginal');
    expect(candidateFit(c, 8)).toBe('good');
  });
});

describe('main materials', () => {
  const defs = [...sampleComponentDefinitions, ...v41ComponentDefinitions];
  it('finds a casing and an impeller in the parts list of every pump type', () => {
    for (const type of HI_TYPE_CODES) {
      const keys = defs.filter(d => d.hiTypeCode === type).map(d => d.componentKey);
      expect(ROLE_PARTS.casing.some(k => keys.includes(k)), `${type} casing`).toBe(true);
      expect(ROLE_PARTS.impeller.some(k => keys.includes(k)), `${type} impeller`).toBe(true);
    }
  });
  it('tells a part without a suitable material from a part the pump does not have', () => {
    expect(mainMaterials([
      { componentKey: 'casing', displayName: 'Casing', material: { common_name: 'Ductile iron' } as any },
      { componentKey: 'impeller', displayName: 'Impeller', material: null },
    ])).toEqual([
      { role: 'casing', part: 'Casing', material: 'Ductile iron' },
      { role: 'impeller', part: 'Impeller', material: null },
      { role: 'shaft', part: null, material: null },
    ]);
  });
});

describe('motor', () => {
  const motors = [{ powerKw: 30, serviceFactor: 1, speedRpm: 1780 }, { powerKw: 15, serviceFactor: 1.15, speedRpm: 1770 }, { powerKw: 18.5, serviceFactor: 1, speedRpm: 1775 }, { powerKw: 18.5, serviceFactor: 1, speedRpm: 3550 }];
  const pick = (p: Parameters<typeof motorBasis>[0], certs: string[] = []) => {
    const b = motorBasis(p, certs);
    return smallestFittingMotor(b.sizing, motors, b.motorRpm)?.powerKw ?? null;
  };
  it('takes the smallest of the pump speed with 10% to spare, not leaning on the service factor', () => {
    expect(pick({ runningRpm: 1780, catalogRpm: 1780, dutyKw: 13 })).toBe(15);
    expect(pick({ runningRpm: 1780, catalogRpm: 1780, dutyKw: 14 })).toBe(18.5);
    expect(pick({ runningRpm: 1780, catalogRpm: 1780, dutyKw: 40 })).toBeNull();
  });
  it('uses the API 610 margins on an API 610 job', () => {
    expect(pick({ runningRpm: 1780, catalogRpm: 1780, dutyKw: 13 }, ['API610'])).toBe(18.5);
  });
  it('sizes a slowed pump on torque, with a motor of the catalog speed', () => {
    expect(pick({ runningRpm: 890, catalogRpm: 1780, dutyKw: 13 })).toBe(30);
  });
});

describe('parseCompareRequest', () => {
  const pump = { pump_size_id: ID, speed_rpm: 1780, duty_power_kw: 12 };
  it('accepts a pump whose power is not known', () => {
    expect(parseCompareRequest({ pumps: [{ ...pump, duty_power_kw: null }] })).toEqual({ request: {
      pumps: [{ ...pump, duty_power_kw: null }], certifications: [], api610_material_class: null, temperature_c: null, vfd: false,
    } });
  });
  it('refuses more than three pumps, repeats and unknown values', () => {
    for (const body of [null, {}, { pumps: [] }, { pumps: [pump, pump] }, { pumps: Array(4).fill(pump) }, { pumps: [{ ...pump, pump_size_id: 'x' }] },
      { pumps: [{ ...pump, speed_rpm: 0 }] }, { pumps: [pump], certifications: ['NOPE'] }, { pumps: [pump], api610_material_class: 'Z-9' }, { pumps: [pump], temperature_c: 'hot' }]) {
      expect(parseCompareRequest(body)).toHaveProperty('error');
    }
  });
});
