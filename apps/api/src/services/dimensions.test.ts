import { describe, expect, it } from 'vitest';
import {
  availableFormats, chooseFormat, defaultFormats, dimensionTemplate, firePumpPoints, formatsForType, parseFormats, parseLiquidDetails, type CurveSet,
} from '@magnum-opus/shared';
import { customKey, filledDimensions, mergeDimensions, parseCustomDimension, parseDimensionValue } from './dimensions.js';

describe('data sheet formats', () => {
  it('offers the fire pump format only to types that have fire pumps', () => {
    expect(formatsForType('BB1')).toContain('nfpa20');
    expect(formatsForType('BB3')).not.toContain('nfpa20');
    expect(formatsForType('VS1')).toContain('nfpa20');
    expect(formatsForType('VS6')).not.toContain('nfpa20');
  });
  it('leaves API 610 off by default where the standard needs approval', () => {
    expect(defaultFormats('OH1')).toEqual(['house', 'hi', 'nfpa20']);
    expect(defaultFormats('OH2')).toEqual(['house', 'hi', 'api610']);
    expect(formatsForType('OH1')).toContain('api610');
  });
  it('uses the stored choice, always with the standard format', () => {
    expect(availableFormats(null, 'OH2')).toEqual(['house', 'hi', 'api610']);
    expect(availableFormats(['api610'], 'OH2')).toEqual(['house', 'api610']);
    expect(availableFormats([], 'OH2')).toEqual(['house']);
    expect(availableFormats(['nfpa20'], 'BB3')).toEqual(['house']);
  });
  it('refuses unknown formats and formats that do not fit the type', () => {
    expect(parseFormats(['pdf'], 'OH1')).toHaveProperty('error');
    expect(parseFormats(['nfpa20'], 'BB3')).toHaveProperty('error');
    expect(parseFormats('hi', 'OH1')).toHaveProperty('error');
    expect(parseFormats(['nfpa20', 'hi'], 'OH1')).toEqual({ formats: ['house', 'hi', 'nfpa20'] });
  });
  it('opens in the saved format, then by certification, then standard', () => {
    const all = formatsForType('OH1');
    expect(chooseFormat('hi', all, ['NFPA20'])).toBe('hi');
    expect(chooseFormat(null, all, ['FM'])).toBe('nfpa20');
    expect(chooseFormat(null, all, ['API610'])).toBe('api610');
    expect(chooseFormat('nfpa20', ['house', 'hi'], [])).toBe('house');
    expect(chooseFormat(null, ['house', 'hi'], ['NFPA20'])).toBe('house');
  });
});

describe('dimensions', () => {
  it('has a starting list for every pump type, ending with the nozzle details', () => {
    for (const t of ['OH1', 'OH2', 'OH3', 'OH4', 'OH5', 'OH6', 'BB1', 'BB2', 'BB3', 'BB4', 'BB5', 'VS1', 'VS2', 'VS3', 'VS4', 'VS5', 'VS6', 'VS7']) {
      const rows = dimensionTemplate(t);
      expect(rows.length).toBeGreaterThan(5);
      expect(new Set(rows.map(r => r.key)).size).toBe(rows.length);
      expect(rows.at(-1)!.key).toBe('discharge_flange');
    }
    expect(dimensionTemplate('VS6').some(r => r.key === 'can_diameter')).toBe(true);
    expect(dimensionTemplate('VS1').some(r => r.key === 'can_diameter')).toBe(false);
  });
  it('fills the starting list with stored values and puts own rows last', () => {
    const rows = mergeDimensions(dimensionTemplate('OH1'), [
      { key: 'custom_drain', label: 'Drain height', kind: 'length', valueMm: 40, valueText: null, sortOrder: 2 },
      { key: 'cp', label: 'old label', kind: 'length', valueMm: 445, valueText: null, sortOrder: 0 },
      { key: 'suction_flange', label: 'x', kind: 'text', valueMm: null, valueText: 'Class 150 RF', sortOrder: 0 },
    ]);
    expect(rows[0]).toMatchObject({ key: 'cp', value_mm: 445, standard: true, label: 'Overall length of pump (CP)' });
    expect(rows.at(-1)).toMatchObject({ key: 'custom_drain', standard: false });
    expect(filledDimensions(rows).map(r => r.key)).toEqual(['cp', 'suction_flange', 'custom_drain']);
  });
  it('checks values by kind', () => {
    expect(parseDimensionValue('length', '445.126')).toEqual({ valueMm: 445.13, valueText: null });
    expect(parseDimensionValue('length', '')).toEqual({ valueMm: null, valueText: null });
    expect(parseDimensionValue('length', -1)).toHaveProperty('error');
    expect(parseDimensionValue('length', 'abc')).toHaveProperty('error');
    expect(parseDimensionValue('text', ' Class 150 RF ')).toEqual({ valueMm: null, valueText: 'Class 150 RF' });
    expect(parseDimensionValue('text', 5)).toHaveProperty('error');
  });
  it('names own rows without clashes', () => {
    expect(parseCustomDimension({ label: ' ' })).toHaveProperty('error');
    expect(parseCustomDimension({ label: 'Drain height', kind: 'text' })).toEqual({ label: 'Drain height', kind: 'text' });
    expect(customKey('Drain height', [])).toBe('custom_drain_height');
    expect(customKey('Drain height', ['custom_drain_height'])).toBe('custom_drain_height_2');
    expect(customKey('???', [])).toBe('custom_row');
  });
});

