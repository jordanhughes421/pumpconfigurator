// System curves: where one or several pumps run against the piping.
//
// The system needs  H = static head + k * Q^2  at a total flow Q. Pumps of the same
// size run alone, side by side (parallel: flows add at the same head) or one after
// the other (series: heads add at the same flow), at full or reduced speed. Reduced
// speed follows the affinity laws: flow with speed, head with speed squared, power
// with speed cubed, efficiency unchanged along the scaled curve.
//
// Pure functions, metric (m3/h, m, kW). They work on any curve representation because
// the pump curve is only ever evaluated, never rewritten.

import type { CurveSet } from './types.js';
import { evaluateCurve } from './curveEngine.js';
import { classifyOperatingRegion, findBepFlow } from './operatingPoint.js';

export const ARRANGEMENTS = ['single', 'parallel', 'series'] as const;
export type Arrangement = (typeof ARRANGEMENTS)[number];

export const MAX_SYSTEM_PUMPS = 6;

export interface SystemInputs {
  /** Lift and pressure difference with no flow, m */
  staticHeadM: number;
  /** Friction loss at the design flow, m */
  frictionHeadM: number;
  /** The static head varies by plus or minus this much, m (tank levels, seasons) */
  staticRangeM: number;
  arrangement: Arrangement;
  /** Pumps of this size installed and able to run together; 1 for a single pump */
  pumps: number;
  /** The pumps run on variable speed drives */
  variableSpeed: boolean;
  /** Lowest speed the drive is allowed to run at, % of full speed */
  minSpeedPct: number;
}

/** The system a pump is assumed to run against until one is typed: half the duty head static. */
export function defaultSystemInputs(dutyHeadM: number): SystemInputs {
  const staticHeadM = Math.round(dutyHeadM * 5) / 10;
  return {
    staticHeadM,
    frictionHeadM: Math.round((dutyHeadM - staticHeadM) * 10) / 10,
    staticRangeM: 0,
    arrangement: 'single',
    pumps: 1,
    variableSpeed: false,
    minSpeedPct: 50,
  };
}

/** Validate a system sent by a client. */
export function parseSystemInputs(raw: unknown): { error: string } | { inputs: SystemInputs } {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'The system curve must be an object' };
  const r = raw as Record<string, unknown>;
  const num = (key: string, label: string, min: number, max: number, fallback?: number): number | string => {
    const v = r[key];
    if (v === undefined || v === null) return fallback ?? `${label} is required`;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) return `${label} must be a number from ${min} to ${max}`;
    return v;
  };
  const staticHeadM = num('staticHeadM', 'Static head', -1000, 10000);
  if (typeof staticHeadM === 'string') return { error: staticHeadM };
  const frictionHeadM = num('frictionHeadM', 'Friction loss', 0, 10000);
  if (typeof frictionHeadM === 'string') return { error: frictionHeadM };
  const staticRangeM = num('staticRangeM', 'Static head variation', 0, 10000, 0);
  if (typeof staticRangeM === 'string') return { error: staticRangeM };
  const minSpeedPct = num('minSpeedPct', 'Lowest speed', 10, 100, 50);
  if (typeof minSpeedPct === 'string') return { error: minSpeedPct };
  const arrangement = r.arrangement === undefined || r.arrangement === null ? 'single' : r.arrangement;
  if (!ARRANGEMENTS.includes(arrangement as Arrangement)) return { error: `Arrangement must be one of: ${ARRANGEMENTS.join(', ')}` };
  let pumps = 1;
  if (arrangement !== 'single') {
    const p = r.pumps;
    if (typeof p !== 'number' || !Number.isInteger(p) || p < 2 || p > MAX_SYSTEM_PUMPS) {
      return { error: `Pumps must be a whole number from 2 to ${MAX_SYSTEM_PUMPS} for pumps in ${arrangement}` };
    }
    pumps = p;
  }
  if (r.variableSpeed !== undefined && r.variableSpeed !== null && typeof r.variableSpeed !== 'boolean') {
    return { error: 'Variable speed must be yes or no' };
  }
  return {
    inputs: {
      staticHeadM, frictionHeadM, staticRangeM, minSpeedPct,
      arrangement: arrangement as Arrangement,
      pumps,
      variableSpeed: r.variableSpeed === true,
    },
  };
}

