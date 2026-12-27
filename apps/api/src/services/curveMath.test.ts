// Unit tests for the shared curve math (packages/shared): curve evaluation, affinity
// laws, operating point solver, BEP and trim. The same code runs in the browser for
// the sliders, so a regression here shows up on every chart and in the selection.
import { describe, expect, it, vi } from 'vitest';
import type { CurveCoefficients, CurveSet } from '@magnum-opus/shared';
import {
  evaluatePolynomial, evaluateSpline, linearInterpolate, evaluateCurve, precomputeCurve, evaluateCurveSet,
  scalePolynomialCurve, scaleCurveBySpeed, scaleCurveByTrim,
  findOperatingPoint, computeFullOperatingPoint, classifyOperatingRegion, findBepFlow, evaluatePerformanceAtFlow,
  findTrimForDuty,
} from '@magnum-opus/shared';

import { poly, REF } from './curveFixture.js';

describe('evaluatePolynomial', () => {
  it('evaluates lowest order first', () => {
    expect(evaluatePolynomial([1, 2, 3], 2)).toBe(17);
    expect(evaluatePolynomial([50, 0, -0.0015], 100)).toBeCloseTo(35, 9);
  });
  it('is zero for no coefficients and constant for one', () => {
    expect(evaluatePolynomial([], 5)).toBe(0);
    expect(evaluatePolynomial([7], 5)).toBe(7);
  });
});

describe('evaluateSpline', () => {
  const xs = [0, 25, 50, 75, 100];
  it('passes through its knots', () => {
    const ys = [50, 48, 44, 37, 28];
    xs.forEach((x, i) => expect(evaluateSpline(xs, ys, x)).toBeCloseTo(ys[i], 9));
  });
  it('reproduces a straight line between knots', () => {
    const ys = xs.map(x => 10 + 0.5 * x);
    expect(evaluateSpline(xs, ys, 37.5)).toBeCloseTo(28.75, 9);
    expect(evaluateSpline(xs, ys, 90)).toBeCloseTo(55, 9);
  });
  it('stays between neighbouring knots on a smooth falling curve', () => {
    const ys = [50, 48, 44, 37, 28];
    const v = evaluateSpline(xs, ys, 60);
    expect(v).toBeLessThan(44);
    expect(v).toBeGreaterThan(37);
  });
  it('clamps outside the knots and handles one or two knots', () => {
    expect(evaluateSpline(xs, [5, 4, 3, 2, 1], -10)).toBe(5);
    expect(evaluateSpline(xs, [5, 4, 3, 2, 1], 500)).toBe(1);
    expect(evaluateSpline([0, 10], [0, 20], 5)).toBeCloseTo(10, 9);
    expect(evaluateSpline([3], [9], 100)).toBe(9);
  });
});

describe('linearInterpolate', () => {
  const pts = [{ Q: 0, value: 10 }, { Q: 10, value: 20 }, { Q: 30, value: 0 }];
  it('interpolates between points and returns exact points', () => {
    expect(linearInterpolate(pts, 5)).toBeCloseTo(15, 9);
    expect(linearInterpolate(pts, 10)).toBeCloseTo(20, 9);
    expect(linearInterpolate(pts, 20)).toBeCloseTo(10, 9);
  });
  it('clamps to the end points', () => {
    expect(linearInterpolate(pts, -1)).toBe(10);
    expect(linearInterpolate(pts, 99)).toBe(0);
  });
  it('handles empty and single-point data', () => {
    expect(linearInterpolate([], 1)).toBeNaN();
    expect(linearInterpolate([{ Q: 1, value: 4 }], 9)).toBe(4);
  });
});