describe('firePumpPoints', () => {
  const poly = (curve_type: any, coefficients: number[], lo = 0, hi = 200) => ({ curve_type, representation: 'polynomial' as const, coefficients, valid_q_min: lo, valid_q_max: hi });
  // Head 60 m at shutoff falling to 50 m at 100 m3/h and 37.5 m at 150 m3/h; power rises then falls
  const curves: CurveSet = {
    speed_rpm: 1780, impeller_diameter_mm: 250,
    HQ: poly('HQ', [60, 0, -0.001]),
    EQ: poly('EQ', [0, 1.4, -0.007]),
    PQ: poly('PQ', [10, 0.2, -0.0008]),
    NPSHR: poly('NPSHR', [2, 0.01]),
  };
  it('reads churn, the 150 % point and the largest power', () => {
    const p = firePumpPoints(curves, 100);
    expect(p.rated_head_m).toBe(50);
    expect(p.churn_head_m).toBe(60);
    expect(p.churn_pct).toBe(120);
    expect(p.overload_flow_m3h).toBe(150);
    expect(p.overload_head_m).toBe(37.5);
    expect(p.overload_pct).toBe(75);
    expect(p.max_power_kw).toBe(22.5);
    expect(p.max_power_flow_m3h).toBe(125);
    expect(p.checks.map(c => c.ok)).toEqual([true, true]);
  });
  it('fails a curve that is too steep or droops too far', () => {
    const steep = { ...curves, HQ: poly('HQ', [80, 0, -0.003]) };
    const p = firePumpPoints(steep, 100);
    expect(p.churn_pct).toBe(160);
    expect(p.overload_pct).toBe(25);
    expect(p.checks.map(c => c.ok)).toEqual([false, false]);
  });
  it('says so when the curve does not cover a point', () => {
    const short = { ...curves, HQ: poly('HQ', [60, 0, -0.001], 30, 140) };
    const p = firePumpPoints(short, 100);
    expect(p.churn_head_m).toBeNull();
    expect(p.overload_head_m).toBeNull();
    expect(p.checks.map(c => c.ok)).toEqual([null, null]);
  });
});

describe('parseLiquidDetails', () => {
  it('returns only the fields given', () => {
    expect(parseLiquidDetails({ tag_number: 'P-1' })).toEqual({ data: {} });
    expect(parseLiquidDetails({ fluid_name: ' Sea water ', fluid_viscosity_cst: '1.2', suction_pressure_bar: -0.4 }))
      .toEqual({ data: { fluidName: 'Sea water', fluidViscosityCst: 1.2, suctionPressureBar: -0.4 } });
  });
  it('clears with null or empty', () => {
    expect(parseLiquidDetails({ fluid_name: '', vapor_pressure_bar: null, fluid_temp_c: '' }))
      .toEqual({ data: { fluidName: null, vaporPressureBar: null, fluidTempC: null } });
  });
  it('refuses values that cannot be', () => {
    expect(parseLiquidDetails({ fluid_sg: 0 })).toHaveProperty('error');
    expect(parseLiquidDetails({ fluid_sg: null })).toHaveProperty('error');
    expect(parseLiquidDetails({ fluid_viscosity_cst: 0 })).toHaveProperty('error');
    expect(parseLiquidDetails({ vapor_pressure_bar: -1 })).toHaveProperty('error');
    expect(parseLiquidDetails({ suction_pressure_bar: -2 })).toHaveProperty('error');
    expect(parseLiquidDetails({ fluid_temp_c: 'hot' })).toHaveProperty('error');
    expect(parseLiquidDetails({ fluid_name: 5 })).toHaveProperty('error');
  });
});
