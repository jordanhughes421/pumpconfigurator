import { evaluateCurve } from './curveEngine.js';
import { evalPoly } from './polyfit.js';
import { fitTest } from './testAcceptance.js';
import type { CurveCoefficients } from './types.js';

/**
 * Test readings of an impeller and volute against the predicted (catalog) head
 * curve. The curve is scaled to the test's speed and diameter by the API
 * (GET /api/curves/:sizeId/scaled); this file only decides what to ask for and
 * reads the deviations. Pure and metric.
 */

/** How far tested head may be from the predicted head, either way, as a fraction. */
export const DEVIATION_BANDS = { close: 0.03, fair: 0.05 } as const;

/** What GET /api/curves/:sizeId/scaled accepts for speed, rpm. */
const SPEED_RANGE = { min: 100, max: 10000 };
/** A trim ratio is stored rounded, so a diameter worked out from it may land just past the limits. */
const DIAMETER_ROUNDING = 0.005;

export type DeviationBand = 'close' | 'fair' | 'outside';

/** Which band a deviation is in; a value on the limit is inside it. */
export function deviationBand(dev: number): DeviationBand {
  const d = Math.abs(dev) - 1e-9;
  return d <= DEVIATION_BANDS.close ? 'close' : d <= DEVIATION_BANDS.fair ? 'fair' : 'outside';
}

// --- The condition to predict at ------------------------------------------------

/** Why a prediction is not at the condition of the test. */
export type ApproximateReason = 'no_speed' | 'speed_out_of_range' | 'no_trim' | 'trim_out_of_range' | 'before_trim_unknown';

export interface TestCondition {
  /** Speed and diameter to scale to; null = leave the catalog curve as it is. */
  speed_rpm: number | null;
  diameter_mm: number | null;
  /** Empty when the prediction is at the speed and diameter of the test. */
  approximate: ApproximateReason[];
}

export interface TestRecord {
  speed_rpm: number | null;
  /** Diameter as tested, after the modifications. */
  d2_mm: number | null;
  /** Diameter as tested over the full diameter. */
  trim_ratio: number | null;
  /** Full diameter of the impeller. */
  full_d2_mm: number | null;
  /** Modification codes in the order they were made; the last one lies between the two series. */
  modifications: string[];
}

const positive = (v: number | null): number | null => (v != null && Number.isFinite(v) && v > 0 ? v : null);
const isTrim = (code: string) => /^TRIM(_|$)/i.test(code);

/**
 * The speed and diameter to predict each series at. The record holds the
 * diameter after the work. When the last modification was the trim, the
 * readings before it were taken at the full diameter, known from the trim ratio.
 * An impeller below full diameter with no trim listed was cut at a time nobody
 * recorded, so the diameter of the readings before is not known either.
 */
export function testConditions(t: TestRecord, limits: { min_mm: number; max_mm: number }): { before: TestCondition; after: TestCondition } {
  const speed = positive(t.speed_rpm);
  const speedOk = speed != null && speed >= SPEED_RANGE.min && speed <= SPEED_RANGE.max;
  const ratio = positive(t.trim_ratio);
  const full = positive(t.full_d2_mm);
  const d2 = positive(t.d2_mm) ?? (ratio && full ? ratio * full : null);

  const at = (diameter: number | null, missing: ApproximateReason): TestCondition => {
    const approximate: ApproximateReason[] = speedOk ? [] : [speed == null ? 'no_speed' : 'speed_out_of_range'];
    let d: number | null = null;
    if (diameter == null) approximate.push(missing);
    else if (diameter < limits.min_mm * (1 - DIAMETER_ROUNDING) || diameter > limits.max_mm * (1 + DIAMETER_ROUNDING)) approximate.push('trim_out_of_range');
    else d = Math.min(Math.max(diameter, limits.min_mm), limits.max_mm);
    return { speed_rpm: speedOk ? speed : null, diameter_mm: d, approximate };
  };

  const mods = t.modifications;
  const trimmedLast = mods.length > 0 && isTrim(mods[mods.length - 1]);
  const trims = mods.filter(isTrim).length;
  const unlisted = trims === 0 && ratio != null && ratio < 1 - DIAMETER_ROUNDING;
  const before = trimmedLast ? (trims === 1 && d2 && ratio ? d2 / ratio : null) : unlisted ? null : d2;
  return { before: at(before, trimmedLast || unlisted ? 'before_trim_unknown' : 'no_trim'), after: at(d2, 'no_trim') };
}

