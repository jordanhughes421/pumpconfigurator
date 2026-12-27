import { standardTypeOf } from './pumpTypes.js';
// Hydraulic design of a radial impeller and its volute: performance predicted
// from the geometry, design checks against published design guidance, and the
// effect of shop modifications.
//
// The prediction is a one-dimensional mean-line model:
//   - Euler head with the Wiesner slip factor,
//   - best efficiency where the impeller characteristic meets the volute
//     characteristic (Worster): the throat passes the flow with the angular
//     momentum the impeller delivers,
//   - hydraulic and overall efficiency from Gülich's statistical correlations,
//   - shutoff head from Gülich's pressure coefficient correlation, joined to best
//     efficiency by a parabola that never rises with flow,
//   - NPSH required from the inlet velocities (λc = 1.1, λw = 0.2).
// It is an estimate, typically within 5 to 10% on head and flow for
// conventional designs, and is meant to be calibrated against test results.
//
// Everything is metric (mm, mm², m³/h, m, kW, rpm). Pure: no database, no I/O.

const G = 9.80665;
const RHO = 998;

export interface ImpellerDims {
  d2Mm: number | null;
  b2Mm: number | null;
  beta2Deg: number | null;
  z: number | null;
  t2Mm: number | null;
  d1Mm: number | null;
  dHubMm: number | null;
  b1Mm: number | null;
  beta1HubDeg: number | null;
  beta1ShroudDeg: number | null;
  t1Mm: number | null;
  thetaWrapDeg: number | null;
}

export interface VoluteDims {
  a3Mm2: number | null;
  b3Mm: number | null;
  d3Mm: number | null;
  /** single | double | ... (free text from the record) */
  voluteType: string | null;
  hasSplitter: boolean;
  hasDiffuserVanes: boolean;
  zD: number | null;
}

function num(v: unknown): number | null {
  if (v == null || v === '') return null;
  const n = Number(v);
  return isFinite(n) ? n : null;
}

/** Read the design dimensions from an impeller record (numbers or decimal strings). */
export function impellerDims(r: Record<string, unknown>, d2OverrideMm?: number | null): ImpellerDims {
  return {
    d2Mm: d2OverrideMm ?? num(r.d2MaxMm),
    b2Mm: num(r.b2Mm), beta2Deg: num(r.beta2Deg), z: num(r.z), t2Mm: num(r.t2Mm),
    d1Mm: num(r.d1Mm), dHubMm: num(r.dHubMm), b1Mm: num(r.b1Mm),
    beta1HubDeg: num(r.beta1HubDeg), beta1ShroudDeg: num(r.beta1ShroudDeg),
    t1Mm: num(r.t1Mm), thetaWrapDeg: num(r.thetaWrapDeg),
  };
}

/** Read the design dimensions from a volute record. */
export function voluteDims(r: Record<string, unknown>): VoluteDims {
  return {
    a3Mm2: num(r.a3Mm2), b3Mm: num(r.b3Mm), d3Mm: num(r.d3Mm),
    voluteType: typeof r.voluteType === 'string' ? r.voluteType : null,
    hasSplitter: r.hasSplitter === true, hasDiffuserVanes: r.hasDiffuserVanes === true, zD: num(r.zD),
  };
}