/** A saved system, or null when the stored value is missing or no longer valid. */
export function readSystemInputs(raw: unknown): SystemInputs | null {
  if (raw === null || raw === undefined) return null;
  const parsed = parseSystemInputs(raw);
  return 'error' in parsed ? null : parsed.inputs;
}

/** Flow the whole system is designed for: every parallel pump at its duty flow. */
export function systemDesignFlow(sys: Pick<SystemInputs, 'arrangement' | 'pumps'>, dutyFlowM3h: number): number {
  return sys.arrangement === 'parallel' ? dutyFlowM3h * sys.pumps : dutyFlowM3h;
}

/** Head the whole system is designed for at the design flow. */
export function systemDesignHead(sys: Pick<SystemInputs, 'staticHeadM' | 'frictionHeadM'>): number {
  return sys.staticHeadM + sys.frictionHeadM;
}

/** k in H = static + k * Q^2, from the friction loss at the design flow. */
export function frictionCoefficient(sys: Pick<SystemInputs, 'frictionHeadM' | 'arrangement' | 'pumps'>, dutyFlowM3h: number): number {
  const q = systemDesignFlow(sys, dutyFlowM3h);
  return q > 0 ? Math.max(0, sys.frictionHeadM) / (q * q) : 0;
}

export function systemHead(staticHeadM: number, k: number, flowM3h: number): number {
  return staticHeadM + k * flowM3h * flowM3h;
}

/**
 * The system as one pump of the set sees it when all of them run: the static head and
 * friction coefficient to draw against a single pump's curve.
 */
export function perPumpSystem(sys: SystemInputs, dutyFlowM3h: number): { staticHeadM: number; k: number } {
  const k = frictionCoefficient(sys, dutyFlowM3h);
  if (sys.arrangement === 'parallel') return { staticHeadM: sys.staticHeadM, k: k * sys.pumps * sys.pumps };
  if (sys.arrangement === 'series') return { staticHeadM: sys.staticHeadM / sys.pumps, k: k / sys.pumps };
  return { staticHeadM: sys.staticHeadM, k };
}

export interface BankState {
  /** Pumps running */
  running: number;
  arrangement: Arrangement;
  /** Speed as a fraction of the curve's speed; 1 = full speed */
  speedRatio: number;
}

const inParallel = (b: BankState) => (b.arrangement === 'parallel' ? b.running : 1);
const inSeries = (b: BankState) => (b.arrangement === 'series' ? b.running : 1);

/** Total flow range the running pumps cover at this speed. */
export function bankFlowRange(curves: CurveSet, bank: BankState): { min: number; max: number } {
  const f = inParallel(bank) * bank.speedRatio;
  return { min: curves.HQ.valid_q_min * f, max: curves.HQ.valid_q_max * f };
}

/** Head of the running pumps together at a total flow; NaN outside their curve. */
export function bankHead(curves: CurveSet, bank: BankState, totalFlowM3h: number): number {
  const r = bank.speedRatio;
  // Flow of one pump, moved back to the full-speed curve
  const q = totalFlowM3h / (inParallel(bank) * r);
  return inSeries(bank) * r * r * evaluateCurve(curves.HQ, clampToCurve(curves, q));
}

// Rounding at the ends of the range must not turn a valid point into NaN
function clampToCurve(curves: CurveSet, q: number): number {
  const { valid_q_min: lo, valid_q_max: hi } = curves.HQ;
  const eps = 1e-9 * Math.max(1, hi);
  if (q < lo && q > lo - eps) return lo;
  if (q > hi && q < hi + eps) return hi;
  return q;
}

export type NoPointReason =
  /** The pumps cannot lift the static head at this speed, so nothing flows */
  | 'no_flow'
  /** The pumps still make more head than the system needs at the end of their curve */
  | 'past_end_of_curve';

export interface SystemPoint {
  running: number;
  speed_pct: number;
  speed_rpm: number;
  /** Total flow through the system */
  flow_m3h: number;
  /** Head across the whole set of pumps */
  head_m: number;
  /** Flow and head of each pump */
  pump_flow_m3h: number;
  pump_head_m: number;
  efficiency_pct: number;
  /** Shaft power of each pump, with specific gravity */
  pump_power_kw: number;
  total_power_kw: number;
  npshr_m: number;
  pct_of_bep: number;
  operating_region: 'POR' | 'AOR' | 'outside';
}

