import type { CurveSet } from './types.js';
import { evaluateCurve } from './curveEngine.js';
import { AOR_LIMITS_PCT, POR_LIMITS_PCT, findBepFlow } from './operatingPoint.js';
import { fillMessage, type MessageValue } from './messages.js';

/**
 * Operating-region guardrails: where the duty point sits on the pump's curve, and how much
 * NPSH there is to spare. The search puts them on every candidate and the ready-to-quote
 * check (pumpReadiness.ts) reads the same result, so a pump cannot look fine in one place
 * and be refused in the other. Pure and metric.
 *
 * red stops a quote unless engineering overrides it, amber is recorded on the quote, and
 * not_checked says that the data to judge is missing. Nothing passes for want of data.
 *
 * To tune the limits, change the constants here and the two regions (POR_LIMITS_PCT and
 * AOR_LIMITS_PCT) in operatingPoint.ts. A value exactly on a limit is on the better side of it.
 */

/** NPSH available over NPSH required at the duty flow: red under the first, amber under the second. */
export const NPSH_RATIO_LIMITS = { red: 1.1, amber: 1.35 } as const;
/** Red under this share of the curve's last flow: the pump heats up and recirculates. */
export const NEAR_SHUTOFF_PCT_OF_CURVE = 20;
/** Amber over this share of the curve's last flow: a little less system head runs the pump off its curve. */
export const NEAR_RUNOUT_PCT_OF_CURVE = 90;

export type GuardrailKey = 'region' | 'shutoff' | 'runout' | 'npsh';
export type GuardrailLevel = 'ok' | 'amber' | 'red' | 'not_checked';

export interface Guardrail {
  key: GuardrailKey;
  level: GuardrailLevel;
  code: string;
  /** region: % of best efficiency flow. shutoff, runout: % of the curve's last flow. npsh: available over required. */
  value: number | null;
  /** Ready to read, in metric */
  message: string;
  /** The same message with {name} where a value with a unit goes; see fillMessage */
  template: string;
  values?: Record<string, MessageValue>;
  suggestion?: string;
}

export interface GuardrailInput {
  /** The pump's curves at its trim and speed, on the liquid; null when it has none */
  curves: CurveSet | null;
  dutyFlowM3h: number;
  /** null = not given. 0 is a value: no NPSH at all. */
  npshaM: number | null;
  /** Catalog values at the running speed, used only for a pump without curves */
  rated?: { flowM3h: number | null; npshrM: number | null } | null;
  /** The NPSH ratio usual for the pump's suction energy; it can raise the amber limit, never lower it */
  suggestedNpshRatio?: number | null;
}

const positive = (v: number | null | undefined): v is number => v != null && Number.isFinite(v) && v > 0;
/** Takes the floating point dust off, so 3.3 / 3 is 1.1 and not a hair under it. */
const clean = (v: number) => Math.round(v * 1e6) / 1e6;

/** Rounded away from `limit`, so a value past a limit never reads as if it were on it. */
function shown(v: number, limit: number, digits: number): string {
  const k = 10 ** digits;
  return ((v < limit ? Math.floor(clean(v * k)) : Math.ceil(clean(v * k))) / k).toFixed(digits);
}

/** An NPSH margin ratio for a table, never rounded up to a limit it misses. */
export const ratioText = (ratio: number) => (Math.floor(clean(ratio * 100)) / 100).toFixed(2);

