// Synthetic performance curves whose SHAPE follows specific speed.
//
// The original generator in performanceCurves.ts gives every pump the same
// parabola. That is acceptable for the three low-Ns sample families but wrong
// for mixed- and axial-flow types, where the head curve is steep and power
// rises toward shutoff (Magnum Opus Appendix A, Section 3.5). This module
// builds H-Q, η-Q, P-Q and NPSHr-Q polynomials from the BEP and Ns.
//
// These are plausible shapes for development data, not test curves. All four
// curves stay polynomial so affinity-law scaling keeps working.

const G = 9.80665;
const M3H_TO_GPM = 4.402868;
const M_TO_FT = 3.280840;

/** Specific speed in US units (rpm, gpm, ft), per stage and per impeller eye. */
export function specificSpeedUs(speedRpm: number, flowM3h: number, headM: number): number {
  return speedRpm * Math.sqrt(flowM3h * M3H_TO_GPM) / Math.pow(headM * M_TO_FT, 0.75);
}

/** NPSH required at BEP from suction specific speed (US units), in metres. */
export function npshrFromNss(speedRpm: number, eyeFlowM3h: number, nssUs: number): number {
  const npshrFt = Math.pow(speedRpm * Math.sqrt(eyeFlowM3h * M3H_TO_GPM) / nssUs, 4 / 3);
  return npshrFt / M_TO_FT;
}

/** Hydraulic power in kW for water at SG 1.0. */
export function shaftPowerKw(flowM3h: number, headM: number, efficiencyPct: number): number {
  return 1000 * G * (flowM3h / 3600) * headM / (efficiencyPct / 100) / 1000;
}

// Shape anchors by specific speed. Linear interpolation between rows.
//   h0   shutoff head / BEP head
//   p0   shutoff power / BEP power
//   s    share of the head drop that is linear in Q (0 = flat near shutoff, 1 = straight line)
//   qMax runout flow / BEP flow (end of the published curve)
//   qMin minimum continuous flow / BEP flow
const SHAPE_ANCHORS: { ns: number; h0: number; p0: number; s: number; qMax: number; qMin: number }[] = [
  { ns: 500,   h0: 1.12, p0: 0.50, s: 0.00, qMax: 1.40, qMin: 0.25 },
  { ns: 1500,  h0: 1.20, p0: 0.52, s: 0.10, qMax: 1.40, qMin: 0.25 },
  { ns: 2500,  h0: 1.28, p0: 0.60, s: 0.20, qMax: 1.35, qMin: 0.30 },
  { ns: 4000,  h0: 1.42, p0: 0.85, s: 0.35, qMax: 1.30, qMin: 0.40 },
  { ns: 6000,  h0: 1.70, p0: 1.15, s: 0.50, qMax: 1.25, qMin: 0.50 },
  { ns: 9000,  h0: 2.20, p0: 1.60, s: 0.60, qMax: 1.20, qMin: 0.60 },
  { ns: 13000, h0: 2.80, p0: 2.10, s: 0.70, qMax: 1.20, qMin: 0.65 },
];

export interface CurveShape { h0: number; p0: number; s: number; qMax: number; qMin: number }

export function shapeForNs(ns: number): CurveShape {
  const a = SHAPE_ANCHORS;
  if (ns <= a[0].ns) return a[0];
  if (ns >= a[a.length - 1].ns) return a[a.length - 1];
  const i = a.findIndex(row => row.ns >= ns);
  const lo = a[i - 1], hi = a[i];
  const t = (ns - lo.ns) / (hi.ns - lo.ns);
  const mix = (x: number, y: number) => x + (y - x) * t;
  return { h0: mix(lo.h0, hi.h0), p0: mix(lo.p0, hi.p0), s: mix(lo.s, hi.s), qMax: mix(lo.qMax, hi.qMax), qMin: mix(lo.qMin, hi.qMin) };
}