export type SystemSolution =
  | { point: SystemPoint; reason: null }
  | { point: null; reason: NoPointReason };

export interface SolveOptions {
  staticHeadM: number;
  k: number;
  /** Specific gravity, for power */
  sg?: number;
  /** BEP flow of one pump at full speed; found from the efficiency curve when left out */
  bepFlowM3h?: number | null;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/** Everything about one pump of the set when the set delivers this total flow. */
export function pointAtFlow(curves: CurveSet, bank: BankState, totalFlowM3h: number, opts: Pick<SolveOptions, 'sg' | 'bepFlowM3h'> = {}): SystemPoint | null {
  const r = bank.speedRatio;
  const pumpFlow = totalFlowM3h / inParallel(bank);
  const q0 = clampToCurve(curves, pumpFlow / r);
  const h0 = evaluateCurve(curves.HQ, q0);
  if (!Number.isFinite(h0)) return null;
  const pumpHead = r * r * h0;
  const power = r * r * r * evaluateCurve(curves.PQ, q0) * (opts.sg ?? 1);
  const bep0 = opts.bepFlowM3h ?? findBepFlow(curves) ?? curves.HQ.valid_q_max / 1.4;
  const pct = bep0 > 0 ? (q0 / bep0) * 100 : 0;
  return {
    running: bank.running,
    speed_pct: r2(r * 100),
    speed_rpm: Math.round(curves.speed_rpm * r),
    flow_m3h: r2(totalFlowM3h),
    head_m: r2(pumpHead * inSeries(bank)),
    pump_flow_m3h: r2(pumpFlow),
    pump_head_m: r2(pumpHead),
    efficiency_pct: r2(evaluateCurve(curves.EQ, q0)),
    pump_power_kw: r2(power),
    total_power_kw: r2(power * bank.running),
    npshr_m: r2(r * r * evaluateCurve(curves.NPSHR, q0)),
    pct_of_bep: r2(pct),
    operating_region: classifyOperatingRegion(pct),
  };
}

/** Where the running pumps meet the system curve. */
export function solveSystem(curves: CurveSet, bank: BankState, opts: SolveOptions): SystemSolution {
  const { min, max } = bankFlowRange(curves, bank);
  const f = (q: number) => bankHead(curves, bank, q) - systemHead(opts.staticHeadM, opts.k, q);
  let lo = min;
  let hi = max;
  const fLo = f(lo);
  const fHi = f(hi);
  if (!Number.isFinite(fLo) || !Number.isFinite(fHi)) return { point: null, reason: 'no_flow' };
  if (fLo < 0) {
    // Below the system curve at the lowest flow. A curve with a rising start may still cross further out.
    const steps = 40;
    let found = false;
    for (let i = 1; i <= steps; i++) {
      const q = min + ((max - min) * i) / steps;
      if (f(q) >= 0) { lo = q; found = true; break; }
    }
    if (!found) return { point: null, reason: 'no_flow' };
  }
  if (f(hi) > 0) return { point: null, reason: 'past_end_of_curve' };
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 0) lo = mid; else hi = mid;
  }
  const point = pointAtFlow(curves, bank, (lo + hi) / 2, opts);
  return point ? { point, reason: null } : { point: null, reason: 'no_flow' };
}

/** One row per number of pumps running, 1 to all of them, at full speed. */
export function stagingPoints(curves: CurveSet, sys: SystemInputs, dutyFlowM3h: number, opts: Pick<SolveOptions, 'sg' | 'bepFlowM3h'> = {}): Array<{ running: number } & SystemSolution> {
  const k = frictionCoefficient(sys, dutyFlowM3h);
  const rows: Array<{ running: number } & SystemSolution> = [];
  for (let n = 1; n <= sys.pumps; n++) {
    rows.push({ running: n, ...solveSystem(curves, { running: n, arrangement: sys.arrangement, speedRatio: 1 }, { staticHeadM: sys.staticHeadM, k, ...opts }) });
  }
  return rows;
}

/** Speeds shown in the variable speed table: 100 % down to the lowest allowed, in steps of 10. */
export function speedSteps(minSpeedPct: number): number[] {
  const steps: number[] = [];
  for (let p = 100; p > minSpeedPct + 1e-9; p -= 10) steps.push(p);
  steps.push(Math.round(minSpeedPct));
  return [...new Set(steps)];
}

