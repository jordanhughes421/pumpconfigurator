import type { CurveSet, CurveCoefficients } from './types.js';
import { evaluateCurve } from './curveEngine.js';
import { findBepFlow } from './operatingPoint.js';
import { findTrimForDuty } from './trim.js';
import { scaleCurveByTrim } from './affinityLaws.js';

// Viscous liquid performance correction after ANSI/HI 9.6.7 (the B parameter
// method), and property tables for water and glycol mixtures.
// Pure: no database, used by the API (selection) and the web app (live curve).

// --- Liquids ---------------------------------------------------------------------

export const LIQUID_KINDS = ['water', 'ethylene_glycol', 'propylene_glycol', 'other'] as const;
export type LiquidKind = typeof LIQUID_KINDS[number];
export const LIQUID_KIND_LABELS: Record<LiquidKind, string> = {
  water: 'Water',
  ethylene_glycol: 'Ethylene glycol',
  propylene_glycol: 'Propylene glycol',
  other: 'Other liquid',
};
export const isGlycol = (k: string | null | undefined): k is 'ethylene_glycol' | 'propylene_glycol' =>
  k === 'ethylene_glycol' || k === 'propylene_glycol';

const TEMPS = [-30, -20, -10, 0, 10, 20, 40, 60, 80, 100];
const PCTS = [0, 10, 20, 30, 40, 50, 60];
// Dynamic viscosity in mPa·s by glycol percent by mass (rows) and temperature (columns).
// Typical values after the ASHRAE Handbook tables; NaN where the mixture is frozen.
const N = NaN;
const VISCOSITY: Record<'ethylene_glycol' | 'propylene_glycol', number[][]> = {
  ethylene_glycol: [
    [N, N, N, 1.79, 1.31, 1.0, 0.65, 0.47, 0.36, 0.28],
    [N, N, N, 2.1, 1.6, 1.2, 0.8, 0.57, 0.43, 0.34],
    [N, N, 4.0, 2.8, 2.0, 1.5, 1.0, 0.7, 0.52, 0.41],
    [N, 7.0, 5.0, 3.6, 2.6, 2.0, 1.25, 0.87, 0.65, 0.5],
    [15, 10, 7.0, 4.9, 3.4, 2.6, 1.6, 1.1, 0.8, 0.62],
    [26, 16, 10.5, 7.0, 4.9, 3.6, 2.1, 1.4, 1.0, 0.77],
    [45, 25, 15.5, 10.2, 7.0, 5.0, 2.8, 1.8, 1.3, 0.97],
  ],
  propylene_glycol: [
    [N, N, N, 1.79, 1.31, 1.0, 0.65, 0.47, 0.36, 0.28],
    [N, N, N, 2.6, 1.8, 1.3, 0.85, 0.6, 0.45, 0.35],
    [N, N, 5.4, 3.8, 2.6, 1.9, 1.1, 0.75, 0.55, 0.43],
    [N, 12, 8.5, 6.0, 4.0, 2.8, 1.6, 1.0, 0.73, 0.55],
    [45, 25, 15, 9.5, 6.3, 4.3, 2.3, 1.4, 0.97, 0.71],
    [95, 48, 25, 15.5, 9.6, 6.4, 3.3, 1.9, 1.3, 0.92],
    [180, 85, 42, 25, 15, 9.6, 4.6, 2.6, 1.7, 1.2],
  ],
};
// Density at 20 °C relative to water at 4 °C, by percent (PCTS)
const SG20: Record<'ethylene_glycol' | 'propylene_glycol', number[]> = {
  ethylene_glycol: [0.998, 1.013, 1.027, 1.04, 1.053, 1.067, 1.079],
  propylene_glycol: [0.998, 1.008, 1.017, 1.026, 1.034, 1.041, 1.046],
};
// Freezing point in °C by percent (PCTS)
const FREEZE: Record<'ethylene_glycol' | 'propylene_glycol', number[]> = {
  ethylene_glycol: [0, -3.4, -7.9, -14, -22, -34, -48],
  propylene_glycol: [0, -3.3, -7.1, -12.7, -21, -33, -48],
};

