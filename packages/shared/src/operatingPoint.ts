import type { CurveCoefficients, CurveSet, OperatingPoint } from './types.js';
import { evaluateCurve, evaluateCurveSet } from './curveEngine.js';

/**
 * Brent's method: find Q where pumpHead(Q) = systemHead(Q).
 * System curve: H_system(Q) = h_static + k_friction * Q²
 * Returns null if no intersection exists.
 */
export function findOperatingPoint(
  pumpHQ: CurveCoefficients,
  systemH_static: number,
  systemK: number,
  Q_min: number,
  Q_max: number,
  tolerance: number = 0.01
): { Q: number; H: number } | null {
  const f = (Q: number) =>
    evaluateCurve(pumpHQ, Q) - (systemH_static + systemK * Q * Q);

  let a = Q_min, b = Q_max;
  let fa = f(a), fb = f(b);
  if (fa * fb > 0) return null; // No intersection

  let c = a, fc = fa, d = b - a, e = d;

  for (let iter = 0; iter < 100; iter++) {
    if (fb * fc > 0) { c = a; fc = fa; d = b - a; e = d; }
    if (Math.abs(fc) < Math.abs(fb)) {
      a = b; b = c; c = a;
      fa = fb; fb = fc; fc = fa;
    }
    const tol = 2 * Number.EPSILON * Math.abs(b) + tolerance;
    const m = 0.5 * (c - b);
    if (Math.abs(m) <= tol || fb === 0) {
      return { Q: b, H: evaluateCurve(pumpHQ, b) };
    }
    if (Math.abs(e) >= tol && Math.abs(fa) > Math.abs(fb)) {
      const s_val = fb / fa;
      let p: number, q: number;
      if (a === c) {
        p = 2 * m * s_val;
        q = 1 - s_val;
      } else {
        const q_val = fa / fc;
        const r = fb / fc;
        p = s_val * (2 * m * q_val * (q_val - r) - (b - a) * (r - 1));
        q = (q_val - 1) * (r - 1) * (s_val - 1);
      }
      if (p > 0) q = -q; else p = -p;
      if (2 * p < Math.min(3 * m * q - Math.abs(tol * q), Math.abs(e * q))) {
        e = d; d = p / q;
      } else {
        d = m; e = m;
      }
    } else {
      d = m; e = m;
    }
    a = b; fa = fb;
    b += Math.abs(d) > tol ? d : (m > 0 ? tol : -tol);
    fb = f(b);
  }
  return { Q: b, H: evaluateCurve(pumpHQ, b) };
}

/**
 * Compute a full operating point by solving the pump/system curve intersection
 * and evaluating all four curves at the solution flow.
 */
export function computeFullOperatingPoint(
  curveSet: CurveSet,
  systemH_static: number,
  systemK: number,
  ratedFlow?: number
): OperatingPoint | null {
  const qMin = curveSet.HQ.valid_q_min;
  const qMax = curveSet.HQ.valid_q_max;

  const intersection = findOperatingPoint(
    curveSet.HQ,
    systemH_static,
    systemK,
    qMin,
    qMax
  );

  if (!intersection) return null;

  const Q = intersection.Q;
  const values = evaluateCurveSet(curveSet, Q);

  // Callers that know the BEP flow (see findBepFlow) should pass it; the
  // fallback keeps the historical estimate from the valid range.
  const refFlow = ratedFlow ?? qMax / 1.4;
  const pctOfBep = (Q / refFlow) * 100;
  const operatingRegion = classifyOperatingRegion(pctOfBep);

  return {
    flow_m3h: Math.round(Q * 100) / 100,
    head_m: Math.round(intersection.H * 100) / 100,
    efficiency_pct: Math.round(values.efficiency * 100) / 100,
    power_kw: Math.round(values.power * 100) / 100,
    npshr_m: Math.round(values.npshr * 100) / 100,
    pct_of_bep: Math.round(pctOfBep * 100) / 100,
    operating_region: operatingRegion,
  };
}

/** Preferred / allowable operating region limits, as a percent of BEP flow. */
export const POR_LIMITS_PCT = { min: 80, max: 110 } as const;
export const AOR_LIMITS_PCT = { min: 70, max: 120 } as const;

export function classifyOperatingRegion(pct: number): 'POR' | 'AOR' | 'outside' {
  // Without the floating point dust: a duty exactly on a limit is inside it
  const pctOfBep = Math.round(pct * 1e6) / 1e6;
  if (pctOfBep >= POR_LIMITS_PCT.min && pctOfBep <= POR_LIMITS_PCT.max) return 'POR';
  if (pctOfBep >= AOR_LIMITS_PCT.min && pctOfBep <= AOR_LIMITS_PCT.max) return 'AOR';
  return 'outside';
}

/**
 * Find the best efficiency point flow: the flow at which the efficiency curve
 * peaks within its valid range. Coarse scan followed by golden-section
 * refinement, so it works for polynomial, spline and point curves alike.
 * Returns null when the efficiency curve cannot be evaluated.
 */
export function findBepFlow(curveSet: CurveSet): number | null {
  const eq = curveSet.EQ;
  const qMin = eq.valid_q_min;
  const qMax = eq.valid_q_max;
  if (!(qMax > qMin)) return null;

  const steps = 100;
  const dq = (qMax - qMin) / steps;
  let bestI = -1;
  let bestE = -Infinity;
  for (let i = 0; i <= steps; i++) {
    const e = evaluateCurve(eq, qMin + i * dq);
    if (!isNaN(e) && e > bestE) { bestE = e; bestI = i; }
  }
  if (bestI < 0) return null;

  let a = qMin + Math.max(bestI - 1, 0) * dq;
  let b = qMin + Math.min(bestI + 1, steps) * dq;
  const phi = (Math.sqrt(5) - 1) / 2;
  for (let i = 0; i < 40; i++) {
    const c = b - phi * (b - a);
    const d = a + phi * (b - a);
    if (evaluateCurve(eq, c) > evaluateCurve(eq, d)) b = d; else a = c;
  }
  return (a + b) / 2;
}

/**
 * Evaluate pump performance at a given flow on the pump's own curve (no system
 * curve needed). Returns null when the flow is outside the curve's valid range.
 */
export function evaluatePerformanceAtFlow(
  curveSet: CurveSet,
  flow: number,
  bepFlow?: number | null
): OperatingPoint | null {
  const values = evaluateCurveSet(curveSet, flow);
  if (isNaN(values.head)) return null;

  const refFlow = bepFlow ?? findBepFlow(curveSet) ?? curveSet.HQ.valid_q_max / 1.4;
  const pctOfBep = (flow / refFlow) * 100;
  const r2 = (v: number) => Math.round(v * 100) / 100;

  return {
    flow_m3h: r2(flow),
    head_m: r2(values.head),
    efficiency_pct: r2(values.efficiency),
    power_kw: r2(values.power),
    npshr_m: r2(values.npshr),
    pct_of_bep: r2(pctOfBep),
    operating_region: classifyOperatingRegion(pctOfBep),
  };
}
