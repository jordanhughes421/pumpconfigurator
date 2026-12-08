import { create } from 'zustand';
import { apiGet } from '../lib/api';
import type { CurveSet, OperatingPoint } from '@magnum-opus/shared';
import { scaleCurveBySpeed, scaleCurveByTrim, evaluateCurve } from '@magnum-opus/shared';
import { computeFullOperatingPoint, findBepFlow, evaluatePerformanceAtFlow } from '@magnum-opus/shared';

/**
 * Evaluate H-Q curve at a flow value, using polynomial coefficients directly
 * to avoid NaN from valid_q_min/max range clamping on trimmed curves.
 */
function evalHeadAt(curve: CurveSet['HQ'], Q: number): number {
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
 * Find optimal impeller trim per ANSI/HI 14.6 1U tolerance:
 *   At rated flow, curve head should be 0% to −3% of guaranteed head
 *   (i.e., between dutyHead*0.97 and dutyHead*1.00).
 *
 * Binary search for the largest trim diameter where the H-Q curve
 * at duty flow is at or just below dutyHead (top of the tolerance band).
 */
function findOptimalTrim(
  refCurves: CurveSet,
  dutyFlow: number,
  dutyHead: number,
  minD: number,
  maxD: number,
): number {
  // Check if full diameter is already at or below duty head — no trim needed
  const headAtMax = evalHeadAt(refCurves.HQ, dutyFlow);
  if (isNaN(headAtMax) || headAtMax <= dutyHead) return maxD;

  // Check if even minimum trim is still above duty head
  const minCurves = scaleCurveByTrim(refCurves, minD);
  const headAtMin = evalHeadAt(minCurves.HQ, dutyFlow);
  if (isNaN(headAtMin) || headAtMin > dutyHead) return minD;

  // Binary search: find largest D where head at dutyFlow <= dutyHead
  // lo = small enough (head <= dutyHead), hi = too large (head > dutyHead)
  let lo = minD;
  let hi = maxD;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const trimmed = scaleCurveByTrim(refCurves, mid);
    const h = evalHeadAt(trimmed.HQ, dutyFlow);
    if (isNaN(h) || h > dutyHead) {
      hi = mid;
    } else {
      lo = mid;
    }
  }

  // Round down to nearest integer mm so curve stays at or below duty head
  const trimMm = Math.floor(lo);
  // Verify the head is within the −3% tolerance; if not, use the ceiling
  const verifyTrimmed = scaleCurveByTrim(refCurves, trimMm);
  const verifyHead = evalHeadAt(verifyTrimmed.HQ, dutyFlow);
  if (verifyHead < dutyHead * 0.97) {
    // Floor went too low; use ceil instead (will be slightly above duty)
    const ceilTrim = Math.ceil(lo);
    return Math.min(Math.max(ceilTrim, minD), maxD);
  }
  return Math.min(Math.max(trimMm, minD), maxD);
}

interface CurveState {
  referenceCurves: CurveSet | null;
  scaledCurves: CurveSet | null;
  /** Intersection with the system curve; null when no system curve is defined. */
  operatingPoint: OperatingPoint | null;
  /** Performance on the pump curve at the duty flow; null when the duty flow is off the curve. */
  dutyPerformance: OperatingPoint | null;
  /** Flow at peak efficiency for the current trim and speed. */
  bepFlow: number | null;
  trimMm: number;
  speedRpm: number;
  systemHStatic: number | null;
  systemKFriction: number | null;
  loading: boolean;
  dutyFlow: number;
  dutyHead: number;
  minDiameter: number;
  maxDiameter: number;

  /**
   * Load curves for a pump size. A saved trim that differs from the size's
   * catalog diameter is treated as a deliberate choice and kept; otherwise the
   * trim is auto-selected for the duty point. Pass forceAuto to always re-run
   * auto-trim. Resolves to the trim and speed now in effect, or null on failure.
   */
  fetchCurves: (
    sizeId: string, dutyFlow?: number, dutyHead?: number, minD?: number, maxD?: number,
    saved?: { trimMm?: number | null; speedRpm?: number | null; forceAuto?: boolean },
  ) => Promise<{ trimMm: number; speedRpm: number } | null>;
  setTrim: (mm: number) => void;
  setSpeed: (rpm: number) => void;
  setSystemCurve: (hStatic: number | null, kFriction: number | null) => void;
  recalculate: () => void;
}