export function checkGuardrails(p: GuardrailInput): Guardrail[] {
  const out: Guardrail[] = [];
  const add = (key: GuardrailKey, level: GuardrailLevel, code: string, value: number | null, template: string, values?: Record<string, MessageValue>, suggestion?: string) => {
    out.push({ key, level, code, value, message: fillMessage(template, values), template, ...(values ? { values } : {}), ...(suggestion ? { suggestion } : {}) });
  };
  const duty = positive(p.dutyFlowM3h) ? p.dutyFlowM3h : null;

  // --- Operating region, % of best efficiency flow ---
  let bep = p.curves ? findBepFlow(p.curves) : p.rated?.flowM3h;
  // An efficiency curve of zeros has no best point
  if (p.curves && positive(bep) && !positive(evaluateCurve(p.curves.EQ, bep))) bep = null;
  if (duty === null || !positive(bep)) {
    add('region', 'not_checked', 'REGION_NOT_CHECKED', null, 'Operating region not checked: the best efficiency flow of this pump is not on file.');
  } else {
    const pct = clean((duty / bep) * 100);
    const { min, max } = AOR_LIMITS_PCT, por = POR_LIMITS_PCT;
    const suggestion = pct < 100 ? 'Choose a smaller pump.' : 'Choose a larger pump.';
    if (pct < min || pct > max) {
      add('region', 'red', 'OUTSIDE_ALLOWABLE_REGION', pct, `The duty flow is ${shown(pct, pct < min ? min : max, 1)}% of best efficiency flow, outside the allowable ${min} to ${max}%.`, undefined, suggestion);
    } else if (pct < por.min || pct > por.max) {
      add('region', 'amber', 'OUTSIDE_PREFERRED_REGION', pct, `The duty flow is ${shown(pct, pct < por.min ? por.min : por.max, 1)}% of best efficiency flow, allowable but outside the preferred ${por.min} to ${por.max}%.`, undefined, suggestion);
    } else {
      add('region', 'ok', 'IN_PREFERRED_REGION', pct, `The duty flow is ${pct.toFixed(1)}% of best efficiency flow, in the preferred region.`);
    }
  }

  // --- The two ends of the curve ---
  const end = p.curves?.HQ.valid_q_max;
  if (duty === null || !positive(end)) {
    add('shutoff', 'not_checked', 'SHUTOFF_NOT_CHECKED', null, 'Distance from shutoff not checked: this pump has no performance curve.');
    add('runout', 'not_checked', 'RUNOUT_NOT_CHECKED', null, 'Distance from the end of the curve not checked: this pump has no performance curve.');
  } else {
    const pct = clean((duty / end) * 100);
    const values: Record<string, MessageValue> = { duty: { value: duty, quantity: 'flow' }, end: { value: end, quantity: 'flow' } };
    if (pct < NEAR_SHUTOFF_PCT_OF_CURVE) add('shutoff', 'red', 'NEAR_SHUTOFF', pct, 'The duty flow of {duty} is close to shutoff on a curve that runs to {end}: the pump would recirculate and heat up.', values, 'Choose a smaller pump, or add a bypass and ask engineering.');
    else add('shutoff', 'ok', 'CLEAR_OF_SHUTOFF', pct, 'The duty flow is well clear of shutoff.');
    if (pct > NEAR_RUNOUT_PCT_OF_CURVE) add('runout', 'amber', 'NEAR_RUNOUT', pct, 'The duty flow of {duty} is close to the end of the curve at {end}, so a small drop in system head runs the pump off it.', values, 'Choose a larger pump.');
    else add('runout', 'ok', 'CLEAR_OF_RUNOUT', pct, 'The duty flow is well clear of the end of the curve.');
  }

  // --- NPSH margin ratio at the duty flow ---
  const required = p.curves ? (duty === null ? null : evaluateCurve(p.curves.NPSHR, duty)) : p.rated?.npshrM;
  if (p.npshaM === null || !Number.isFinite(p.npshaM)) {
    add('npsh', 'not_checked', 'NPSH_NOT_CHECKED', null, 'NPSH margin not checked: no NPSH available is entered, so cavitation cannot be ruled out.');
  } else if (!positive(required)) {
    add('npsh', 'not_checked', 'NPSH_REQUIRED_NOT_ON_FILE', null, 'NPSH margin not checked: the NPSH this pump requires at the duty flow is not on file.');
  } else {
    const ratio = clean(p.npshaM / required);
    const values: Record<string, MessageValue> = { available: { value: p.npshaM, quantity: 'head' }, required: { value: required, quantity: 'head' } };
    const wanted = Math.max(NPSH_RATIO_LIMITS.amber, p.suggestedNpshRatio ?? 0);
    const fix = 'Choose a pump that needs less NPSH, or raise the suction level.';
    if (ratio < 1) add('npsh', 'red', 'NPSH_SHORT', ratio, 'The pump will cavitate: {available} of NPSH is available and it needs {required}.', values, fix);
    else if (ratio < NPSH_RATIO_LIMITS.red) add('npsh', 'red', 'NPSH_MARGIN_TOO_LOW', ratio, `The NPSH margin is too small: {available} available and {required} required, a ratio of ${shown(ratio, NPSH_RATIO_LIMITS.red, 2)}. At least ${NPSH_RATIO_LIMITS.red.toFixed(2)} is needed.`, values, fix);
    else if (ratio < wanted) add('npsh', 'amber', 'NPSH_MARGIN_LOW', ratio, `The NPSH margin is small: {available} available and {required} required, a ratio of ${shown(ratio, wanted, 2)}. ${wanted.toFixed(2)} or more is usual for this pump.`, values);
    else add('npsh', 'ok', 'NPSH_MARGIN_OK', ratio, `NPSH available is ${ratioText(ratio)} times what the pump requires.`);
  }
  return out;
}
