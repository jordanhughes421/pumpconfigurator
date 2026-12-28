import { describe, expect, it } from 'vitest';
import {
  AOR_LIMITS_PCT, NEAR_RUNOUT_PCT_OF_CURVE, NEAR_SHUTOFF_PCT_OF_CURVE, NPSH_RATIO_LIMITS, POR_LIMITS_PCT,
  candidateFit, checkGuardrails, checkPump, fillMessage, ratioText, type CurveSet, type GuardrailInput, type GuardrailKey, type PumpCandidate,
} from '@magnum-opus/shared';
import { blocksOf, summarize, warningsOf } from './readiness.js';

const curve = (curve_type: string, points: [number, number][]) => ({
  curve_type, representation: 'points', data_points: points.map(([Q, value]) => ({ Q, value })), valid_q_min: points[0][0], valid_q_max: points[points.length - 1][0],
});
// Best efficiency at 100 m³/h, the curve ends at `end`, and the pump needs a flat 3 m of NPSH
const curves = (end = 150) => ({
  speed_rpm: 1750, impeller_diameter_mm: 300,
  HQ: curve('HQ', [[0, 62], [100, 50], [end, 36]]),
  EQ: curve('EQ', [[0, 1], [100, 80], [end, 65]]),
  PQ: curve('PQ', [[0, 8], [100, 17], [end, 21]]),
  NPSHR: curve('NPSHR', [[0, 3], [end, 3]]),
}) as unknown as CurveSet;
const flag = (key: GuardrailKey, over: Partial<GuardrailInput> = {}) =>
  checkGuardrails({ curves: curves(), dutyFlowM3h: 100, npshaM: 8, ...over }).find(g => g.key === key)!;
const near = 0.01;

describe('the limits', () => {
  it('are the ones engineering agreed', () => {
    expect(POR_LIMITS_PCT).toEqual({ min: 80, max: 110 });
    expect(AOR_LIMITS_PCT).toEqual({ min: 70, max: 120 });
    expect(NPSH_RATIO_LIMITS).toEqual({ red: 1.1, amber: 1.35 });
    expect([NEAR_SHUTOFF_PCT_OF_CURVE, NEAR_RUNOUT_PCT_OF_CURVE]).toEqual([20, 90]);
  });
});

describe('operating region', () => {
  // Best efficiency flow is 100, so the duty flow is the percentage
  it.each([
    [AOR_LIMITS_PCT.min - near, 'red'], [AOR_LIMITS_PCT.min, 'amber'], [POR_LIMITS_PCT.min - near, 'amber'], [POR_LIMITS_PCT.min, 'ok'], [100, 'ok'],
    [POR_LIMITS_PCT.max, 'ok'], [POR_LIMITS_PCT.max + near, 'amber'], [AOR_LIMITS_PCT.max, 'amber'], [AOR_LIMITS_PCT.max + near, 'red'],
  ])('%s%% of best efficiency flow is %s', (pct, level) => {
    expect(flag('region', { dutyFlowM3h: pct }).level).toBe(level);
  });
  it('never words a value past a limit as if it were on it', () => {
    expect(flag('region', { dutyFlowM3h: 69.99 }).message).toContain('69.9%');
    expect(flag('region', { dutyFlowM3h: 120.01 }).message).toContain('120.1%');
  });
});

describe('the ends of the curve', () => {
  it.each([[NEAR_SHUTOFF_PCT_OF_CURVE - near, 'red'], [NEAR_SHUTOFF_PCT_OF_CURVE, 'ok']])('%s%% of the curve from shutoff is %s', (pct, level) => {
    expect(flag('shutoff', { dutyFlowM3h: pct * 1.5 }).level).toBe(level);
  });
  it.each([[NEAR_RUNOUT_PCT_OF_CURVE, 'ok'], [NEAR_RUNOUT_PCT_OF_CURVE + near, 'amber']])('%s%% of the curve toward runout is %s', (pct, level) => {
    expect(flag('runout', { dutyFlowM3h: pct * 1.5 }).level).toBe(level);
  });
  it('flags runout on a short curve even in the preferred region', () => {
    const short = { curves: curves(112), dutyFlowM3h: 105 };
    expect(flag('region', short).level).toBe('ok');
    expect(flag('runout', short).level).toBe('amber');
  });
});

describe('NPSH margin ratio', () => {
  // 3.3 / 3 falls a hair under 1.1 in floating point, which must not turn it red
  it.each([[2.99, 'red'], [3, 'red'], [3.29, 'red'], [3.3, 'amber'], [4.04, 'amber'], [4.05, 'ok'], [0, 'red']])('%s m available for 3 m required is %s', (npshaM, level) => {
    expect(flag('npsh', { npshaM }).level).toBe(level);
  });
  it('says cavitation only when there is less than the pump needs', () => {
    expect(flag('npsh', { npshaM: 2.99 }).code).toBe('NPSH_SHORT');
    expect(flag('npsh', { npshaM: 3 }).code).toBe('NPSH_MARGIN_TOO_LOW');
  });
  it('asks for more when the suction energy is very high, and never for less', () => {
    expect(flag('npsh', { npshaM: 5.9, suggestedNpshRatio: 2 }).level).toBe('amber');
    expect(flag('npsh', { npshaM: 6, suggestedNpshRatio: 2 }).level).toBe('ok');
    expect(flag('npsh', { npshaM: 4, suggestedNpshRatio: 1.1 }).level).toBe('amber');
  });
  it('shows a ratio without rounding it up to a limit', () => {
    expect([1.0999, 1.1, 1.3499, 1.35].map(ratioText)).toEqual(['1.09', '1.10', '1.34', '1.35']);
  });
  it('can say its numbers in other units', () => {
    const g = flag('npsh', { npshaM: 3.6 });
    expect(fillMessage(g.template, g.values, v => `${(v.value * 3.28084).toFixed(1)} ft`)).toContain('11.8 ft available and 9.8 ft required');
  });
});