/**
 * The size whose curve to start from: the smallest one the tested diameter can
 * be trimmed from, else the largest; between equals, the nearest speed.
 */
export function sizeForTest<T extends { impeller_mm: number; speed_rpm: number }>(sizes: T[], diameter: number | null, speed: number | null): T | null {
  const gap = (s: T) => (speed ? Math.abs(s.speed_rpm - speed) : 0);
  const covers = diameter ? sizes.filter(s => s.impeller_mm >= diameter * (1 - DIAMETER_ROUNDING)) : [];
  return [...covers].sort((a, b) => a.impeller_mm - b.impeller_mm || gap(a) - gap(b))[0]
    ?? [...sizes].sort((a, b) => b.impeller_mm - a.impeller_mm || gap(a) - gap(b))[0] ?? null;
}

// --- The deviations ---------------------------------------------------------------

export interface HeadDeviation {
  flow_m3h: number;
  predicted_m: number;
  tested_m: number;
  /** Tested over predicted, minus one. */
  dev: number;
}

/** Why there is no deviation at a flow. */
export type NotChecked = 'no_flow' | 'too_few_readings' | 'outside_test' | 'outside_curve';

export type FlowCheck = { ok: true; at: HeadDeviation } | { ok: false; reason: NotChecked };

export interface DeviationSummary {
  bep: FlowCheck;
  duty: FlowCheck;
  /** The reading furthest from the curve; null when no reading is on the curve's flow range. */
  worst: HeadDeviation | null;
  /** Readings beyond the flow range of the predicted curve, which cannot be compared. */
  beyond_curve: number;
  /** Judged on the largest deviation of the three; null when nothing could be compared. */
  band: DeviationBand | null;
  largest: HeadDeviation | null;
}

/**
 * Tested head against the predicted curve. At the best efficiency and duty
 * flows the tested head is read from the smooth curve through the readings
 * (the one the acceptance grades use); the worst point is a reading itself.
 */
export function headDeviations(
  points: { q: number; h: number }[], predicted: CurveCoefficients, bepFlow: number | null, dutyFlow: number | null,
): DeviationSummary {
  const readings = points.filter(p => Number.isFinite(p.q) && p.q >= 0 && Number.isFinite(p.h) && p.h > 0);
  const fit = fitTest(readings.map(p => ({ q: p.q, h: p.h, p: null })));
  const against = (q: number, tested: number): HeadDeviation | null => {
    const h = evaluateCurve(predicted, q);
    return Number.isFinite(h) && h > 0 ? { flow_m3h: q, predicted_m: h, tested_m: tested, dev: tested / h - 1 } : null;
  };
  const check = (q: number | null): FlowCheck => {
    if (q == null || !Number.isFinite(q) || q <= 0) return { ok: false, reason: 'no_flow' };
    if (!fit) return { ok: false, reason: 'too_few_readings' };
    if (q < fit.qMin || q > fit.qMax) return { ok: false, reason: 'outside_test' };
    const at = against(q, evalPoly(fit.head, q));
    return at ? { ok: true, at } : { ok: false, reason: 'outside_curve' };
  };

  const compared = readings.map(p => against(p.q, p.h)).filter((d): d is HeadDeviation => d != null);
  const worst = compared.reduce<HeadDeviation | null>((w, d) => (w && Math.abs(w.dev) >= Math.abs(d.dev) ? w : d), null);
  const bep = check(bepFlow), duty = check(dutyFlow);
  const all = [worst, bep.ok ? bep.at : null, duty.ok ? duty.at : null].filter((d): d is HeadDeviation => d != null);
  const largest = all.length ? all.reduce((a, b) => (Math.abs(b.dev) > Math.abs(a.dev) ? b : a)) : null;
  return { bep, duty, worst, beyond_curve: readings.length - compared.length, band: largest == null ? null : deviationBand(largest.dev), largest };
}