function bracket(xs: number[], x: number): [number, number, number] {
  if (x <= xs[0]) return [0, 0, 0];
  if (x >= xs[xs.length - 1]) return [xs.length - 1, xs.length - 1, 0];
  let i = 0;
  while (xs[i + 1] <= x) i++;
  if (xs[i] === x) return [i, i, 0];
  return [i, i + 1, (x - xs[i]) / (xs[i + 1] - xs[i])];
}

export interface LiquidProperties {
  /** Specific gravity at the pumping temperature */
  sg: number;
  /** Kinematic viscosity in cSt */
  viscosityCst: number;
  freezingPointC: number;
  /** Plain-language notes: frozen, outside the table, and so on */
  notes: string[];
}

/**
 * Specific gravity and viscosity of a glycol and water mixture (percent by mass)
 * at a temperature. Interpolates the tables (viscosity on a log scale); values
 * outside the table are clamped to its edge and say so.
 */
export function glycolProperties(kind: 'ethylene_glycol' | 'propylene_glycol', pct: number, tempC: number): LiquidProperties {
  const notes: string[] = [];
  const p = Math.min(Math.max(pct, 0), 60);
  if (pct > 60) notes.push('Glycol over 60 % is outside the table; the 60 % values are used.');
  if (pct < 0) notes.push('Glycol percent cannot be negative.');
  const [i0, i1, fp] = bracket(PCTS, p);
  const freezingPointC = FREEZE[kind][i0] + (FREEZE[kind][i1] - FREEZE[kind][i0]) * fp;
  let t = Math.min(Math.max(tempC, TEMPS[0]), TEMPS[TEMPS.length - 1]);
  if (tempC > 100) notes.push('Temperatures over 100 °C are outside the table; the 100 °C values are used.');
  if (tempC < freezingPointC) {
    notes.push(`The mixture freezes at about ${freezingPointC.toFixed(0)} °C, above the pumping temperature.`);
  }
  // Never read a frozen cell: hold the temperature at the coldest liquid column of both rows
  const coldest = (row: number[]) => TEMPS[row.findIndex(v => !isNaN(v))];
  const tMin = Math.max(coldest(VISCOSITY[kind][i0]), coldest(VISCOSITY[kind][i1]));
  if (t < tMin) {
    if (tempC >= freezingPointC) notes.push(`Below ${tMin} °C the table has no values at this strength; the ${tMin} °C values are used.`);
    t = tMin;
  }
  const [j0, j1, ft] = bracket(TEMPS, t);
  const lnAt = (row: number[]) => Math.log(row[j0]) + (Math.log(row[j1]) - Math.log(row[j0])) * ft;
  const mu = Math.exp(lnAt(VISCOSITY[kind][i0]) + (lnAt(VISCOSITY[kind][i1]) - lnAt(VISCOSITY[kind][i0])) * fp);
  const sg20 = SG20[kind][i0] + (SG20[kind][i1] - SG20[kind][i0]) * fp;
  const sg = sg20 - (0.00045 + 0.000003 * p) * (t - 20);
  return {
    sg: Math.round(sg * 10000) / 10000,
    viscosityCst: Math.round((mu / sg) * 100) / 100,
    freezingPointC: Math.round(freezingPointC * 10) / 10,
    notes,
  };
}

// --- HI 9.6.7 correction -------------------------------------------------------------

/** Below this viscosity the correction is not worth applying (water is about 1 cSt). */
export const VISCOSITY_NEGLIGIBLE_CST = 1.5;
/** The method's range for the B parameter. */
export const B_MAX = 40;
/** The method's range for viscosity, in cSt. */
export const VISCOSITY_MAX_CST = 3000;

export interface ViscousCorrection {
  /** 'none': no correction needed (B up to 1); 'applied'; 'outside': B over 40, extrapolated */
  status: 'none' | 'applied' | 'outside';
  b: number;
  /** Flow, head at BEP and efficiency factors */
  cQ: number;
  cH: number;
  cEta: number;
  /** Water BEP the factors were taken from */
  bepFlowM3h: number;
  bepHeadM: number;
  note: string;
}

export interface ViscousLiquid {
  viscosityCst: number;
  stages?: number;
  doubleSuction?: boolean;
}

