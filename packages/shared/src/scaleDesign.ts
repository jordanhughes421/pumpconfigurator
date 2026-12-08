// Scaling a proven hydraulic design to a new size and speed.
//
// A geometrically similar pump (every length multiplied by the size factor k)
// running at speed ratio r = n2 / n1 follows the similarity (affinity) laws:
//
//   flow   Q2 = Q1 · k³ · r
//   head   H2 = H1 · k² · r²
//   NPSHr  the same as head
//   power  P2 = P1 · k⁵ · r³ · (η1 / η2)
//
// Efficiency does not scale exactly: a larger or faster pump has a higher
// Reynolds number and relatively smaller losses. The size-effect correction
// used here is the Reynolds form  (1 − η2) / (1 − η1) = (Re1 / Re2)^0.1  with
// Re ∝ n · D², i.e. a factor of k^-0.2 · r^-0.1 on the losses. It is an
// estimate; a scaled design should be confirmed by test.
//
// Everything is metric (m³/h, m, kW, mm, mm², percent). Pure: no database, no I/O.

import type { CurveCoefficients } from './types.js';
import { evaluateCurve } from './curveEngine.js';

export interface ScaleRatios {
  length: number;
  area: number;
  flow: number;
  head: number;
  npsh: number;
  /** Power ratio before the efficiency correction. */
  power: number;
}

/** Similarity ratios for size factor k and speed ratio r. */
export function scaleRatios(sizeFactor: number, speedRatio = 1): ScaleRatios {
  const k = sizeFactor;
  const r = speedRatio;
  return {
    length: k,
    area: k * k,
    flow: k * k * k * r,
    head: k * k * r * r,
    npsh: k * k * r * r,
    power: Math.pow(k, 5) * r * r * r,
  };
}

/** Exponent on the Reynolds number ratio in the size-effect correction. */
export const SIZE_EFFECT_EXPONENT = 0.1;

/**
 * Efficiency (percent) of the scaled pump from the efficiency of the original.
 * Returns the input unchanged for values outside 0..100.
 */
export function scaledEfficiency(etaPct: number, sizeFactor: number, speedRatio = 1): number {
  if (!(etaPct > 0) || etaPct >= 100) return etaPct;
  const reynoldsRatio = speedRatio * sizeFactor * sizeFactor; // Re2 / Re1
  if (!(reynoldsRatio > 0)) return etaPct;
  const losses = (1 - etaPct / 100) * Math.pow(reynoldsRatio, -SIZE_EFFECT_EXPONENT);
  return Math.min(99.9, 100 * (1 - losses));
}

/** Multiply the flow axis by qRatio and the values by valueRatio, for any representation. */
export function scaleCurveAxes(curve: CurveCoefficients, qRatio: number, valueRatio: number): CurveCoefficients {
  const out: CurveCoefficients = {
    ...curve,
    valid_q_min: curve.valid_q_min * qRatio,
    valid_q_max: curve.valid_q_max * qRatio,
  };
  if (curve.coefficients) {
    out.coefficients = curve.coefficients.map((c, i) => (c * valueRatio) / Math.pow(qRatio, i));
  }
  if (curve.knots_x) out.knots_x = curve.knots_x.map(x => x * qRatio);
  if (curve.knots_y) out.knots_y = curve.knots_y.map(y => y * valueRatio);
  if (curve.data_points) {
    out.data_points = curve.data_points.map(p => ({ Q: p.Q * qRatio, value: p.value * valueRatio }));
  }
  return out;
}

/** Best efficiency point of an efficiency curve, by sampling its valid range. */
export function bestEfficiencyPoint(eq: CurveCoefficients, samples = 400): { q: number; eta: number } | null {
  const lo = eq.valid_q_min;
  const hi = eq.valid_q_max;
  if (!(hi > lo)) return null;
  let best: { q: number; eta: number } | null = null;
  for (let i = 0; i <= samples; i++) {
    const q = lo + ((hi - lo) * i) / samples;
    const eta = evaluateCurve(eq, q);
    if (isFinite(eta) && (!best || eta > best.eta)) best = { q, eta };
  }
  return best;
}

export interface ScalableCurves {
  HQ?: CurveCoefficients;
  EQ?: CurveCoefficients;
  PQ?: CurveCoefficients;
  NPSHR?: CurveCoefficients;
}