describe('evaluateCurve', () => {
  it('returns NaN outside the valid flow range', () => {
    expect(evaluateCurve(REF.HQ, -1)).toBeNaN();
    expect(evaluateCurve(REF.HQ, 141)).toBeNaN();
    expect(evaluateCurve(REF.HQ, 140)).toBeCloseTo(20.6, 9);
  });
  it('dispatches on the representation', () => {
    const spline: CurveCoefficients = { curve_type: 'HQ', representation: 'spline', knots_x: [0, 50, 100], knots_y: [10, 20, 30], valid_q_min: 0, valid_q_max: 100 };
    const points: CurveCoefficients = { curve_type: 'HQ', representation: 'points', data_points: [{ Q: 0, value: 4 }, { Q: 100, value: 8 }], valid_q_min: 0, valid_q_max: 100 };
    expect(evaluateCurve(spline, 25)).toBeCloseTo(15, 9);
    expect(evaluateCurve(points, 25)).toBeCloseTo(5, 9);
    expect(() => evaluateCurve({ ...points, representation: 'bezier' as never }, 1)).toThrow(/Unknown curve representation/);
  });
  it('evaluates all four curves at once', () => {
    expect(evaluateCurveSet(REF, 100)).toEqual({ head: 35, efficiency: 80, power: 15, npshr: 4 });
  });
});

describe('precomputeCurve', () => {
  it('samples the whole valid range at the given resolution', () => {
    const arr = precomputeCurve(REF.HQ, 10);
    expect(arr).toBeInstanceOf(Float64Array);
    expect(arr.length).toBe(15);
    expect(arr[0]).toBe(50);
    expect(arr[10]).toBeCloseTo(35, 9);
    expect(arr[14]).toBeCloseTo(20.6, 9);
  });
  it('evaluates a full curve set well inside one frame', () => {
    const start = performance.now();
    for (const c of [REF.HQ, REF.EQ, REF.PQ, REF.NPSHR]) precomputeCurve(c, 0.25);
    expect(performance.now() - start).toBeLessThan(16);
  });
});