/**
 * HI 9.6.7 B parameter in SI units: B = 16.5 ν^0.5 H^0.0625 / (Q^0.375 N^0.25),
 * with the water BEP flow per eye (m³/h), head per stage (m), ν in cSt and N in rpm
 * (the US form, 26.6 with gpm and ft, gives the same B).
 */
export function bParameter(viscosityCst: number, bepFlowM3h: number, bepHeadM: number, speedRpm: number): number {
  return (16.5 * Math.sqrt(viscosityCst) * Math.pow(bepHeadM, 0.0625)) / (Math.pow(bepFlowM3h, 0.375) * Math.pow(speedRpm, 0.25));
}

/** Correction factors for a B parameter (HI 9.6.7): C_Q = C_H at BEP, and C_η. */
export function correctionFactors(b: number): { cQ: number; cH: number; cEta: number } {
  if (!(b > 1)) return { cQ: 1, cH: 1, cEta: 1 };
  const cQ = Math.exp(-0.165 * Math.pow(Math.log10(b), 3.15));
  const cEta = Math.pow(b, -(0.0547 * Math.pow(b, 0.69)));
  return { cQ, cH: cQ, cEta };
}

/** Head factor at a water flow: C_H = 1 − (1 − C_BEP-H)(Q_W / Q_BEP-W)^0.75 */
export function headFactorAt(c: Pick<ViscousCorrection, 'cH' | 'bepFlowM3h'>, waterFlowM3h: number): number {
  if (c.cH >= 1 || waterFlowM3h <= 0) return 1;
  return 1 - (1 - c.cH) * Math.pow(waterFlowM3h / c.bepFlowM3h, 0.75);
}

/** The correction for a water curve set and a liquid; null when the curve has no BEP. */
export function viscousCorrection(water: CurveSet, liquid: ViscousLiquid): ViscousCorrection | null {
  const bepFlow = findBepFlow(water);
  if (bepFlow === null || !(bepFlow > 0)) return null;
  const bepHead = evaluateCurve(water.HQ, bepFlow);
  if (!(bepHead > 0)) return null;
  const stages = Math.max(1, Math.round(liquid.stages ?? 1) || 1);
  const eyes = liquid.doubleSuction ? 2 : 1;
  const b = bParameter(Math.max(liquid.viscosityCst, 0), bepFlow / eyes, bepHead / stages, water.speed_rpm);
  const f = correctionFactors(b);
  const tooThick = liquid.viscosityCst > VISCOSITY_MAX_CST;
  const status = !(b > 1) || liquid.viscosityCst < VISCOSITY_NEGLIGIBLE_CST ? 'none' : b > B_MAX || tooThick ? 'outside' : 'applied';
  const note = status === 'none'
    ? 'Viscosity is low enough that the pump performs as on water.'
    : status === 'outside'
      ? `${tooThick ? `Viscosity is over the HI 9.6.7 limit of ${VISCOSITY_MAX_CST} cSt` : `B is ${b.toFixed(1)}, over the HI 9.6.7 limit of ${B_MAX}`}: the corrected values are extrapolated; confirm with the manufacturer or a test on the liquid.`
      : `Corrected by ANSI/HI 9.6.7 (B = ${b.toFixed(2)}).`;
  if (status === 'none') return { status, b, cQ: 1, cH: 1, cEta: 1, bepFlowM3h: bepFlow, bepHeadM: bepHead, note };
  return { status, b, ...f, bepFlowM3h: bepFlow, bepHeadM: bepHead, note };
}

/**
 * The pump's curves on the viscous liquid, as point curves: each water point
 * (Q_W, H_W, η_W) becomes (C_Q·Q_W, C_H·H_W, C_η·η_W); power is the water power
 * times C_Q·C_H / C_η, still at specific gravity 1 like the water power curve, so
 * callers multiply by the liquid's SG as they do for water. NPSHR stays the water value
 * at the matching water flow (HI 9.6.7 gives no general NPSH correction).
 */