describe('missing data', () => {
  it('is not checked, never ok', () => {
    expect(flag('npsh', { npshaM: null }).level).toBe('not_checked');
    expect(flag('npsh', { curves: { ...curves(), NPSHR: curve('NPSHR', [[0, 0], [150, 0]]) } as unknown as CurveSet })).toMatchObject({ level: 'not_checked', code: 'NPSH_REQUIRED_NOT_ON_FILE', value: null });
    // The NPSH curve stops before the duty flow
    expect(flag('npsh', { curves: { ...curves(), NPSHR: curve('NPSHR', [[0, 3], [90, 3]]) } as unknown as CurveSet }).level).toBe('not_checked');
    expect(flag('region', { curves: { ...curves(), EQ: curve('EQ', [[0, 0], [150, 0]]) } as unknown as CurveSet }).level).toBe('not_checked');
    expect(checkGuardrails({ curves: null, dutyFlowM3h: 100, npshaM: 8 }).map(g => g.level)).toEqual(['not_checked', 'not_checked', 'not_checked', 'not_checked']);
  });
  it('judges a pump without curves on its catalog values, except the ends of the curve', () => {
    const rated = { flowM3h: 160, npshrM: 3 };
    expect(checkGuardrails({ curves: null, dutyFlowM3h: 100, npshaM: 3.2, rated }).map(g => [g.key, g.level])).toEqual([
      ['region', 'red'], ['shutoff', 'not_checked'], ['runout', 'not_checked'], ['npsh', 'red'],
    ]);
  });
});

describe('ready to quote', () => {
  const base = {
    curves: curves(), hiTypeCode: 'OH1', dutyFlowM3h: 100, dutyHeadM: 50, npshaM: 8 as number | null, fluidSg: 1, fluidTempC: 20,
    trimMm: 300, minTrimMm: 240, maxTrimMm: 330, speedRpm: 1750,
    size: { minFlowM3h: null, diameterMm: 300, speedRpm: 1750, ratedFlowM3h: 100, ratedNpshrM: 3 },
    model: { suctionSizeMm: null, maxTemperatureC: 120, maxPressureBar: 16, maxPowerKw: 55 },
    motor: { powerKw: 22, serviceFactor: 1.15, speedRpm: 1765, name: 'M' }, hasDrive: false, api610: false,
  };
  const check = (over: Partial<Parameters<typeof checkPump>[0]>) => summarize(checkPump({ ...base, ...over }));
  const codes = (r: { code: string }[]) => r.map(m => m.code);

  it('blocks on red and only warns on amber', () => {
    expect(codes(blocksOf(check({ npshaM: 3.2 })))).toEqual(['NPSH_MARGIN_TOO_LOW']);
    expect(codes(blocksOf(check({ dutyFlowM3h: 65, dutyHeadM: 54.2 })))).toEqual(['OUTSIDE_ALLOWABLE_REGION']);
    const amber = check({ npshaM: 3.6 });
    expect(blocksOf(amber)).toEqual([]);
    expect(codes(warningsOf(amber))).toEqual(['NPSH_MARGIN_LOW']);
  });
  it('warns when it could not check', () => {
    const r = check({ npshaM: null });
    expect([r.status, ...codes(warningsOf(r))]).toEqual(['warning', 'NPSH_NOT_CHECKED']);
    expect(codes(warningsOf(check({ curves: null, motor: null })))).toEqual(['NO_CURVES', 'NO_MOTOR']);
    expect(codes(warningsOf(check({ curves: null, size: { ...base.size, ratedFlowM3h: null, ratedNpshrM: null } })))).toEqual(['NO_CURVES', 'REGION_NOT_CHECKED', 'NPSH_REQUIRED_NOT_ON_FILE']);
  });
  it('moves the catalog values with the speed of a pump without curves', () => {
    // At 80 % speed the best flow is 80 and the duty of 100 is 125 % of it
    expect(codes(blocksOf(check({ curves: null, speedRpm: 1400, hasDrive: true })))).toEqual(['OUTSIDE_ALLOWABLE_REGION']);
  });
});

describe('search grouping', () => {
  const c = (npshaM: number, dutyFlowM3h = 100) => ({
    npshr_at_bep_m: 3, operating_region: 'POR', at_duty: null, guardrails: checkGuardrails({ curves: curves(), dutyFlowM3h, npshaM }),
  }) as unknown as PumpCandidate;
  it('recommends no pump with a red flag, and keeps one with an amber flag', () => {
    expect(candidateFit(c(8), 8)).toBe('good');
    expect(candidateFit(c(3.6), 3.6)).toBe('good');
    expect(candidateFit(c(3.3), 3.3)).toBe('good');
    expect(candidateFit(c(3.29), 3.29)).toBe('marginal');
    expect(candidateFit(c(8, 125), 8)).toBe('marginal');
    expect(candidateFit(c(2.9), 2.9)).toBe('npsh_short');
  });
});