export interface ScaleOptions {
  sizeFactor: number;
  speedRatio?: number;
  /** Apply the size-effect efficiency correction (default true). */
  efficiencyCorrection?: boolean;
}

/**
 * Scale the curves of one curve set. The efficiency curve is multiplied by the
 * ratio of corrected to original best efficiency, and power is divided by the
 * same ratio so the three curves stay consistent (P = ρ g Q H / η).
 */
export function scaleCurves<T extends ScalableCurves>(curves: T, opts: ScaleOptions): { curves: T; efficiencyRatio: number } {
  const r = scaleRatios(opts.sizeFactor, opts.speedRatio ?? 1);
  let efficiencyRatio = 1;
  if (opts.efficiencyCorrection !== false && curves.EQ) {
    const bep = bestEfficiencyPoint(curves.EQ);
    if (bep && bep.eta > 0 && bep.eta < 100) {
      efficiencyRatio = scaledEfficiency(bep.eta, opts.sizeFactor, opts.speedRatio ?? 1) / bep.eta;
    }
  }
  const out = { ...curves };
  if (curves.HQ) out.HQ = scaleCurveAxes(curves.HQ, r.flow, r.head);
  if (curves.EQ) out.EQ = scaleCurveAxes(curves.EQ, r.flow, efficiencyRatio);
  if (curves.PQ) out.PQ = scaleCurveAxes(curves.PQ, r.flow, r.power / efficiencyRatio);
  if (curves.NPSHR) out.NPSHR = scaleCurveAxes(curves.NPSHR, r.flow, r.npsh);
  return { curves: out, efficiencyRatio };
}

export interface RatedPoint {
  flowM3h: number | null;
  headM: number | null;
  efficiencyPct: number | null;
  powerKw: number | null;
  npshrM: number | null;
}

/** Scale a rated (best efficiency) point. Missing values stay missing. */
export function scaleRatedPoint(p: RatedPoint, opts: ScaleOptions): RatedPoint {
  const r = scaleRatios(opts.sizeFactor, opts.speedRatio ?? 1);
  const eta = p.efficiencyPct == null
    ? null
    : opts.efficiencyCorrection === false
      ? p.efficiencyPct
      : scaledEfficiency(p.efficiencyPct, opts.sizeFactor, opts.speedRatio ?? 1);
  const etaRatio = p.efficiencyPct && eta ? eta / p.efficiencyPct : 1;
  const mul = (v: number | null, k: number) => (v == null ? null : v * k);
  return {
    flowM3h: mul(p.flowM3h, r.flow),
    headM: mul(p.headM, r.head),
    efficiencyPct: eta,
    powerKw: mul(p.powerKw, r.power / etaRatio),
    npshrM: mul(p.npshrM, r.npsh),
  };
}

// --- Geometry ----------------------------------------------------------------

/** Impeller fields that are lengths (scale with k). Clearances and roughness are not scaled. */
export const IMPELLER_LENGTH_FIELDS = [
  'd1Mm', 'dHubMm', 'b1Mm', 't1Mm', 't2Mm', 'd2MaxMm', 'b2Mm',
  'lOverlapOriginalMm', 'shroudExtensionMm', 'dSealFMm', 'dSealBMm',
] as const;
export const IMPELLER_AREA_FIELDS = ['a2TotalMm2'] as const;

/** Volute fields that are lengths (scale with k). */
export const VOLUTE_LENGTH_FIELDS = ['b3Mm', 'd3Mm', 'deltaCwMm', 'dBcMm'] as const;
export const VOLUTE_AREA_FIELDS = ['a3Mm2', 'aDnMm2'] as const;

function round(v: number, places: number): number {
  const f = Math.pow(10, places);
  return Math.round(v * f) / f;
}

/**
 * Copy a geometry record with its lengths multiplied by k and its areas by k².
 * Angles, vane counts, clearances, surface finish and text fields are kept.
 * Values may be numbers or numeric strings (database decimals); results are
 * numbers rounded to two decimals.
 */