export function viscousCurveSet(water: CurveSet, c: ViscousCorrection, points = 60): CurveSet {
  const qMin = water.HQ.valid_q_min;
  const qMax = water.HQ.valid_q_max;
  const hq: { Q: number; value: number }[] = [];
  const eq: { Q: number; value: number }[] = [];
  const pq: { Q: number; value: number }[] = [];
  const nq: { Q: number; value: number }[] = [];
  for (let i = 0; i <= points; i++) {
    const qw = qMin + ((qMax - qMin) * i) / points;
    const h = evaluateCurve(water.HQ, qw);
    const e = evaluateCurve(water.EQ, qw);
    const n = evaluateCurve(water.NPSHR, qw);
    if (isNaN(h)) continue;
    const qv = qw * c.cQ;
    const hv = h * headFactorAt(c, qw);
    const ev = isNaN(e) ? NaN : e * c.cEta;
    hq.push({ Q: qv, value: hv });
    if (!isNaN(ev)) eq.push({ Q: qv, value: ev });
    if (!isNaN(n)) nq.push({ Q: qv, value: n });
    // P = Q·H / (367·η), so the water power scales by C_Q·C_H / C_η; this keeps the
    // curve smooth toward shutoff where the efficiency tends to zero.
    const pw = evaluateCurve(water.PQ, qw);
    const pv = isNaN(pw) ? NaN : (pw * c.cQ * headFactorAt(c, qw)) / c.cEta;
    if (!isNaN(pv)) pq.push({ Q: qv, value: pv });
  }
  const curve = (type: CurveCoefficients['curve_type'], data: { Q: number; value: number }[]): CurveCoefficients => ({
    curve_type: type, representation: 'points', data_points: data,
    valid_q_min: data.length ? data[0].Q : 0, valid_q_max: data.length ? data[data.length - 1].Q : 0,
  });
  return {
    speed_rpm: water.speed_rpm,
    impeller_diameter_mm: water.impeller_diameter_mm,
    HQ: curve(water.HQ.curve_type, hq),
    EQ: curve(water.EQ.curve_type, eq),
    PQ: curve(water.PQ.curve_type, pq),
    NPSHR: curve(water.NPSHR.curve_type, nq),
  };
}

/** Correction plus corrected curves, or null when the liquid needs none (or the curve has no BEP). */
export function correctForViscosity(water: CurveSet, liquid: ViscousLiquid | null | undefined):
  { correction: ViscousCorrection; curves: CurveSet } | null {
  if (!liquid || !(liquid.viscosityCst >= VISCOSITY_NEGLIGIBLE_CST)) return null;
  const correction = viscousCorrection(water, liquid);
  if (!correction || correction.status === 'none') return null;
  return { correction, curves: viscousCurveSet(water, correction) };
}

/**
 * Impeller trim for a duty on a viscous liquid: the equivalent water duty
 * (Q_W = Q_vis / C_Q, H_W = H_vis / C_H) depends on the trimmed curve's BEP, so
 * trim, correct and trim again until the diameter settles.
 */
export function findTrimForViscousDuty(
  ref: CurveSet, dutyFlow: number, dutyHead: number, minD: number, maxD: number, liquid: ViscousLiquid | null | undefined,
): number {
  let trim = findTrimForDuty(ref, dutyFlow, dutyHead, minD, maxD);
  // The factors move a little with the trim, so the settled trim can end a hair short: step up until it is not
  const notShort = (d: number): number => {
    for (let i = 0; i < 5 && d < maxD; i++) {
      const at = scaleCurveByTrim(ref, d);
      const curves = correctForViscosity(at, liquid)?.curves ?? at;
      const h = dutyFlow <= curves.HQ.valid_q_max ? evaluateCurve(curves.HQ, dutyFlow) : NaN;
      if (!(h < dutyHead)) break;
      d = Math.min(Math.floor(d) + 1, maxD);
    }
    return d;
  };
  if (!liquid || !(liquid.viscosityCst >= VISCOSITY_NEGLIGIBLE_CST)) return trim;
  for (let i = 0; i < 6; i++) {
    const at = trim === ref.impeller_diameter_mm ? ref : scaleCurveByTrim(ref, trim);
    const c = viscousCorrection(at, liquid);
    if (!c || c.status === 'none') return trim;
    const qw = dutyFlow / c.cQ;
    const hw = dutyHead / headFactorAt(c, qw);
    const next = findTrimForDuty(ref, qw, hw, minD, maxD);
    if (Math.abs(next - trim) < 0.5) return notShort(next);
    trim = next;
  }
  return notShort(trim);
}
