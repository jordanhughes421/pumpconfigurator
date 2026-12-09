// Unit tests for the selection rules (no database needed): how a pump is evaluated
// at the duty point and how candidates are scored and ranked.
import { describe, expect, it } from 'vitest';
import type { CandidateDutyPerformance } from '@magnum-opus/shared';
import { scaleCurveBySpeed, evaluateCurve } from '@magnum-opus/shared';
import { evaluateDutyOnCurves, scoreCandidate, speedForDuty, speedMatches, speedRange, usableSpeeds } from './selectionEngine.js';
import { REF } from './curveFixture.js';

const RATED = { rated_flow_m3h: 100, rated_head_m: 35, rated_efficiency_pct: 80, rated_npshr_m: 4 };
const duty = (flow_m3h: number, head_m: number, npsha_m = 10) => ({ flow_m3h, head_m, npsha_m });
const points = (r: { breakdown: { label: string; points: number }[] }, label: RegExp) =>
  r.breakdown.find(b => label.test(b.label))?.points;

describe('evaluateDutyOnCurves', () => {
  it('trims for the duty head and reports performance at the duty flow', () => {
    const r = evaluateDutyOnCurves(REF, duty(90, 28), 200, 250)!;
    expect(r.trim_mm).toBeLessThan(250);
    expect(r.head_m).toBeLessThanOrEqual(28);
    expect(r.head_m).toBeGreaterThanOrEqual(28 * 0.97);
    expect(r.meets_head).toBe(true);
    expect(r.operating_region).toBe('POR');
    expect(r.npsh_margin_m).toBeCloseTo(10 - r.npshr_m, 2);
    expect(r.bep_flow_m3h).toBeCloseTo(100 * (r.trim_mm / 250), 1);
  });
  it('accepts a head up to 3% under duty and flags anything lower', () => {
    // Full diameter gives 35 m at 100 m3/h
    expect(evaluateDutyOnCurves(REF, duty(100, 36), 200, 250)).toMatchObject({ trim_mm: 250, head_m: 35, meets_head: true });
    expect(evaluateDutyOnCurves(REF, duty(100, 37), 200, 250)).toMatchObject({ trim_mm: 250, meets_head: false });
  });
  it('returns null when the duty flow is off the curve or the curve is not a polynomial', () => {
    expect(evaluateDutyOnCurves(REF, duty(300, 20), 200, 250)).toBeNull();
    expect(evaluateDutyOnCurves({ ...REF, HQ: { ...REF.HQ, representation: 'spline' } }, duty(100, 35), 200, 250)).toBeNull();
  });
});

describe('scoreCandidate', () => {
  const atDuty = (over: Partial<CandidateDutyPerformance> = {}): CandidateDutyPerformance => ({
    trim_mm: 250, head_m: 35, efficiency_pct: 80, power_kw: 15, npshr_m: 4, npsh_margin_m: 6,
    pct_of_bep: 100, bep_flow_m3h: 100, operating_region: 'POR', meets_head: true, ...over,
  });

  it('scores a pump at BEP with close head: base, region, efficiency and head bonus', () => {
    const r = scoreCandidate(duty(100, 35), RATED, atDuty());
    expect(r.breakdown.map(b => b.points)).toEqual([100, 20, 40, 10]);
    expect(r).toMatchObject({ score: 170, pct_of_bep: 100, operating_region: 'POR' });
  });
  it('the score is always the sum of its breakdown', () => {
    const r = scoreCandidate(duty(100, 30, 4.5), RATED, atDuty({ efficiency_pct: 71.37, npsh_margin_m: 0.5, meets_head: false }));
    expect(r.score).toBeCloseTo(r.breakdown.reduce((s, b) => s + b.points, 0), 2);
  });
  it('rewards the preferred region over allowable, and penalises outside', () => {
    const por = scoreCandidate(duty(100, 35), RATED, atDuty());
    const aor = scoreCandidate(duty(100, 35), RATED, atDuty({ pct_of_bep: 75, operating_region: 'AOR' }));
    const out = scoreCandidate(duty(100, 35), RATED, atDuty({ pct_of_bep: 50, operating_region: 'outside' }));
    expect(por.score - aor.score).toBe(15);
    expect(aor.score - out.score).toBe(35);
    expect(points(out, /outside allowable/)).toBe(-30);
  });
  it('gives half a point per percent of efficiency at duty', () => {
    const a = scoreCandidate(duty(100, 35), RATED, atDuty({ efficiency_pct: 80 }));
    const b = scoreCandidate(duty(100, 35), RATED, atDuty({ efficiency_pct: 70 }));
    expect(a.score - b.score).toBe(5);
    expect(a.breakdown[2].label).toMatch(/80\.0% at duty/);
  });
  it('prefers a rated head close above the duty head', () => {
    expect(points(scoreCandidate(duty(100, 35), RATED, atDuty()), /within 10%/)).toBe(10);
    expect(points(scoreCandidate(duty(100, 30), RATED, atDuty()), /within 20%/)).toBe(5);
    const far = scoreCandidate(duty(100, 25), RATED, atDuty());
    expect(far.breakdown.some(b => /Rated head/.test(b.label))).toBe(false);
    const under = scoreCandidate(duty(100, 36), RATED, atDuty());
    expect(under.breakdown.some(b => /Rated head/.test(b.label))).toBe(false);
  });
  it('penalises an NPSH margin under 1 m and a pump that cannot reach the head', () => {
    expect(points(scoreCandidate(duty(100, 35), RATED, atDuty({ npsh_margin_m: 0.99 })), /NPSH margin/)).toBe(-20);
    expect(points(scoreCandidate(duty(100, 35), RATED, atDuty({ npsh_margin_m: 1 })), /NPSH margin/)).toBeUndefined();
    expect(points(scoreCandidate(duty(100, 35), RATED, atDuty({ meets_head: false })), /Cannot reach duty head/)).toBe(-30);
  });
  it('falls back to rated values when the size has no curves', () => {
    const r = scoreCandidate(duty(75, 35, 4.5), RATED, null);
    expect(r).toMatchObject({ pct_of_bep: 75, operating_region: 'AOR' });
    expect(r.breakdown[2].label).toMatch(/\(rated\)/);
    expect(points(r, /NPSH margin/)).toBe(-20); // 4.5 available against 4 required
    expect(r.score).toBe(100 + 5 + 40 + 10 - 20);
  });
  it('ranks a well matched pump above a poorly matched one end to end', () => {
    const good = duty(95, 31);
    const poor = duty(60, 44);
    const score = (d: ReturnType<typeof duty>) => scoreCandidate(d, RATED, evaluateDutyOnCurves(REF, d, 200, 250)).score;
    expect(score(good)).toBeGreaterThan(score(poor));
  });
});