/** Least-squares polynomial fit (normal equations, Gaussian elimination). */
function polyFit(xs: number[], ys: number[], degree: number): number[] {
  const n = degree + 1;
  const A = Array.from({ length: n }, () => new Array<number>(n + 1).fill(0));
  for (let k = 0; k < xs.length; k++) {
    const pow = Array.from({ length: 2 * n - 1 }, (_, e) => Math.pow(xs[k], e));
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) A[i][j] += pow[i + j];
      A[i][n] += pow[i] * ys[k];
    }
  }
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(A[r][col]) > Math.abs(A[pivot][col])) pivot = r;
    [A[col], A[pivot]] = [A[pivot], A[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = A[r][col] / A[col][col];
      for (let c = col; c <= n; c++) A[r][c] -= f * A[col][c];
    }
  }
  return A.map((row, i) => row[n] / row[i]);
}

export interface ShapedCurves {
  shape: CurveShape;
  /** Coefficients in ascending powers of Q (m³/h). */
  HQ: number[];
  EQ: number[];
  PQ: number[];
  NPSHR: number[];
  qMaxM3h: number;
  qMinM3h: number;
  /** Largest shaft power anywhere on the published curve, kW. */
  maxPowerKw: number;
}

/**
 * Build the four polynomials for one pump size.
 *
 * With x = Q / Q_bep:
 *   H(x)/H_bep     = h0 − s·(h0−1)·x − (1−s)·(h0−1)·x²           passes through (1, 1)
 *   η(x)/η_bep     = a·x + b·x² + c·x³,  b = −1−2c, a = 2+c      zero at shutoff, peak of 1 at x = 1
 *   P(x)/P_bep     = [H(x)/H_bep] / (a + b·x + c·x²)             i.e. P = ρgQH/η exactly
 *   NPSHr(x)/NPSHr = 0.55 − 0.35·x + 0.80·x²                     shallow minimum near 20 % flow
 *
 * `a` is chosen so that shutoff power equals p0·P_bep (a = h0/p0, capped so
 * the efficiency cubic has no second hump inside the curve). Power is then
 * fitted with a cubic so it stays a polynomial; the fit follows ρgQH/η to
 * within about 1 %.
 */
export function buildShapedCurves(opts: {
  flowM3h: number;
  headM: number;
  efficiencyPct: number;
  npshrM: number;
  nsUs: number;
}): ShapedCurves {
  const { flowM3h: qb, headM: hb, efficiencyPct: eb, npshrM, nsUs } = opts;
  const shape = shapeForNs(nsUs);
  const pb = shaftPowerKw(qb, hb, eb);

  const dh = shape.h0 - 1;
  const hNorm = [shape.h0, -shape.s * dh, -(1 - shape.s) * dh];

  const a = Math.min(2.3, shape.h0 / shape.p0);
  const c = a - 2;
  const b = -1 - 2 * c;
  const eNorm = [0, a, b, c];

  const h = (x: number) => hNorm[0] + hNorm[1] * x + hNorm[2] * x * x;
  const pOverPb = (x: number) => h(x) / (a + b * x + c * x * x);
  const xs: number[] = [];
  for (let x = 0; x <= shape.qMax + 1e-9; x += 0.05) xs.push(x);
  const pNorm = polyFit(xs, xs.map(pOverPb), 3);
  const pFit = (x: number) => pNorm.reduce((sum, k, i) => sum + k * Math.pow(x, i), 0);

  const nNorm = [0.55, -0.35, 0.80];
  const denorm = (norm: number[], scale: number) => norm.map((k, i) => k * scale / Math.pow(qb, i));

  return {
    shape,
    HQ: denorm(hNorm, hb),
    EQ: denorm(eNorm, eb),
    PQ: denorm(pNorm, pb),
    NPSHR: denorm(nNorm, npshrM),
    qMaxM3h: qb * shape.qMax,
    qMinM3h: qb * shape.qMin,
    maxPowerKw: Math.max(...xs.map(pFit)) * pb,
  };
}