export const useCurveStore = create<CurveState>((set, get) => ({
  referenceCurves: null,
  scaledCurves: null,
  operatingPoint: null,
  dutyPerformance: null,
  bepFlow: null,
  trimMm: 0,
  speedRpm: 0,
  systemHStatic: null,
  systemKFriction: null,
  loading: false,
  dutyFlow: 0,
  dutyHead: 0,
  minDiameter: 0,
  maxDiameter: 0,

  fetchCurves: async (sizeId, dutyFlow, dutyHead, minD, maxD, saved) => {
    set({ loading: true });
    try {
      const data = await apiGet<{
        curves: { HQ: any; EQ: any; PQ: any; NPSHR: any };
        speed_rpm: number;
        impeller_diameter_mm: number;
      }>(`/api/curves/${sizeId}`);

      const curveSet: CurveSet = {
        speed_rpm: data.speed_rpm,
        impeller_diameter_mm: data.impeller_diameter_mm,
        HQ: data.curves.HQ,
        EQ: data.curves.EQ,
        PQ: data.curves.PQ,
        NPSHR: data.curves.NPSHR,
      };

      // Auto-select optimal trim if duty point provided
      let initialTrim = data.impeller_diameter_mm;
      const savedTrim = saved?.trimMm ? Number(saved.trimMm) : null;
      const keepSavedTrim = !saved?.forceAuto && savedTrim !== null
        && savedTrim !== data.impeller_diameter_mm
        && (!minD || savedTrim >= minD) && (!maxD || savedTrim <= maxD);
      if (keepSavedTrim) {
        initialTrim = savedTrim!;
      } else if (dutyFlow && dutyHead && minD && maxD) {
        initialTrim = findOptimalTrim(curveSet, dutyFlow, dutyHead, minD, maxD);
      }
      const initialSpeed = !saved?.forceAuto && saved?.speedRpm ? Number(saved.speedRpm) : data.speed_rpm;

      set({
        referenceCurves: curveSet,
        scaledCurves: curveSet,
        trimMm: initialTrim,
        speedRpm: initialSpeed,
        dutyFlow: dutyFlow || 0,
        dutyHead: dutyHead || 0,
        minDiameter: minD || 0,
        maxDiameter: maxD || 0,
        loading: false,
      });
      get().recalculate();
      return { trimMm: initialTrim, speedRpm: initialSpeed };
    } catch {
      set({ loading: false });
      return null;
    }
  },

  setTrim: (mm) => {
    set({ trimMm: mm });
    get().recalculate();
  },

  setSpeed: (rpm) => {
    set({ speedRpm: rpm });
    get().recalculate();
  },

  setSystemCurve: (hStatic, kFriction) => {
    set({ systemHStatic: hStatic, systemKFriction: kFriction });
    get().recalculate();
  },

  recalculate: () => {
    const { referenceCurves, trimMm, speedRpm, systemHStatic, systemKFriction, dutyFlow } = get();
    if (!referenceCurves) return;

    let scaled = referenceCurves;
    if (trimMm !== referenceCurves.impeller_diameter_mm) {
      scaled = scaleCurveByTrim(scaled, trimMm);
    }
    if (speedRpm !== referenceCurves.speed_rpm) {
      scaled = scaleCurveBySpeed(scaled, speedRpm);
    }

    const bepFlow = findBepFlow(scaled);

    let op: OperatingPoint | null = null;
    if (systemHStatic !== null && systemKFriction !== null) {
      op = computeFullOperatingPoint(scaled, systemHStatic, systemKFriction, bepFlow ?? undefined);
    }
    const dutyPerformance = dutyFlow > 0 ? evaluatePerformanceAtFlow(scaled, dutyFlow, bepFlow) : null;

    set({ scaledCurves: scaled, operatingPoint: op, dutyPerformance, bepFlow });
  },
}));