describe('affinity laws', () => {
  it('scales a polynomial along both axes', () => {
    const scaled = scalePolynomialCurve(REF.HQ, 2, 4);
    expect(scaled.valid_q_max).toBe(280);
    // H_new(Q) = 4 * H(Q / 2)
    expect(evaluateCurve(scaled, 200)).toBeCloseTo(4 * 35, 9);
  });
  it('refuses to scale a curve that is not a polynomial', () => {
    expect(() => scalePolynomialCurve({ ...REF.HQ, representation: 'spline' }, 1, 1)).toThrow(/polynomial/);
  });
  it('speed: flow with N, head with N squared, power with N cubed, efficiency unchanged', () => {
    const half = scaleCurveBySpeed(REF, 875);
    expect(half.speed_rpm).toBe(875);
    expect(half.impeller_diameter_mm).toBe(250);
    const at = evaluateCurveSet(half, 50); // homologous to 100 m3/h at full speed
    expect(at.head).toBeCloseTo(35 / 4, 9);
    expect(at.power).toBeCloseTo(15 / 8, 9);
    expect(at.efficiency).toBeCloseTo(80, 9);
    expect(at.npshr).toBeCloseTo(4 / 4, 9);
    expect(half.HQ.valid_q_max).toBe(70);
  });
  it('speed: scaling there and back returns the original curves', () => {
    const back = scaleCurveBySpeed(scaleCurveBySpeed(REF, 1450), 1750);
    for (const q of [0, 40, 100, 140]) {
      const a = evaluateCurveSet(REF, q);
      const b = evaluateCurveSet(back, Math.min(q, back.HQ.valid_q_max));
      expect(b.head).toBeCloseTo(a.head, 6);
      expect(b.power).toBeCloseTo(a.power, 6);
    }
  });
  it('trim: head with D squared, efficiency drops slightly, power consistent with both', () => {
    const trimmed = scaleCurveByTrim(REF, 225); // ratio 0.9
    expect(trimmed.impeller_diameter_mm).toBe(225);
    const at = evaluateCurveSet(trimmed, 90);
    expect(at.head).toBeCloseTo(35 * 0.81, 9);
    expect(at.efficiency).toBeCloseTo(80 * Math.pow(0.9, 0.1), 9);
    expect(at.efficiency).toBeLessThan(80);
    // P = rho g Q H / eta: D cubed from flow and head, over the efficiency correction
    expect(at.power).toBeCloseTo((15 * 0.729) / Math.pow(0.9, 0.1), 9);
    const ref = evaluateCurveSet(REF, 100);
    expect(at.power / ref.power).toBeCloseTo((0.9 * 0.81) / (at.efficiency / ref.efficiency), 9);
  });
  it('trim: NPSH required does not fall with the outside diameter', () => {
    // The eye sets NPSHR; a trimmed impeller needs the same NPSH at the same flow.
    const trimmed = scaleCurveByTrim(REF, 200); // ratio 0.8
    for (const q of [20, 60, 100]) {
      expect(evaluateCurve(trimmed.NPSHR, q)).toBeCloseTo(evaluateCurve(REF.NPSHR, q), 9);
    }
    expect(trimmed.NPSHR.valid_q_max).toBeCloseTo(trimmed.HQ.valid_q_max, 9);
  });
  it('trim: warns below an 80% trim ratio and not above it', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    scaleCurveByTrim(REF, 210);
    expect(warn).not.toHaveBeenCalled();
    scaleCurveByTrim(REF, 190);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});

describe('findOperatingPoint', () => {
  it('finds where the pump curve crosses the system curve', () => {
    // 50 - 0.0015 Q^2 = 10 + 0.0025 Q^2  ->  Q = 100, H = 35
    const op = findOperatingPoint(REF.HQ, 10, 0.0025, 0, 140);
    expect(op).not.toBeNull();
    expect(op!.Q).toBeCloseTo(100, 1);
    expect(op!.H).toBeCloseTo(35, 1);
  });
  it('returns null when the curves do not cross', () => {
    expect(findOperatingPoint(REF.HQ, 60, 0.001, 0, 140)).toBeNull(); // static head above shut-off
    expect(findOperatingPoint(REF.HQ, 0, 0.0001, 0, 140)).toBeNull(); // system curve below the pump everywhere
  });
  it('works on spline and point curves', () => {
    const points: CurveCoefficients = { curve_type: 'HQ', representation: 'points', data_points: [{ Q: 0, value: 50 }, { Q: 100, value: 30 }], valid_q_min: 0, valid_q_max: 100 };
    const op = findOperatingPoint(points, 40, 0, 0, 100);
    expect(op!.Q).toBeCloseTo(50, 1);
  });
});

describe('computeFullOperatingPoint', () => {
  it('reports every value at the intersection, rounded to two decimals', () => {
    const op = computeFullOperatingPoint(REF, 10, 0.0025, 100);
    expect(op).toMatchObject({ operating_region: 'POR' });
    expect(op!.flow_m3h).toBeCloseTo(100, 1);
    expect(op!.head_m).toBeCloseTo(35, 1);
    expect(op!.efficiency_pct).toBeCloseTo(80, 1);
    expect(op!.power_kw).toBeCloseTo(15, 1);
    expect(op!.npshr_m).toBeCloseTo(4, 1);
    expect(op!.pct_of_bep).toBeCloseTo(100, 1);
  });
  it('estimates BEP from the curve range when none is given', () => {
    const op = computeFullOperatingPoint(REF, 10, 0.0025);
    expect(op!.pct_of_bep).toBeCloseTo(100, 0); // 140 / 1.4 = 100
  });
  it('returns null when there is no intersection', () => {
    expect(computeFullOperatingPoint(REF, 80, 0)).toBeNull();
  });
});

describe('classifyOperatingRegion', () => {
  it('uses 80 to 110% for preferred and 70 to 120% for allowable', () => {
    expect([80, 100, 110].map(classifyOperatingRegion)).toEqual(['POR', 'POR', 'POR']);
    expect([70, 79.99, 110.01, 120].map(classifyOperatingRegion)).toEqual(['AOR', 'AOR', 'AOR', 'AOR']);
    expect([69.99, 120.01, 0].map(classifyOperatingRegion)).toEqual(['outside', 'outside', 'outside']);
  });
});

describe('findBepFlow', () => {
  it('finds the peak of the efficiency curve', () => {
    expect(findBepFlow(REF)).toBeCloseTo(100, 3);
  });
  it('moves with speed and trim', () => {
    expect(findBepFlow(scaleCurveBySpeed(REF, 875))).toBeCloseTo(50, 3);
    expect(findBepFlow(scaleCurveByTrim(REF, 225))).toBeCloseTo(90, 3);
  });
  it('returns the end of the range for a curve that only rises, and null for an empty range', () => {
    expect(findBepFlow({ ...REF, EQ: poly('EQ', [10, 0.5], 100) })).toBeCloseTo(100, 3);
    expect(findBepFlow({ ...REF, EQ: { ...REF.EQ, valid_q_max: 0 } })).toBeNull();
  });
});

describe('evaluatePerformanceAtFlow', () => {
  it('evaluates the pump on its own curve and places the flow against BEP', () => {
    expect(evaluatePerformanceAtFlow(REF, 100)).toEqual({
      flow_m3h: 100, head_m: 35, efficiency_pct: 80, power_kw: 15, npshr_m: 4, pct_of_bep: 100, operating_region: 'POR',
    });
    expect(evaluatePerformanceAtFlow(REF, 75)).toMatchObject({ pct_of_bep: 75, operating_region: 'AOR' });
    expect(evaluatePerformanceAtFlow(REF, 50, 100)).toMatchObject({ pct_of_bep: 50, operating_region: 'outside' });
  });
  it('returns null for a flow off the curve', () => {
    expect(evaluatePerformanceAtFlow(REF, 200)).toBeNull();
  });
});

describe('findTrimForDuty', () => {
  const headAt = (d: number, q: number) => evaluatePolynomial(scaleCurveByTrim(REF, d).HQ.coefficients!, q);

  it('trims so the head at duty flow is 0 to 3% over the duty head', () => {
    const trim = findTrimForDuty(REF, 90, 28, 200, 250);
    expect(Number.isInteger(trim)).toBe(true);
    expect(trim).toBeLessThan(250);
    const h = headAt(trim, 90);
    expect(h).toBeGreaterThanOrEqual(28);
    expect(h).toBeLessThanOrEqual(28 * 1.03);
    // One millimetre less would fall short of the duty head
    expect(headAt(trim - 1, 90)).toBeLessThan(28);
  });
  it('never lands below the duty head or more than 3% over it when the trim range allows', () => {
    for (const [q, h] of [[60, 30], [80, 33], [95, 27], [100, 34.9], [110, 24]]) {
      const at = headAt(findTrimForDuty(REF, q, h, 200, 250), q);
      expect(at).toBeGreaterThanOrEqual(h);
      expect(at).toBeLessThanOrEqual(h * 1.03);
    }
  });
  it('goes to a tenth of a millimetre on an impeller too small for whole ones', () => {
    const tiny = { ...REF, impeller_diameter_mm: 50 };
    const trim = findTrimForDuty(tiny, 90, 28, 40, 50);
    const at = evaluatePolynomial(scaleCurveByTrim(tiny, trim).HQ.coefficients!, 90);
    expect(at).toBeGreaterThanOrEqual(28);
    expect(at).toBeLessThanOrEqual(28 * 1.03);
  });
  it('keeps the full diameter when it already falls short of the duty head', () => {
    expect(findTrimForDuty(REF, 100, 40, 200, 250)).toBe(250);
    expect(findTrimForDuty(REF, 100, 35, 200, 250)).toBe(250);
  });
  it('returns the minimum diameter when even that overshoots', () => {
    expect(findTrimForDuty(REF, 50, 10, 200, 250)).toBe(200);
  });
  it('still finds a trim when the duty flow is past the trimmed curve range', () => {
    // At 215 mm the valid range ends at 120.4 m3/h; the polynomial is used directly
    const trim = findTrimForDuty(REF, 125, 13, 200, 250);
    expect(trim).toBeGreaterThanOrEqual(200);
    expect(trim).toBeLessThan(250);
    expect(headAt(trim, 125)).toBeGreaterThanOrEqual(13);
  });
});