const rad = (deg: number) => (deg * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** Number of volute throats (cutwaters) the flow divides between. */
export function throatCount(v: Pick<VoluteDims, 'voluteType' | 'hasSplitter'>): number {
  return v.hasSplitter || /double|twin|dual/i.test(v.voluteType ?? '') ? 2 : 1;
}

/** Metric specific speed nq = n·√Q / H^0.75 with Q in m³/s (per impeller eye). */
export function specificSpeed(speedRpm: number, flowM3h: number, headM: number, doubleSuction = false): number {
  const q = flowM3h / 3600 / (doubleSuction ? 2 : 1);
  return (speedRpm * Math.sqrt(q)) / Math.pow(headM, 0.75);
}

/** US specific speed (rpm, gpm, ft) from the metric nq. */
export const NQ_TO_NS_US = 51.65;

/** Wiesner slip factor for a radial impeller: σ = 1 − √(sin β2) / z^0.7. */
export function wiesnerSlip(beta2Deg: number, z: number): number {
  return 1 - Math.sqrt(Math.sin(rad(beta2Deg))) / Math.pow(z, 0.7);
}

/** Impeller outlet area (mm²) around the periphery, less the vane tips. */
export function outletAreaMm2(i: Pick<ImpellerDims, 'd2Mm' | 'b2Mm' | 'beta2Deg' | 'z' | 't2Mm'>): number {
  const blocked = ((i.z ?? 0) * (i.t2Mm ?? 0)) / Math.sin(rad(i.beta2Deg!));
  return Math.max(0, Math.PI * i.d2Mm! - blocked) * i.b2Mm!;
}

/** Outlet area between the vanes, normal to the vane direction (mm²), as used in Anderson's area ratio. */
export function outletNormalAreaMm2(i: Pick<ImpellerDims, 'd2Mm' | 'b2Mm' | 'beta2Deg' | 'z' | 't2Mm'>): number {
  return Math.max(0, Math.PI * i.d2Mm! * Math.sin(rad(i.beta2Deg!)) - (i.z ?? 0) * (i.t2Mm ?? 0)) * i.b2Mm!;
}

/** Gülich's overall efficiency at best efficiency for a single-stage radial pump (fraction). */
export function gulichEfficiency(flowM3s: number, nq: number): number {
  const qr = 1 / flowM3s;
  const a = flowM3s <= 1 ? 1 : 0.5;
  const m = 0.1 * a * Math.pow(qr, 0.15) * Math.pow(45 / nq, 0.06);
  const eta = 1 - 0.095 * Math.pow(qr, m) - 0.3 * Math.pow(0.35 - Math.log10(nq / 23), 2) * Math.pow(qr, 0.05);
  return Math.min(0.94, Math.max(0.2, eta));
}

/** Gülich's hydraulic efficiency at best efficiency for a single-stage radial pump (fraction). */
export function gulichHydraulicEfficiency(flowM3s: number, nq: number): number {
  const qr = 1 / flowM3s;
  const a = flowM3s <= 1 ? 1 : 0.5;
  const m = 0.08 * a * Math.pow(qr, 0.15) * Math.pow(45 / nq, 0.06);
  const eta = 1 - 0.055 * Math.pow(qr, m) - 0.2 * Math.pow(0.26 - Math.log10(nq / 25), 2) * Math.pow(qr, 0.1);
  return Math.min(0.96, Math.max(0.3, eta));
}

/** Head coefficient ψ = 2gH/u2² at best efficiency for volute pumps (Gülich). */
export function typicalHeadCoefficient(nq: number): number {
  return 1.21 * Math.exp((-0.77 * nq) / 100);
}

/** Shutoff head coefficient for volute pumps (Gülich). */
export function shutoffHeadCoefficient(nq: number): number {
  return 1.31 * Math.exp((-0.3 * nq) / 100);
}

/** Relative outlet width b2/d2 for a radial impeller (Gülich). */
export function typicalOutletWidthRatio(nq: number): number {
  const x = nq / 100;
  return 0.017 + 0.262 * x - 0.08 * x * x + 0.0093 * x * x * x;
}

// Stepanoff's volute velocity constant K3 = c3 / √(2gH) against US specific speed (read from his chart; approximate)
const K3_TABLE: Array<[number, number]> = [
  [500, 0.52], [1000, 0.44], [1500, 0.39], [2000, 0.36], [3000, 0.31], [4000, 0.28], [5000, 0.26],
];

/** Stepanoff's volute throat velocity constant for a US specific speed. */
export function stepanoffK3(nsUs: number): number {
  if (nsUs <= K3_TABLE[0][0]) return K3_TABLE[0][1];
  for (let i = 1; i < K3_TABLE.length; i++) {
    const [x1, y1] = K3_TABLE[i];
    if (nsUs <= x1) {
      const [x0, y0] = K3_TABLE[i - 1];
      return y0 + ((y1 - y0) * (nsUs - x0)) / (x1 - x0);
    }
  }
  return K3_TABLE[K3_TABLE.length - 1][1];
}

export interface PredictedPoint { q: number; h: number; eta: number; p: number; npshr: number | null }

export interface Prediction {
  speedRpm: number;
  d2Mm: number;
  /** Tip speed, m/s */
  u2: number;
  slip: number;
  qBepM3h: number;
  hBepM: number;
  etaBepPct: number;
  etaHydraulicPct: number;
  pBepKw: number;
  hShutoffM: number;
  npshrBepM: number | null;
  nq: number;
  nsUs: number;
  /** Suction specific speed (metric, m³/s per eye), when the inlet is known */
  nss: number | null;
  /** Head coefficient 2gH/u2² at best efficiency */
  psi: number;
  /** Throat velocity at best efficiency, m/s */
  c3: number;
  /** Values that were assumed because the record does not have them */
  assumed: string[];
  curve: PredictedPoint[];
}

export type PredictionResult = { ok: true; prediction: Prediction } | { ok: false; missing: string[] };

export interface PredictOptions {
  /** Two impeller eyes share the flow (double suction) */
  doubleSuction?: boolean;
}

/** How much faster the water runs between the vane inlet edges than just before them (τ1). */
export function inletBlockage(i: ImpellerDims): number {
  return i.z && i.t1Mm && i.d1Mm && i.beta1ShroudDeg
    ? 1 / Math.max(0.5, 1 - (i.z * i.t1Mm) / (Math.PI * i.d1Mm * Math.sin(rad(i.beta1ShroudDeg))))
    : 1;
}

function inletState(i: ImpellerDims, flowM3s: number, speedRpm: number, doubleSuction: boolean) {
  if (!(i.d1Mm && i.d1Mm > 0)) return null;
  const hub = i.dHubMm ?? 0;
  const area = (Math.PI / 4) * (i.d1Mm * i.d1Mm - hub * hub) * 1e-6;
  if (!(area > 0)) return null;
  const c1m = flowM3s / (doubleSuction ? 2 : 1) / area;
  const u1 = (Math.PI * (i.d1Mm / 1000) * speedRpm) / 60;
  return { c1m, u1, w1sq: c1m * c1m + u1 * u1 };
}

/** NPSH required (3% head drop) from the inlet velocities: λc·c1m²/2g + λw·w1²/2g. */
export function npshRequired(i: ImpellerDims, flowM3h: number, speedRpm: number, doubleSuction = false): number | null {
  const s = inletState(i, flowM3h / 3600, speedRpm, doubleSuction);
  if (!s) return null;
  return (1.1 * s.c1m * s.c1m + 0.2 * s.w1sq) / (2 * G);
}

/** Predict best efficiency point and curve of an impeller in a volute at a speed. */
export function predictPerformance(i: ImpellerDims, v: VoluteDims, speedRpm: number, opts: PredictOptions = {}): PredictionResult {
  const missing: string[] = [];
  if (!(i.d2Mm && i.d2Mm > 0)) missing.push('impeller diameter D2');
  if (!(i.b2Mm && i.b2Mm > 0)) missing.push('outlet width b2');
  if (!(i.beta2Deg && i.beta2Deg > 0 && i.beta2Deg < 90)) missing.push('outlet vane angle β2');
  if (!(i.z && i.z > 0)) missing.push('vane count Z');
  if (!(v.a3Mm2 && v.a3Mm2 > 0)) missing.push('volute throat area A3');
  if (!(speedRpm > 0)) missing.push('speed');
  if (missing.length) return { ok: false, missing };

  const double = opts.doubleSuction === true;
  const assumed: string[] = [];
  const d2 = i.d2Mm!;
  const r2 = d2 / 2;
  if (i.t2Mm == null) assumed.push('vane tip thickness t2 = 0');
  let d3 = v.d3Mm;
  if (!(d3 && d3 > d2 * 0.98)) { d3 = d2 * 1.07; assumed.push('cutwater diameter D3 = 1.07 × D2'); }
  let b3 = v.b3Mm;
  if (!(b3 && b3 > 0)) { b3 = i.b2Mm! * 1.75; assumed.push('volute width b3 = 1.75 × b2'); }

  const u2 = (Math.PI * (d2 / 1000) * speedRpm) / 60;
  const slip = wiesnerSlip(i.beta2Deg!, i.z!);
  const a2 = outletAreaMm2(i) * 1e-6;
  const a3 = v.a3Mm2! * 1e-6;
  // Radius of the throat centre: cutwater radius plus half the throat height
  const throatHeight = v.a3Mm2! / throatCount(v) / b3;
  const rThroat = d3 / 2 + throatHeight / 2;
  const tanB2 = Math.tan(rad(i.beta2Deg!));

  // Impeller: Hth = u2/g · (σ·u2 − Q/(A2·tanβ2));  volute: Hth = u2/g · Q/A3 · rThroat/r2
  const voluteSlope = rThroat / r2 / a3;
  const impellerSlope = 1 / (a2 * tanB2);
  const qBep = (slip * u2) / (voluteSlope + impellerSlope); // m³/s
  const hTheory = (u2 * qBep * voluteSlope) / G;
  const hTheory0 = (slip * u2 * u2) / G;

  // Efficiencies depend on specific speed, which depends on head: two passes settle it
  let etaH = 0.88;
  let nq = 0;
  for (let k = 0; k < 4; k++) {
    nq = (speedRpm * Math.sqrt(qBep / (double ? 2 : 1))) / Math.pow(etaH * hTheory, 0.75);
    etaH = gulichHydraulicEfficiency(qBep / (double ? 2 : 1), nq);
  }
  const hBep = etaH * hTheory;
  nq = (speedRpm * Math.sqrt(qBep / (double ? 2 : 1))) / Math.pow(hBep, 0.75);
  const eta = Math.min(gulichEfficiency(qBep / (double ? 2 : 1), nq), etaH - 0.01);
  const hShutoff = Math.max(hBep * 1.02, Math.min(hTheory0, (shutoffHeadCoefficient(nq) * u2 * u2) / (2 * G)));

  // H(Q) = H0 + a·Q + b·Q² through shutoff and best efficiency. The initial slope
  // comes from the loss model Hth(Q) − friction·Q² − shock·(Q − Qbep)², but is not
  // allowed to be positive: the prediction is of a stable (continuously falling) curve.
  const kShock = Math.max(0, hTheory0 - hShutoff) / (qBep * qBep);
  const slope0 = Math.min(0, -(u2 * impellerSlope) / G + 2 * kShock * qBep);
  const curvature = (hBep - hShutoff - slope0 * qBep) / (qBep * qBep);
  const head = (q: number) => hShutoff + slope0 * q + curvature * q * q;

  const curve: PredictedPoint[] = [];
  const steps = 13;
  for (let s = 0; s <= steps; s++) {
    const x = (1.3 * s) / steps;
    const q = x * qBep;
    const h = head(q);
    if (h <= 0) break;
    const e = Math.max(0, eta * (2 * x - x * x));
    const p = x === 0
      ? (RHO * G * hShutoff * qBep) / (2 * eta) / 1000
      : (RHO * G * q * h) / e / 1000;
    curve.push({ q: q * 3600, h, eta: e * 100, p, npshr: npshRequired(i, q * 3600, speedRpm, double) });
  }

  const npshrBep = npshRequired(i, qBep * 3600, speedRpm, double);
  return {
    ok: true,
    prediction: {
      speedRpm, d2Mm: d2, u2, slip,
      qBepM3h: qBep * 3600,
      hBepM: hBep,
      etaBepPct: eta * 100,
      etaHydraulicPct: etaH * 100,
      pBepKw: (RHO * G * qBep * hBep) / eta / 1000,
      hShutoffM: hShutoff,
      npshrBepM: npshrBep,
      nq,
      nsUs: nq * NQ_TO_NS_US,
      nss: npshrBep ? (speedRpm * Math.sqrt(qBep / (double ? 2 : 1))) / Math.pow(npshrBep, 0.75) : null,
      psi: (2 * G * hBep) / (u2 * u2),
      c3: qBep / a3,
      assumed,
      curve,
    },
  };
}

// --- Calibration against test results ------------------------------------------

export interface BepValues { qBepM3h: number | null; hBepM: number | null; etaBepPct: number | null; npshrBepM?: number | null }

export interface Calibration {
  /** Number of tests behind the factors */
  n: number;
  /** tested / predicted, geometric mean over the tests; 1 when no test has the value */
  flow: number;
  head: number;
  efficiency: number;
  npshr: number;
  /** Largest deviation of a single test from the mean factor, percent, over flow and head */
  spreadPct: number;
}

export const NO_CALIBRATION: Calibration = { n: 0, flow: 1, head: 1, efficiency: 1, npshr: 1, spreadPct: 0 };

/** Correction factors from pairs of predicted and tested best efficiency points. */
export function calibrate(pairs: Array<{ predicted: BepValues; tested: BepValues }>): Calibration {
  const ratios = (pick: (b: BepValues) => number | null | undefined) =>
    pairs
      .map(p => { const a = pick(p.tested), b = pick(p.predicted); return a && b && a > 0 && b > 0 ? a / b : null; })
      .filter((r): r is number => r !== null);
  const mean = (rs: number[]) => (rs.length ? Math.exp(rs.reduce((s, r) => s + Math.log(r), 0) / rs.length) : 1);
  const flowR = ratios(b => b.qBepM3h);
  const headR = ratios(b => b.hBepM);
  const flow = mean(flowR);
  const head = mean(headR);
  const spread = Math.max(0, ...flowR.map(r => Math.abs(r / flow - 1)), ...headR.map(r => Math.abs(r / head - 1)));
  return {
    n: Math.max(flowR.length, headR.length),
    flow,
    head,
    efficiency: mean(ratios(b => b.etaBepPct)),
    npshr: mean(ratios(b => b.npshrBepM)),
    spreadPct: spread * 100,
  };
}

/** A prediction corrected by calibration factors. Power follows from flow, head and efficiency. */
export function applyCalibration(p: Prediction, c: Calibration): Prediction {
  if (c.n === 0) return p;
  const eta = (e: number) => Math.min(95, e * c.efficiency);
  const power = (q: number, h: number, e: number, fallback: number) => (e > 0 ? (RHO * G * (q / 3600) * h) / (e / 100) / 1000 : fallback);
  const qBep = p.qBepM3h * c.flow;
  const hBep = p.hBepM * c.head;
  const npshrBep = p.npshrBepM == null ? null : p.npshrBepM * c.npshr;
  const perEye = p.nq > 0 ? Math.pow((p.nq * Math.pow(p.hBepM, 0.75)) / p.speedRpm, 2) / (p.qBepM3h / 3600) : 1; // 1 or 0.5
  return {
    ...p,
    qBepM3h: qBep,
    hBepM: hBep,
    etaBepPct: eta(p.etaBepPct),
    pBepKw: power(qBep, hBep, eta(p.etaBepPct), p.pBepKw),
    hShutoffM: p.hShutoffM * c.head,
    npshrBepM: npshrBep,
    nq: (p.nq * Math.sqrt(c.flow)) / Math.pow(c.head, 0.75),
    nsUs: (p.nsUs * Math.sqrt(c.flow)) / Math.pow(c.head, 0.75),
    nss: npshrBep ? (p.speedRpm * Math.sqrt((qBep / 3600) * perEye)) / Math.pow(npshrBep, 0.75) : null,
    psi: p.psi * c.head,
    c3: p.c3 * c.flow,
    curve: p.curve.map(pt => {
      const q = pt.q * c.flow, h = pt.h * c.head, e = eta(pt.eta);
      return { q, h, eta: e, p: power(q, h, e, (pt.p * c.flow * c.head) / c.efficiency), npshr: pt.npshr == null ? null : pt.npshr * c.npshr };
    }),
  };
}

// --- Design checks ---------------------------------------------------------------

export type CheckStatus = 'ok' | 'advisory' | 'warning' | 'info';
export type CheckUnit = 'ratio' | 'deg' | 'count' | 'velocity' | 'percent' | 'nq';

export interface DesignCheck {
  key: string;
  group: 'Duty' | 'Impeller outlet' | 'Impeller inlet' | 'Volute';
  label: string;
  value: number;
  unit: CheckUnit;
  /** Recommended band, when there is one */
  low: number | null;
  high: number | null;
  status: CheckStatus;
  /** What the value means and what to do when it is out of range */
  note: string;
  /** Where the guidance comes from */
  basis: string;
}

export interface CheckDuty { speedRpm: number; qBepM3h: number; hBepM: number; doubleSuction?: boolean }

function band(value: number, okLow: number, okHigh: number, advLow: number, advHigh: number): CheckStatus {
  if (value >= okLow && value <= okHigh) return 'ok';
  if (value >= advLow && value <= advHigh) return 'advisory';
  return 'warning';
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/**
 * Check an impeller and (optionally) its volute against design guidance at a
 * best efficiency point, which may be tested or predicted. Checks whose inputs
 * are missing are left out.
 */
export function designChecks(i: ImpellerDims, v: VoluteDims | null, duty: CheckDuty): DesignCheck[] {
  const out: DesignCheck[] = [];
  const { speedRpm, qBepM3h, hBepM } = duty;
  const double = duty.doubleSuction === true;
  if (!(speedRpm > 0 && qBepM3h > 0 && hBepM > 0)) return out;
  const q = qBepM3h / 3600;
  const nq = specificSpeed(speedRpm, qBepM3h, hBepM, double);
  const nsUs = nq * NQ_TO_NS_US;

  out.push({
    key: 'nq', group: 'Duty', label: 'Specific speed nq', value: nq, unit: 'nq', low: 10, high: 100,
    status: nq >= 10 && nq <= 100 ? 'info' : 'advisory',
    note: nq >= 10 && nq <= 100
      ? `US specific speed ${Math.round(nsUs)}. Sets the expected proportions in the checks below.`
      : `US specific speed ${Math.round(nsUs)}. Outside the radial-impeller range these charts cover, so read the other checks with care.`,
    basis: 'nq = n·√Q / H^0.75 (rpm, m³/s, m)',
  });

  if (i.d2Mm && i.d2Mm > 0) {
    const u2 = (Math.PI * (i.d2Mm / 1000) * speedRpm) / 60;
    const psi = (2 * G * hBepM) / (u2 * u2);
    const typical = typicalHeadCoefficient(nq);
    out.push({
      key: 'psi', group: 'Duty', label: 'Head coefficient ψ', value: psi, unit: 'ratio',
      low: typical * 0.9, high: typical * 1.1,
      status: band(psi, typical * 0.9, typical * 1.1, typical * 0.8, typical * 1.2),
      note: psi > typical
        ? 'High head for this diameter and speed. Check D2, the speed and the head; a real design this loaded tends to have an unstable (drooping) curve.'
        : 'Low head for this diameter and speed. Check D2, the speed and the head; the impeller may be larger than the duty needs.',
      basis: 'Gülich: ψ = 1.21·e^(−0.77·nq/100) for volute pumps, ψ = 2gH/u2²',
    });
    out.push({
      key: 'u2', group: 'Duty', label: 'Tip speed u2', value: u2, unit: 'velocity', low: null, high: 60,
      status: u2 > 60 ? 'advisory' : 'info',
      note: u2 > 60 ? 'High tip speed: check the impeller material limit and erosion at the cutwater.' : 'Within the range of cast impellers.',
      basis: 'u2 = π·D2·n / 60',
    });

    if (i.b2Mm && i.b2Mm > 0) {
      const ratio = i.b2Mm / i.d2Mm;
      const typ = typicalOutletWidthRatio(nq);
      out.push({
        key: 'b2_d2', group: 'Impeller outlet', label: 'Outlet width b2 / D2', value: ratio, unit: 'ratio',
        low: typ * 0.75, high: typ * 1.25,
        status: band(ratio, typ * 0.75, typ * 1.25, typ * 0.6, typ * 1.4),
        note: ratio > typ
          ? 'Wide outlet for this specific speed: flatter curve and risk of instability at part load.'
          : 'Narrow outlet for this specific speed: steeper curve and more disc friction per unit of flow.',
        basis: 'Gülich: b2/D2 = 0.017 + 0.262·x − 0.08·x² + 0.0093·x³, x = nq/100',
      });
    }
  }

  if (i.beta2Deg && i.beta2Deg > 0) {
    out.push({
      key: 'beta2', group: 'Impeller outlet', label: 'Outlet vane angle β2', value: i.beta2Deg, unit: 'deg', low: 17, high: 27,
      status: band(i.beta2Deg, 17, 27, 15, 35),
      note: i.beta2Deg > 27
        ? 'Steep outlet angle: more head per diameter, but a flatter and possibly drooping curve.'
        : i.beta2Deg < 17 ? 'Shallow outlet angle: steep stable curve, but lower head and long vanes.' : 'In the usual range for a stable curve.',
      basis: 'Common practice 17° to 27° (Stepanoff 22.5°; Gülich 15° to 45° possible)',
    });
  }

  if (i.z && i.z > 0) {
    let note = 'Five to seven vanes is usual for radial impellers.';
    if (i.d1Mm && i.d2Mm && i.beta2Deg && (i.beta1ShroudDeg || i.beta1HubDeg) && i.d2Mm > i.d1Mm) {
      const b1 = i.beta1ShroudDeg && i.beta1HubDeg ? (i.beta1ShroudDeg + i.beta1HubDeg) / 2 : (i.beta1ShroudDeg ?? i.beta1HubDeg)!;
      const zp = 6.5 * ((i.d2Mm + i.d1Mm) / (i.d2Mm - i.d1Mm)) * Math.sin(rad((b1 + i.beta2Deg) / 2));
      note = `Pfleiderer's rule gives ${zp.toFixed(1)} for these diameters and angles.`;
    }
    out.push({
      key: 'z', group: 'Impeller outlet', label: 'Vane count Z', value: i.z, unit: 'count', low: 5, high: 7,
      status: band(i.z, 5, 7, 3, 9),
      note,
      basis: 'Pfleiderer: Z = 6.5·(D2 + D1)/(D2 − D1)·sin((β1 + β2)/2)',
    });
  }

  const inlet = inletState(i, q, speedRpm, double);
  if (inlet) {
    const phi = inlet.c1m / inlet.u1;
    out.push({
      key: 'phi1', group: 'Impeller inlet', label: 'Inlet flow coefficient c1m / u1', value: phi, unit: 'ratio', low: 0.15, high: 0.35,
      status: band(phi, 0.15, 0.35, 0.1, 0.45),
      note: phi < 0.15
        ? 'Large eye for the flow: low NPSHr at best efficiency, but suction recirculation starts close to it.'
        : phi > 0.35 ? 'Small eye for the flow: high inlet velocity raises NPSHr.' : 'Eye diameter suits the flow.',
      basis: 'Gülich: φ1 = 0.2 to 0.3 for standard suction impellers, down to 0.1 for high suction specific speed',
    });

    if (i.beta1ShroudDeg && i.beta1ShroudDeg > 0) {
      const pitchBlock = inletBlockage(i);
      const flowAngle = deg(Math.atan((inlet.c1m * pitchBlock) / inlet.u1));
      const incidence = i.beta1ShroudDeg - flowAngle;
      out.push({
        key: 'incidence', group: 'Impeller inlet', label: 'Incidence at the shroud', value: incidence, unit: 'deg', low: 0, high: 6,
        status: band(incidence, 0, 6, -3, 10),
        note: `Vane angle ${i.beta1ShroudDeg.toFixed(1)}° against a flow angle of ${flowAngle.toFixed(1)}° at best efficiency. `
          + (incidence > 6 ? 'The vane is steeper than the flow: best efficiency of the inlet lies at a higher flow than the volute sets.'
            : incidence < 0 ? 'The flow meets the suction side of the vane: cavitation on the pressure side and a higher NPSHr.'
              : 'A few degrees of positive incidence is the usual target.'),
        basis: 'i1 = β1B − atan(c1m·τ1 / u1), target 0° to 4°',
      });
    }

    const npsh = (1.1 * inlet.c1m * inlet.c1m + 0.2 * inlet.w1sq) / (2 * G);
    const nss = (speedRpm * Math.sqrt(q / (double ? 2 : 1))) / Math.pow(npsh, 0.75);
    out.push({
      key: 'nss', group: 'Impeller inlet', label: 'Suction specific speed (estimated)', value: nss, unit: 'nq', low: null, high: 213,
      status: nss > 213 ? 'advisory' : 'info',
      note: `About ${Math.round(nss * NQ_TO_NS_US / 100) * 100} in US units, from the inlet velocities. `
        + (nss > 213 ? 'Above 11,000 the stable operating range narrows; keep the pump near best efficiency.' : 'Below the 11,000 limit often applied for a wide operating range.'),
      basis: 'NPSHr = 1.1·c1m²/2g + 0.2·w1²/2g; limit of 11,000 (US) after Fraser and Hallam',
    });
  }

  if (i.beta1HubDeg && i.beta1ShroudDeg && i.beta1HubDeg < i.beta1ShroudDeg) {
    out.push({
      key: 'beta1_twist', group: 'Impeller inlet', label: 'Inlet angle, hub minus shroud', value: i.beta1HubDeg - i.beta1ShroudDeg, unit: 'deg', low: 0, high: null,
      status: 'advisory',
      note: 'The hub angle is smaller than the shroud angle. The blade speed is lower at the hub, so the vane angle there is normally larger. Check that the two values are not swapped.',
      basis: 'tan β1 = c1m / u1, with u1 proportional to radius',
    });
  }

  if (v) {
    const diffuser = v.hasDiffuserVanes;
    if (v.d3Mm && i.d2Mm && v.d3Mm > 0) {
      const gap = (100 * (v.d3Mm - i.d2Mm)) / i.d2Mm;
      const min = diffuser ? 3 : 6;
      out.push({
        key: 'gap_b', group: 'Volute', label: diffuser ? 'Diffuser vane clearance (D3 − D2) / D2' : 'Cutwater clearance (D3 − D2) / D2',
        value: gap, unit: 'percent', low: min, high: 12,
        status: gap < min ? 'warning' : gap > 15 ? 'advisory' : 'ok',
        note: gap < min
          ? `Below ${min}%: vane-pass pressure pulsations, noise and cutwater erosion become likely at full diameter.`
          : gap > 15 ? 'Large clearance: quiet, but efficiency suffers from recirculation past the cutwater.' : 'Enough clearance to keep vane-pass pulsations low.',
        basis: `API 610: at least ${min}% of the impeller radius for ${diffuser ? 'diffuser' : 'volute'} designs`,
      });
    }

    if (v.a3Mm2 && v.a3Mm2 > 0) {
      const c3 = q / (v.a3Mm2 * 1e-6);
      const k3 = c3 / Math.sqrt(2 * G * hBepM);
      const typ = stepanoffK3(nsUs);
      out.push({
        key: 'k3', group: 'Volute', label: 'Throat velocity c3 / √(2gH)', value: k3, unit: 'ratio', low: typ * 0.85, high: typ * 1.15,
        status: band(k3, typ * 0.85, typ * 1.15, typ * 0.7, typ * 1.3),
        note: k3 > typ
          ? 'The throat is small for this flow: the volute holds best efficiency below the stated flow. Opening the throat moves it out.'
          : 'The throat is large for this flow: best efficiency will sit at a higher flow than stated.',
        basis: 'Stepanoff volute velocity constant K3 against specific speed (chart values, approximate)',
      });

      if (i.d2Mm && i.b2Mm && i.beta2Deg && i.z) {
        const y = outletNormalAreaMm2(i) / v.a3Mm2;
        out.push({
          key: 'area_ratio', group: 'Volute', label: 'Area ratio, impeller outlet / throat', value: y, unit: 'ratio', low: null, high: null,
          status: 'info',
          note: 'Outlet area between the vanes over the throat area. A larger ratio puts best efficiency at a lower flow and flattens the curve. Use it to compare impeller and volute pairings.',
          basis: 'Anderson area ratio; no single pass band',
        });
      }
    }

    if (v.b3Mm && i.b2Mm && v.b3Mm > 0 && i.b2Mm > 0) {
      const ratio = v.b3Mm / i.b2Mm;
      out.push({
        key: 'b3_b2', group: 'Volute', label: 'Volute width b3 / b2', value: ratio, unit: 'ratio', low: 1.4, high: 2.5,
        status: band(ratio, 1.4, 2.5, 1.15, 4),
        note: ratio < 1.4 ? 'Narrow volute inlet: little room for the shrouds and for impeller axial tolerance.' : ratio > 2.5 ? 'Wide volute inlet: usual only at low specific speed.' : 'Usual proportion.',
        basis: 'Lobanoff and Ross: about 2.0 at low, 1.75 at medium and 1.6 at high specific speed',
      });
    }

    if (i.z && i.z > 0) {
      const cuts = diffuser && v.zD ? v.zD : throatCount(v);
      if (cuts > 1) {
        const common = gcd(i.z, cuts);
        out.push({
          key: 'vane_pass', group: 'Volute', label: diffuser ? 'Impeller vanes and diffuser vanes' : 'Impeller vanes and cutwaters', value: i.z, unit: 'count', low: null, high: null,
          status: common > 1 ? 'warning' : 'ok',
          note: common > 1
            ? `${i.z} vanes with ${cuts} ${diffuser ? 'diffuser vanes' : 'cutwaters'}: ${common} vanes pass at the same instant, which adds their pressure pulses. An odd vane count avoids it.`
            : `${i.z} vanes with ${cuts} ${diffuser ? 'diffuser vanes' : 'cutwaters'}: no two vanes pass at the same instant.`,
          basis: 'Vane counts with a common factor reinforce vane-pass pulsation',
        });
      }
    }
  }
  // A value inside its band needs no diagnosis
  const diagnosed = new Set(['psi', 'b2_d2', 'k3']);
  return out.map(c => (c.status === 'ok' && diagnosed.has(c.key) ? { ...c, note: 'In line with usual practice for this specific speed.' } : c));
}

/** Worst status in a list of checks. */
export function worstStatus(checks: DesignCheck[]): CheckStatus {
  if (checks.some(c => c.status === 'warning')) return 'warning';
  if (checks.some(c => c.status === 'advisory')) return 'advisory';
  return 'ok';
}

// --- Shop modifications -------------------------------------------------------

export const SHOP_MODIFICATIONS = [
  { kind: 'underfile', code: 'VANE_UNDERFILE', category: 'vane', target: 'impeller', label: 'Underfile the vane tips', amount: 'length', amountLabel: 'Metal removed at the tip' },
  { kind: 'eye_enlarge', code: 'EYE_BOREOUT', category: 'eye', target: 'impeller', label: 'Enlarge the eye', amount: 'length', amountLabel: 'Increase in eye diameter' },
  { kind: 'trim', code: 'TRIM_STD', category: 'trim', target: 'impeller', label: 'Trim the diameter', amount: 'length', amountLabel: 'Reduction in diameter' },
  { kind: 'cutwater_chip', code: 'CW_FILE', category: 'cutwater', target: 'volute', label: 'Chip back the cutwater', amount: 'length', amountLabel: 'Throat height added at the cutwater' },
  { kind: 'throat_open', code: 'THROAT_OPEN', category: 'throat', target: 'volute', label: 'Open the throat', amount: 'percent', amountLabel: 'Increase in throat area' },
] as const;

export type ShopModificationKind = (typeof SHOP_MODIFICATIONS)[number]['kind'];

export interface GeometryChange {
  /** Field on the impeller or volute record, e.g. t2Mm */
  field: string;
  label: string;
  unit: 'length' | 'area' | 'deg';
  before: number;
  after: number;
}

export type ModifiedGeometry =
  | { ok: true; impeller: ImpellerDims; volute: VoluteDims; changes: GeometryChange[]; notes: string[] }
  | { ok: false; error: string };

/** The geometry after a shop modification, with the fields that change. */
export function applyShopModification(i: ImpellerDims, v: VoluteDims, kind: ShopModificationKind, amount: number): ModifiedGeometry {
  if (!(amount > 0)) return { ok: false, error: 'Enter an amount above zero' };
  const imp = { ...i };
  const vol = { ...v };
  const changes: GeometryChange[] = [];
  const notes: string[] = [];
  switch (kind) {
    case 'underfile': {
      if (!(i.t2Mm && i.t2Mm > 0)) return { ok: false, error: 'The vane tip thickness t2 is needed to model underfiling' };
      if (!(i.d2Mm && i.beta2Deg && i.z)) return { ok: false, error: 'D2, β2 and Z are needed to model underfiling' };
      const t2 = i.t2Mm - amount;
      if (t2 < 1) return { ok: false, error: `Leaves a tip thinner than 1 mm; the vane is ${i.t2Mm} mm thick` };
      // Stepanoff: the normal distance between vanes grows by the metal removed, and
      // the effective outlet angle grows in proportion to it
      const pitch = (Math.PI * i.d2Mm) / i.z;
      const a2 = pitch * Math.sin(rad(i.beta2Deg)) - i.t2Mm;
      const a2New = a2 + amount;
      const sinNew = Math.min(0.98, Math.sin(rad(i.beta2Deg)) * (a2New / a2));
      imp.t2Mm = t2;
      imp.beta2Deg = deg(Math.asin(sinNew));
      changes.push({ field: 't2Mm', label: 'Vane tip thickness t2', unit: 'length', before: i.t2Mm, after: t2 });
      changes.push({ field: 'beta2Deg', label: 'Effective outlet angle β2', unit: 'deg', before: i.beta2Deg, after: imp.beta2Deg });
      notes.push('Metal is filed from the underside (suction side) of the vane tips over a length of about one vane pitch. Head and best-efficiency flow rise; shutoff head barely changes.');
      if (t2 < i.t2Mm * 0.4) notes.push('More than 60% of the tip thickness is removed. Check the vane strength.');
      break;
    }
    case 'eye_enlarge': {
      if (!(i.d1Mm && i.d1Mm > 0)) return { ok: false, error: 'The eye diameter D1 is needed' };
      const d1 = i.d1Mm + amount;
      if (i.d2Mm && d1 > i.d2Mm * 0.8) return { ok: false, error: 'The eye would be more than 80% of the impeller diameter' };
      imp.d1Mm = d1;
      changes.push({ field: 'd1Mm', label: 'Eye diameter D1', unit: 'length', before: i.d1Mm, after: d1 });
      notes.push('Lower inlet velocity reduces NPSHr at and above best efficiency. The wear ring diameter and leakage grow, and suction recirculation starts at a higher flow.');
      break;
    }
    case 'trim': {
      if (!(i.d2Mm && i.d2Mm > 0)) return { ok: false, error: 'The impeller diameter D2 is needed' };
      const d2 = i.d2Mm - amount;
      if (d2 < i.d2Mm * 0.7) return { ok: false, error: 'More than a 30% trim is outside what this model covers' };
      if (i.d1Mm && d2 <= i.d1Mm * 1.1) return { ok: false, error: 'The trim would reach the eye' };
      imp.d2Mm = d2;
      changes.push({ field: 'd2MaxMm', label: 'Impeller diameter D2', unit: 'length', before: i.d2Mm, after: d2 });
      notes.push('The volute stays the same, so best efficiency moves less than the affinity laws suggest and the cutwater clearance grows.');
      if (d2 < i.d2Mm * 0.8) notes.push('Below 80% of full diameter the prediction loses accuracy.');
      break;
    }
    case 'cutwater_chip': {
      if (!(v.a3Mm2 && v.a3Mm2 > 0)) return { ok: false, error: 'The throat area A3 is needed' };
      const b3 = v.b3Mm ?? (i.b2Mm ? i.b2Mm * 1.75 : null);
      if (!b3) return { ok: false, error: 'The volute width b3 is needed' };
      const added = amount * b3 * throatCount(v);
      if (added > v.a3Mm2 * 0.4) return { ok: false, error: 'Adds more than 40% to the throat area; enter a smaller amount' };
      vol.a3Mm2 = v.a3Mm2 + added;
      changes.push({ field: 'a3Mm2', label: 'Throat area A3', unit: 'area', before: v.a3Mm2, after: vol.a3Mm2 });
      if (v.d3Mm) {
        vol.d3Mm = v.d3Mm + 2 * amount;
        changes.push({ field: 'd3Mm', label: 'Cutwater diameter D3', unit: 'length', before: v.d3Mm, after: vol.d3Mm });
      }
      notes.push('Cutting the tongue back opens the throat: best efficiency moves to a higher flow and the head beyond it rises. The larger cutwater clearance also lowers vane-pass pulsation.');
      break;
    }
    case 'throat_open': {
      if (!(v.a3Mm2 && v.a3Mm2 > 0)) return { ok: false, error: 'The throat area A3 is needed' };
      if (amount > 40) return { ok: false, error: 'More than 40% is outside what this model covers' };
      vol.a3Mm2 = v.a3Mm2 * (1 + amount / 100);
      changes.push({ field: 'a3Mm2', label: 'Throat area A3', unit: 'area', before: v.a3Mm2, after: vol.a3Mm2 });
      notes.push('A larger throat moves best efficiency to a higher flow. Shutoff head is unchanged.');
      break;
    }
  }
  return { ok: true, impeller: imp, volute: vol, changes, notes };
}

export interface ModificationEffect {
  before: Prediction;
  after: Prediction;
  /** after / before */
  ratios: { flow: number; head: number; efficiency: number; power: number; shutoff: number; npshr: number | null };
  changes: GeometryChange[];
  notes: string[];
}

export type ModificationResult = { ok: true; effect: ModificationEffect } | { ok: false; error: string };

/** Predicted effect of a shop modification, as ratios to apply to a tested or predicted curve. */
export function modificationEffect(
  i: ImpellerDims, v: VoluteDims, speedRpm: number, kind: ShopModificationKind, amount: number, opts: PredictOptions = {},
): ModificationResult {
  const modified = applyShopModification(i, v, kind, amount);
  if (!modified.ok) return modified;
  const before = predictPerformance(i, v, speedRpm, opts);
  if (!before.ok) return { ok: false, error: `Missing: ${before.missing.join(', ')}` };
  const after = predictPerformance(modified.impeller, modified.volute, speedRpm, opts);
  if (!after.ok) return { ok: false, error: `Missing: ${after.missing.join(', ')}` };
  const b = before.prediction, a = after.prediction;
  // NPSHr compared at the same flow (the original best efficiency flow)
  const npshBefore = npshRequired(i, b.qBepM3h, speedRpm, opts.doubleSuction);
  const npshAfter = npshRequired(modified.impeller, b.qBepM3h, speedRpm, opts.doubleSuction);
  return {
    ok: true,
    effect: {
      before: b,
      after: a,
      ratios: {
        flow: a.qBepM3h / b.qBepM3h,
        head: a.hBepM / b.hBepM,
        efficiency: a.etaBepPct / b.etaBepPct,
        power: a.pBepKw / b.pBepKw,
        shutoff: a.hShutoffM / b.hShutoffM,
        npshr: npshBefore && npshAfter ? npshAfter / npshBefore : null,
      },
      changes: modified.changes,
      notes: modified.notes,
    },
  };
}

export interface CurvePoint { q: number; h: number; p: number; eta: number; npshr: number }

/**
 * A measured curve after a modification: each point moves by the predicted
 * flow and head ratios (head blends from the shutoff ratio to the best
 * efficiency ratio), efficiency by its ratio, and power follows.
 */
export function applyEffectToCurve(points: CurvePoint[], qBepM3h: number, r: ModificationEffect['ratios']): CurvePoint[] {
  return points.map(pt => {
    const x = qBepM3h > 0 ? Math.min(1, pt.q / qBepM3h) : 1;
    const headRatio = r.shutoff + (r.head - r.shutoff) * x;
    const q = pt.q * r.flow;
    const h = pt.h * headRatio;
    const eta = Math.min(95, pt.eta * r.efficiency);
    const p = pt.q > 0 && pt.eta > 0 ? (pt.p * r.flow * headRatio) / r.efficiency : pt.p * headRatio;
    return { q, h, p, eta, npshr: r.npshr == null ? pt.npshr : pt.npshr * r.npshr };
  });
}

// --- Similar designs ------------------------------------------------------------

export interface DesignCandidate {
  id: string;
  speedRpm: number;
  qBepM3h: number;
  hBepM: number;
  d2Mm: number;
  doubleSuction?: boolean;
}

export interface SimilarTarget { flowM3h: number; headM: number; speedRpm: number }

export interface SimilarMatch<T extends DesignCandidate> {
  candidate: T;
  nq: number;
  /** Candidate nq relative to the target's, percent (0 = the same shape of pump) */
  nqDeviationPct: number;
  /** Size factor that meets the target head at the target speed */
  sizeFactor: number;
  /** Impeller diameter at that size factor */
  d2Mm: number;
  /** Best efficiency flow at that size factor, percent of the target flow */
  flowPctOfTarget: number;
  /** usable as is (by trim), by scaling, or too far in specific speed */
  fit: 'as_is' | 'scale' | 'poor';
}

/**
 * Rank existing designs by how well they would serve a target duty. A design
 * with the same specific speed can be scaled onto the duty exactly; the further
 * its specific speed, the further best efficiency sits from the duty flow.
 */
export function rankSimilarDesigns<T extends DesignCandidate>(candidates: T[], target: SimilarTarget): Array<SimilarMatch<T>> {
  if (!(target.flowM3h > 0 && target.headM > 0 && target.speedRpm > 0)) return [];
  const out: Array<SimilarMatch<T>> = [];
  for (const c of candidates) {
    if (!(c.qBepM3h > 0 && c.hBepM > 0 && c.speedRpm > 0 && c.d2Mm > 0)) continue;
    const eyes = c.doubleSuction ? 2 : 1;
    const nq = specificSpeed(c.speedRpm, c.qBepM3h, c.hBepM, c.doubleSuction);
    const targetNq = (target.speedRpm * Math.sqrt(target.flowM3h / 3600 / eyes)) / Math.pow(target.headM, 0.75);
    const speedRatio = target.speedRpm / c.speedRpm;
    const sizeFactor = Math.sqrt(target.headM / c.hBepM) / speedRatio;
    const flow = c.qBepM3h * Math.pow(sizeFactor, 3) * speedRatio;
    const flowPct = (100 * flow) / target.flowM3h;
    const good = flowPct >= 80 && flowPct <= 125;
    out.push({
      candidate: c,
      nq,
      nqDeviationPct: 100 * (nq / targetNq - 1),
      sizeFactor,
      d2Mm: c.d2Mm * sizeFactor,
      flowPctOfTarget: flowPct,
      // Within trim range of the existing casting: 80% to 100% of its diameter
      fit: !good ? 'poor' : sizeFactor <= 1.0001 && sizeFactor >= 0.8 ? 'as_is' : 'scale',
    });
  }
  return out.sort((a, b) => Math.abs(Math.log(a.flowPctOfTarget / 100)) - Math.abs(Math.log(b.flowPctOfTarget / 100)));
}

/** Pump types whose usual impeller has two eyes. */
export function isDoubleSuctionType(hiTypeCode: string): boolean {
  return standardTypeOf(hiTypeCode) === 'BB1';
}

export interface SizeDesignInput {
  sizeId: string;
  modelId: string;
  modelCode: string;
  familyName: string;
  hiTypeCode: string;
  sizeDesignation: string;
  speedRpm: number;
  stages: number;
  ratedFlowM3h: number;
  /** Total head of all stages */
  ratedHeadM: number;
  ratedEfficiency: number | null;
  impellerDiameterMm: number;
  scaled: boolean;
  impellers: number;
  volutes: number;
  tests: number;
}

export interface SizeDesign extends DesignCandidate, Omit<SizeDesignInput, 'sizeId' | 'ratedFlowM3h' | 'ratedHeadM' | 'impellerDiameterMm' | 'speedRpm'> {}

/** A catalog size as a candidate design: one stage's head, and two eyes for a double suction type. */
export function designCandidate(s: SizeDesignInput): SizeDesign {
  const stages = Math.max(1, Math.round(s.stages) || 1);
  const { sizeId, ratedFlowM3h, ratedHeadM, impellerDiameterMm, ...rest } = s;
  return {
    ...rest,
    id: sizeId,
    stages,
    qBepM3h: ratedFlowM3h,
    hBepM: ratedHeadM / stages,
    d2Mm: impellerDiameterMm,
    doubleSuction: isDoubleSuctionType(s.hiTypeCode),
  };
}

/** Stages a duty needs so that each stage stays at or under a head limit; 1 when no limit applies. */
export function headPerStage(totalHeadM: number, stages: number): number {
  const n = Math.max(1, Math.round(stages) || 1);
  return totalHeadM / n;
}
