import { evalPoly, fitPolynomial } from './polyfit.js';

/**
 * Acceptance of a factory performance test against a guarantee point, after
 * ANSI/HI 14.6 (ISO 9906). Tolerances are fractions of the guaranteed value.
 * Flow and head: the test head curve must cross the tolerance cross drawn
 * through the guarantee point (its vertical head bar or its horizontal flow
 * bar). Power and efficiency are read where the test curve meets the straight
 * line from the origin through the guarantee point. Pure and metric.
 */
export interface Grade {
  code: string;
  flow: [number, number];
  head: [number, number];
  /** Upper limit on power; lower limit on efficiency (as a negative fraction). */
  power: number;
  efficiency: number;
  note: string;
}

export const GRADES: Grade[] = [
  { code: '1B', flow: [-0.05, 0.05], head: [-0.03, 0.03], power: 0.04, efficiency: -0.03, note: 'Tight, both ways' },
  { code: '1E', flow: [-0.05, 0.05], head: [-0.03, 0.03], power: 0.04, efficiency: 0, note: 'Tight, no efficiency shortfall' },
  { code: '1U', flow: [0, 0.10], head: [0, 0.06], power: 0.10, efficiency: 0, note: 'No shortfall in flow, head or efficiency' },
  { code: '2B', flow: [-0.08, 0.08], head: [-0.05, 0.05], power: 0.08, efficiency: -0.05, note: 'General industry, both ways' },
  { code: '2U', flow: [0, 0.16], head: [0, 0.10], power: 0.16, efficiency: -0.05, note: 'No shortfall in flow or head' },
  { code: '3B', flow: [-0.09, 0.09], head: [-0.07, 0.07], power: 0.09, efficiency: -0.07, note: 'Widest band' },
];

export interface TestPoint { q: number; h: number; p: number | null }
export interface Guarantee { q: number; h: number; efficiency: number | null; power: number | null }

export interface TestCurves {
  head: number[];
  power: number[] | null;
  qMin: number; qMax: number;
}

/** Rows of flow, head and optionally power; header rows and blanks are skipped. */
export function parseTestRows(text: string): { q: number; h: number; p: number | null }[] {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    const cells = line.trim().split(/[\t;]+|,\s*|\s+/).filter(Boolean).map(Number);
    if (cells.length < 2 || !isFinite(cells[0]) || !isFinite(cells[1])) continue;
    rows.push({ q: cells[0], h: cells[1], p: cells.length > 2 && isFinite(cells[2]) && cells[2] > 0 ? cells[2] : null });
  }
  return rows;
}

/** Smooth curves through the test points: cubic when there are enough points, lower order otherwise. */
export function fitTest(points: TestPoint[]): TestCurves | null {
  const distinct = new Set(points.map(p => p.q)).size;
  if (distinct < 3) return null;
  const degree = Math.min(3, distinct - 1);
  const head = fitPolynomial(points.map(p => [p.q, p.h]), degree)?.coefficients;
  if (!head) return null;
  const withPower = points.filter(p => p.p != null);
  const pd = Math.min(3, new Set(withPower.map(p => p.q)).size - 1);
  const power = pd >= 2 ? fitPolynomial(withPower.map(p => [p.q, p.p as number]), pd)?.coefficients ?? null : null;
  const qs = points.map(p => p.q);
  return { head, power, qMin: Math.min(...qs), qMax: Math.max(...qs) };
}

/** Root of f on [lo, hi] by bisection; null when f does not change sign. */
function root(f: (x: number) => number, lo: number, hi: number): number | null {
  // Scan first: the curve may cross more than once and we want a crossing inside the tested range.
  const n = 200;
  let a = lo, fa = f(lo);
  for (let i = 1; i <= n; i++) {
    const b = lo + ((hi - lo) * i) / n, fb = f(b);
    if (fa === 0) return a;
    if (fa * fb < 0) {
      let x0 = a, x1 = b, f0 = fa;
      for (let k = 0; k < 60; k++) {
        const m = (x0 + x1) / 2, fm = f(m);
        if (f0 * fm <= 0) x1 = m; else { x0 = m; f0 = fm; }
      }
      return (x0 + x1) / 2;
    }
    a = b; fa = fb;
  }
  return null;
}

/** Shaft power in kW for water-like fluid: rho g Q H / efficiency. */
export const hydraulicKw = (qM3h: number, hM: number, sg = 1) => (sg * 9.80665 * qM3h * hM) / 3600;

export interface Measured {
  /** Test head at the guaranteed flow, and test flow at the guaranteed head; null when off the tested range. */
  headAtQ: number | null;
  flowAtH: number | null;
  /** Where the test curve meets the line from the origin through the guarantee point. */
  ray: { q: number; h: number } | null;
  efficiency: number | null;
  power: number | null;
}

export function measure(curves: TestCurves, g: Guarantee, sg = 1): Measured {
  const H = (q: number) => evalPoly(curves.head, q);
  const inRange = g.q >= curves.qMin && g.q <= curves.qMax;
  const headAtQ = inRange ? H(g.q) : null;
  const flowAtH = root(q => H(q) - g.h, curves.qMin, curves.qMax);
  const slope = g.h / g.q;
  const rq = root(q => H(q) - slope * q, curves.qMin, curves.qMax);
  const ray = rq != null ? { q: rq, h: H(rq) } : null;
  const power = ray && curves.power ? evalPoly(curves.power, ray.q) : null;
  const efficiency = ray && power && power > 0 ? (hydraulicKw(ray.q, ray.h, sg) / power) * 100 : null;
  return { headAtQ, flowAtH, ray, efficiency, power };
}

export interface Verdict {
  grade: Grade;
  /** Deviations as fractions of the guaranteed value; null when not measured or not guaranteed. */
  head: { dev: number; ok: boolean } | null;
  flow: { dev: number; ok: boolean } | null;
  efficiency: { dev: number; ok: boolean } | null;
  power: { dev: number; ok: boolean } | null;
  /** Flow and head pass when either bar of the tolerance cross is met. */
  hydraulicOk: boolean | null;
  pass: boolean | null;
}

export function judge(m: Measured, g: Guarantee, grade: Grade): Verdict {
  const eps = 1e-9;
  const within = (dev: number, [lo, hi]: [number, number]) => dev >= lo - eps && dev <= hi + eps;
  const head = m.headAtQ != null ? { dev: m.headAtQ / g.h - 1, ok: false } : null;
  if (head) head.ok = within(head.dev, grade.head);
  const flow = m.flowAtH != null ? { dev: m.flowAtH / g.q - 1, ok: false } : null;
  if (flow) flow.ok = within(flow.dev, grade.flow);
  const hydraulicOk = head == null && flow == null ? null : !!(head?.ok || flow?.ok);
  const efficiency = m.efficiency != null && g.efficiency != null && g.efficiency > 0
    ? { dev: m.efficiency / g.efficiency - 1, ok: m.efficiency / g.efficiency - 1 >= grade.efficiency - eps } : null;
  const power = m.power != null && g.power != null && g.power > 0
    ? { dev: m.power / g.power - 1, ok: m.power / g.power - 1 <= grade.power + eps } : null;
  const pass = hydraulicOk == null ? null : hydraulicOk && (efficiency?.ok ?? true) && (power?.ok ?? true);
  return { grade, head, flow, efficiency, power, hydraulicOk, pass };
}