/** All pumps running at each speed step. */
export function speedPoints(curves: CurveSet, sys: SystemInputs, dutyFlowM3h: number, opts: Pick<SolveOptions, 'sg' | 'bepFlowM3h'> = {}): Array<{ speed_pct: number } & SystemSolution> {
  const k = frictionCoefficient(sys, dutyFlowM3h);
  return speedSteps(sys.minSpeedPct).map(pct => ({
    speed_pct: pct,
    ...solveSystem(curves, { running: sys.pumps, arrangement: sys.arrangement, speedRatio: pct / 100 }, { staticHeadM: sys.staticHeadM, k, ...opts }),
  }));
}

/**
 * The speed below which the pumps no longer lift the static head, as a fraction of
 * full speed. Null when there is no static head to lift (flow continues at any speed).
 */
export function noFlowSpeedRatio(curves: CurveSet, sys: Pick<SystemInputs, 'staticHeadM' | 'arrangement' | 'pumps'>): number | null {
  if (!(sys.staticHeadM > 0)) return null;
  // Highest head on the full-speed curve; usually at shut-off
  let top = -Infinity;
  const { valid_q_min: lo, valid_q_max: hi } = curves.HQ;
  for (let i = 0; i <= 50; i++) {
    const h = evaluateCurve(curves.HQ, lo + ((hi - lo) * i) / 50);
    if (Number.isFinite(h) && h > top) top = h;
  }
  const series = sys.arrangement === 'series' ? sys.pumps : 1;
  if (!(top > 0)) return null;
  return Math.sqrt(sys.staticHeadM / (series * top));
}

export interface SpeedForFlow {
  /** The running pumps at the speed that puts the system exactly on the wanted flow */
  point: SystemPoint;
  /**
   * Power of all running pumps at full speed with the flow held back by a valve to the
   * same flow; null when that flow is off the full-speed curve.
   */
  throttled_power_kw: number | null;
  /** Share of the throttled power saved by slowing down instead, 0 to 100 */
  saving_pct: number | null;
}

/**
 * The speed at which the running pumps deliver a wanted total flow against the system.
 * Null when no speed from 10 % to 120 % does it.
 */
export function speedForFlow(curves: CurveSet, bank: Omit<BankState, 'speedRatio'>, targetFlowM3h: number, opts: SolveOptions): SpeedForFlow | null {
  if (!(targetFlowM3h > 0)) return null;
  const need = systemHead(opts.staticHeadM, opts.k, targetFlowM3h);
  // Head of the pumps at the target flow rises with speed; off the curve counts as too slow or too fast
  const g = (r: number) => {
    const { min, max } = bankFlowRange(curves, { ...bank, speedRatio: r });
    if (targetFlowM3h > max) return -1;
    if (targetFlowM3h < min) return 1;
    return bankHead(curves, { ...bank, speedRatio: r }, targetFlowM3h) - need;
  };
  let lo = 0.1;
  let hi = 1.2;
  if (g(lo) > 0 || g(hi) < 0) return null;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (g(mid) < 0) lo = mid; else hi = mid;
  }
  const point = pointAtFlow(curves, { ...bank, speedRatio: hi }, targetFlowM3h, opts);
  if (!point) return null;
  const full = pointAtFlow(curves, { ...bank, speedRatio: 1 }, targetFlowM3h, opts);
  // Throttling only makes sense when the pumps make more head than the system needs
  const throttled = full && full.head_m >= need - 0.005 ? full.total_power_kw : null;
  return {
    point,
    throttled_power_kw: throttled,
    saving_pct: throttled && throttled > 0 ? r2(Math.max(0, (1 - point.total_power_kw / throttled) * 100)) : null,
  };
}

/** Points of a curve of the running pumps for drawing: total flow against head. */
export function bankCurvePoints(curves: CurveSet, bank: BankState, steps = 80): Array<[number, number]> {
  const { min, max } = bankFlowRange(curves, bank);
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const q = min + ((max - min) * i) / steps;
    const h = bankHead(curves, bank, q);
    if (Number.isFinite(h)) pts.push([q, h]);
  }
  return pts;
}
