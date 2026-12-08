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

/**
 * Find the impeller trim for a duty point per ANSI/HI 14.6 1U tolerance:
 * at rated flow, curve head should be 0% to -3% of guaranteed head
 * (between dutyHead * 0.97 and dutyHead).
 *
 * Binary search for the largest diameter where the H-Q curve at duty flow is
 * at or just below dutyHead. Returns maxD when the full diameter already falls
 * short, and minD when even the minimum trim overshoots.
 */
export function findTrimForDuty(
  refCurves: CurveSet,
  dutyFlow: number,
  dutyHead: number,
  minD: number,
  maxD: number,
): number {
  const atDiameter = (d: number) =>
    d === refCurves.impeller_diameter_mm ? refCurves : scaleCurveByTrim(refCurves, d);

  // Full diameter already at or below duty head: no trim possible
  const headAtMax = evalHeadAt(atDiameter(maxD).HQ, dutyFlow);
  if (isNaN(headAtMax) || headAtMax <= dutyHead) return maxD;

  // Even minimum trim is still above duty head
  const headAtMin = evalHeadAt(atDiameter(minD).HQ, dutyFlow);
  if (isNaN(headAtMin) || headAtMin > dutyHead) return minD;

  // lo = small enough (head <= dutyHead), hi = too large (head > dutyHead)
  let lo = minD;
  let hi = maxD;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const h = evalHeadAt(atDiameter(mid).HQ, dutyFlow);
    if (isNaN(h) || h > dutyHead) hi = mid; else lo = mid;
  }

  // Round down to a whole mm so the curve stays at or below duty head, unless
  // that drops below the -3% tolerance, in which case round up.
  const floorTrim = Math.floor(lo);
  const verifyHead = evalHeadAt(atDiameter(floorTrim).HQ, dutyFlow);
  const chosen = verifyHead < dutyHead * 0.97 ? Math.ceil(lo) : floorTrim;
  return Math.min(Math.max(chosen, minD), maxD);
}