describe('evaluateDutyOnCurves on a viscous liquid', () => {
  it('trims for the corrected curve, reports liquid values and keeps the water values', () => {
    const water = evaluateDutyOnCurves(REF, duty(90, 28), 200, 250)!;
    const oil = evaluateDutyOnCurves({ ...REF }, { ...duty(90, 28), fluid_sg: 0.9 }, 200, 250, { viscosityCst: 150 })!;
    expect(water.viscous).toBeNull();
    expect(oil.viscous!.status).toBe('applied');
    expect(oil.trim_mm).toBeGreaterThan(water.trim_mm);
    expect(oil.head_m).toBeGreaterThanOrEqual(28 * 0.97);
    expect(oil.efficiency_pct).toBeLessThan(oil.viscous!.water_efficiency_pct);
    expect(oil.power_kw).toBeGreaterThan(0);
  });
});

describe('search by speed', () => {
  it('a nominal speed covers pumps rated up to 5% under it, and none above', () => {
    expect(speedMatches(1750, 1800)).toBe(true);
    expect(speedMatches(1780, 1800)).toBe(true);
    expect(speedMatches(1800, 1800)).toBe(true);
    expect(speedMatches(3550, 1800)).toBe(false);
    expect(speedMatches(1450, 1800)).toBe(false);
    expect(speedMatches(1780, 1750)).toBe(false);
  });

  it('a speed range applies only with a drive and both ends given', () => {
    expect(speedRange({ vfd: true, speed_min_rpm: 900, speed_max_rpm: 1800 })).toEqual({ min: 900, max: 1800 });
    expect(speedRange({ vfd: true, speed_min_rpm: 1800, speed_max_rpm: 900 })).toEqual({ min: 900, max: 1800 });
    expect(speedRange({ vfd: false, speed_min_rpm: 900, speed_max_rpm: 1800 })).toBeNull();
    expect(speedRange({ vfd: true, speed_max_rpm: 1800 })).toBeNull();
  });

  it('a pump never runs above its catalog speed, and is left out when the range is above it', () => {
    expect(usableSpeeds(1750, { min: 900, max: 1800 })).toEqual({ low: 900, top: 1750 });
    expect(usableSpeeds(3550, { min: 900, max: 1800 })).toEqual({ low: 900, top: 1800 });
    expect(usableSpeeds(1180, { min: 1500, max: 1800 })).toBeNull();
  });

  it('finds the speed at which the pump passes through the duty point', () => {
    const q = (REF.HQ.valid_q_min + REF.HQ.valid_q_max) / 2;
    const fullHead = evaluateCurve(REF.HQ, q);
    const d = { flow_m3h: q * 0.8, head_m: fullHead * 0.6 };
    const rpm = speedForDuty(REF, d, REF.speed_rpm * 0.5, REF.speed_rpm);
    expect(rpm).toBeLessThan(REF.speed_rpm);
    expect(rpm).toBeGreaterThan(REF.speed_rpm * 0.5);
    expect(evaluateCurve(scaleCurveBySpeed(REF, rpm).HQ, d.flow_m3h)).toBeCloseTo(d.head_m, 0);
  });

  it('runs at the top speed when short of head, and at the lowest when there is head to spare', () => {
    const q = (REF.HQ.valid_q_min + REF.HQ.valid_q_max) / 2;
    const fullHead = evaluateCurve(REF.HQ, q);
    expect(speedForDuty(REF, { flow_m3h: q, head_m: fullHead * 1.5 }, 900, REF.speed_rpm)).toBe(REF.speed_rpm);
    const low = REF.speed_rpm * 0.9;
    expect(speedForDuty(REF, { flow_m3h: q * 0.5, head_m: fullHead * 0.3 }, low, REF.speed_rpm)).toBe(low);
  });
});