export function scaleGeometryFields<T extends Record<string, unknown>>(
  record: T,
  sizeFactor: number,
  lengthFields: readonly string[],
  areaFields: readonly string[],
): T {
  const out: Record<string, unknown> = { ...record };
  const apply = (fields: readonly string[], k: number) => {
    for (const f of fields) {
      const v = record[f];
      if (v == null || v === '') continue;
      const n = Number(v);
      if (isFinite(n)) out[f] = round(n * k, 2);
    }
  };
  apply(lengthFields, sizeFactor);
  apply(areaFields, sizeFactor * sizeFactor);
  return out as T;
}

/** Standard nominal pipe sizes (DN, mm) used to round a scaled nozzle size. */
export const NOMINAL_SIZES_MM = [
  15, 20, 25, 32, 40, 50, 65, 80, 100, 125, 150, 200, 250, 300, 350, 400, 450, 500, 600, 700, 750, 800, 900, 1000, 1200,
];

/** The standard nominal size nearest (by ratio) to a scaled nozzle size. */
export function nearestNominalSize(mm: number): number {
  if (!(mm > 0)) return mm;
  let best = NOMINAL_SIZES_MM[0];
  for (const s of NOMINAL_SIZES_MM) {
    if (Math.abs(Math.log(s / mm)) < Math.abs(Math.log(best / mm))) best = s;
  }
  return best;
}

// --- Sizing from a target duty -----------------------------------------------

export interface DutyTarget { flowM3h: number; headM: number }

export interface ScaleForDuty {
  /** Size factor that meets the target head at the chosen speed. */
  sizeFactor: number;
  /** Flow the scaled design delivers at its best efficiency point with that factor. */
  flowM3h: number;
  /** That flow as a percentage of the target flow (100 = exactly on best efficiency). */
  flowPctOfTarget: number;
  /** Speed ratio at which size alone would put the best efficiency point exactly on the target. */
  idealSpeedRatio: number;
  /** Size factor that goes with the ideal speed ratio. */
  idealSizeFactor: number;
}

/**
 * Size factor that moves a known best efficiency point onto a target duty.
 * With the speed fixed only one of flow and head can be met exactly; head is
 * matched (trim cannot add head) and the resulting flow is reported. The ideal
 * values keep the specific speed, so both flow and head are met.
 */
export function scaleForDuty(bep: DutyTarget, target: DutyTarget, speedRatio = 1): ScaleForDuty | null {
  if (!(bep.flowM3h > 0 && bep.headM > 0 && target.flowM3h > 0 && target.headM > 0 && speedRatio > 0)) return null;
  const headRatio = target.headM / bep.headM;
  const flowRatio = target.flowM3h / bep.flowM3h;
  const sizeFactor = Math.sqrt(headRatio) / speedRatio;
  const flowM3h = bep.flowM3h * Math.pow(sizeFactor, 3) * speedRatio;
  const idealSizeFactor = Math.sqrt(flowRatio) / Math.pow(headRatio, 0.25);
  return {
    sizeFactor,
    flowM3h,
    flowPctOfTarget: (100 * flowM3h) / target.flowM3h,
    idealSpeedRatio: Math.sqrt(headRatio) / idealSizeFactor,
    idealSizeFactor,
  };
}

/** Why a scaling request should be looked at twice. Empty when nothing stands out. */
export function scaleWarnings(sizeFactor: number, speedRatio: number, tipSpeedMs?: number | null): string[] {
  const out: string[] = [];
  if (sizeFactor < 0.5 || sizeFactor > 2) {
    out.push('The size factor is outside 0.5 to 2. Similarity predictions lose accuracy this far from the tested size; confirm by test.');
  }
  if (sizeFactor < 1 && sizeFactor >= 0.5) {
    out.push('Scaling down: wall and vane thicknesses, clearances and surface finish do not shrink in proportion, so efficiency may fall short of the prediction.');
  }
  if (speedRatio < 0.5 || speedRatio > 2) {
    out.push('The speed changes by more than a factor of 2. Check NPSH available, shaft stress and bearing life at the new speed.');
  }
  if (tipSpeedMs != null && tipSpeedMs > 60) {
    out.push(`The impeller tip speed is ${tipSpeedMs.toFixed(0)} m/s. Check the impeller material limit and casing pressure rating.`);
  }
  return out;
}

/** Impeller tip speed in m/s. */
export function tipSpeed(d2Mm: number, speedRpm: number): number {
  return (Math.PI * (d2Mm / 1000) * speedRpm) / 60;
}
