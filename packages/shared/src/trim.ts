import type { CurveCoefficients, CurveSet } from './types.js';
import { evaluateCurve } from './curveEngine.js';
import { scaleCurveByTrim } from './affinityLaws.js';

/**
 * Evaluate an H-Q curve at a flow value, using polynomial coefficients directly
 * so a trimmed curve whose valid range has shrunk past the duty flow still
 * yields a head to compare against.
 */
function evalHeadAt(curve: CurveCoefficients, Q: number): number {
  if (curve.representation === 'polynomial' && curve.coefficients) {
    let result = 0;
    for (let i = curve.coefficients.length - 1; i >= 0; i--) {
      result = result * Q + curve.coefficients[i];
    }
    return result;
  }
  return evaluateCurve(curve, Q);
}

/** The head a trimmed pump aims for: from the duty head up to this much over it. Inside the 0 to +6 % band of ANSI/HI 14.6 grade 1U. */
export const TRIM_HEAD_OVER = 0.03;

/**
 * Find the impeller trim for a duty point: the smallest whole millimetre at which the
 * head at the duty flow is not below the duty head, so the pump lands 0 to 3 % over it.
 * Returns maxD when the full diameter falls short (or only just reaches the duty), and
 * minD when even the minimum trim overshoots.
 */
export function findTrimForDuty(
  refCurves: CurveSet,
  dutyFlow: number,
  dutyHead: number,
  minD: number,
  maxD: number,
): number {
  const headAt = (d: number) =>
    evalHeadAt((d === refCurves.impeller_diameter_mm ? refCurves : scaleCurveByTrim(refCurves, d)).HQ, dutyFlow);

  // Full diameter already at or below duty head: no trim possible
  const headAtMax = headAt(maxD);
  if (isNaN(headAtMax) || headAtMax <= dutyHead) return maxD;

  // Minimum trim already reaches the duty head
  const headAtMin = headAt(minD);
  if (isNaN(headAtMin) || headAtMin >= dutyHead) return minD;

  // lo is short of the duty head, hi reaches it
  let lo = minD;
  let hi = maxD;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (headAt(mid) >= dutyHead) hi = mid; else lo = mid;
  }

  // Whole millimetres are what a shop trims to; on a very small impeller one millimetre
  // can be more than the band, so go to a tenth there. The 1e-6 absorbs the search error.
  const whole = Math.ceil(hi - 1e-6);
  const chosen = headAt(whole) > dutyHead * (1 + TRIM_HEAD_OVER) ? Math.ceil(hi * 10 - 1e-5) / 10 : whole;
  return Math.min(Math.max(chosen, minD), maxD);
}
