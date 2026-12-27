import type { CurveSet } from './types.js';
import { evaluateCurveSet } from './curveEngine.js';
import { AOR_LIMITS_PCT, findBepFlow } from './operatingPoint.js';
import { runChecks } from './engineeringChecks.js';
import { motorFit, requiredKw } from './motorSizing.js';

/**
 * Whether a configured pump can be offered: the hydraulic and motor rules behind the
 * step ticks, the Compliance step and the "ready to quote" check. One result feeds
 * them all. Pure and metric.
 *
 * A `hard_block` is a pump that cannot do the duty or would be damaged by it; it stops a
 * quote from being issued unless engineering overrides it. A `warning` needs a look.
 */
export type ReadinessArea = 'hydraulic' | 'materials' | 'motor' | 'certifications';
export type ReadinessTier = 'hard_block' | 'cert_block' | 'warning' | 'advisory';

/** A number in a message, with what it measures, so a screen can show it in its own units. */
export interface MessageValue { value: number; quantity: 'flow' | 'head' | 'power' | 'length' | 'temp' | 'pressure' }

export interface ReadinessMessage {
  tier: ReadinessTier;
  code: string;
  area: ReadinessArea;
  /** Ready to read, in metric */
  message: string;
  suggestion?: string;
  component_key?: string;
  /** The same message with {name} where a value goes */
  template?: string;
  values?: Record<string, MessageValue>;
}

/** Curve head this far below the duty head is outside every ANSI/HI 14.6 acceptance grade. */
export const HEAD_SHORT_BLOCK = 0.05;
/** Closer than this counts as meeting the duty head: it is less than a 1 mm step of trim. */
export const HEAD_SHORT_IGNORE = 0.01;
export const HEAD_OVER_WARN = 0.1;
/** How far above its catalog speed a pump may run: motor slip, not a faster pump. */
export const SPEED_ABOVE_CATALOG = 0.05;
export const LOWEST_SPEED_SHARE = 0.2;

const METRIC: Record<MessageValue['quantity'], [string, number]> = {
  flow: ['m³/h', 1], head: ['m', 1], power: ['kW', 1], length: ['mm', 0], temp: ['°C', 0], pressure: ['bar', 1],
};

/** Put the values into a message template; `format` decides the units. */
export function fillMessage(template: string, values: Record<string, MessageValue> | undefined, format?: (v: MessageValue) => string): string {
  const metric = (v: MessageValue) => `${v.value.toFixed(METRIC[v.quantity][1])} ${METRIC[v.quantity][0]}`;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const v = values?.[name];
    return v ? (format ?? metric)(v) : whole;
  });
}

export interface PumpReadinessInput {
  /** The pump's curves at its trim and speed, on the liquid; null when it has none */
  curves: CurveSet | null;
  hiTypeCode: string;
  dutyFlowM3h: number;
  dutyHeadM: number;
  /** null or 0 = not entered */
  npshaM: number | null;
  fluidSg: number;
  fluidTempC: number | null;
  trimMm: number | null;
  minTrimMm: number;
  maxTrimMm: number;
  /** Engineering approved a trim outside the range as a special request */
  trimApproved?: boolean;
  speedRpm: number;
  size: { minFlowM3h: number | null; diameterMm: number; speedRpm: number };
  model: { suctionSizeMm: number | null; maxTemperatureC: number | null; maxPressureBar: number | null; maxPowerKw: number | null };
  motor: { powerKw: number; serviceFactor: number; speedRpm: number; name: string } | null;
  hasDrive: boolean;
  /** API 610 driver margins apply instead of duty power plus 10 % */
  api610: boolean;
}

export function checkPump(p: PumpReadinessInput): ReadinessMessage[] {
  const out: ReadinessMessage[] = [];
  const add = (tier: ReadinessTier, area: ReadinessArea, code: string, template: string, values?: Record<string, MessageValue>, suggestion?: string) => {
    out.push({ tier, area, code, message: fillMessage(template, values), template, ...(values ? { values } : {}), ...(suggestion ? { suggestion } : {}) });
  };
  const flow = (value: number): MessageValue => ({ value, quantity: 'flow' });
  const head = (value: number): MessageValue => ({ value, quantity: 'head' });
  const power = (value: number): MessageValue => ({ value, quantity: 'power' });
  const mm = (value: number): MessageValue => ({ value, quantity: 'length' });

  // --- Trim and speed ---
  if (p.trimMm !== null && (p.trimMm < p.minTrimMm || p.trimMm > p.maxTrimMm)) {
    const values = { trim: mm(p.trimMm), min: mm(p.minTrimMm), max: mm(p.maxTrimMm) };
    if (p.trimApproved) add('advisory', 'hydraulic', 'TRIM_SPECIAL', 'Impeller diameter {trim} is outside the standard range of {min} to {max}; engineering approved a special trim.', values);
    else add('hard_block', 'hydraulic', 'TRIM_OUT_OF_RANGE', 'Impeller diameter {trim} is outside the {min} to {max} range of this pump.', values, 'Use Auto Trim on the Hydraulic step, or ask engineering for a special trim.');
  }

  // --- The duty point on the curves ---
  let dutyKw: number | null = null;
  let endOfCurveKw: number | null = null;
  const at = p.curves && p.dutyFlowM3h > 0 ? evaluateCurveSet(p.curves, p.dutyFlowM3h) : null;
  if (!(p.dutyFlowM3h > 0) || !(p.dutyHeadM > 0)) {
    add('hard_block', 'hydraulic', 'NO_DUTY', 'This pump has no duty flow and head.');
  } else if (!p.curves) {
    add('warning', 'hydraulic', 'NO_CURVES', 'This pump has no performance curves, so head, NPSH and motor size cannot be checked.');
  } else if (!at || !Number.isFinite(at.head)) {
    add('hard_block', 'hydraulic', 'DUTY_OUTSIDE_CURVE', 'The duty flow of {duty} is outside the curve of this pump, which ends at {end}.',
      { duty: flow(p.dutyFlowM3h), end: flow(p.curves.HQ.valid_q_max) }, 'Choose a larger pump, or a larger trim or higher speed.');
  }
  if (p.curves && at && Number.isFinite(at.head) && p.dutyHeadM > 0) {
    const off = at.head / p.dutyHeadM - 1;
    const values = { curve: head(at.head), duty: head(p.dutyHeadM) };
    if (off < -HEAD_SHORT_BLOCK) add('hard_block', 'hydraulic', 'HEAD_SHORT', 'The pump makes {curve} at the duty flow and the duty needs {duty}.', values, 'Use a larger trim, or choose another pump.');
    else if (off < -HEAD_SHORT_IGNORE) add('warning', 'hydraulic', 'HEAD_SLIGHTLY_SHORT', 'The pump makes {curve} at the duty flow, slightly under the duty head of {duty}.', values, 'Use a slightly larger trim.');
    else if (off > HEAD_OVER_WARN) add('warning', 'hydraulic', 'HEAD_OVER', 'The pump makes {curve} at the duty flow and the duty needs {duty}, so it will run at a higher flow or be throttled.', values, 'Use a smaller trim or a lower speed.');

    const bep = findBepFlow(p.curves);
    const checks = runChecks({
      curves: p.curves, hiTypeCode: p.hiTypeCode, dutyFlowM3h: p.dutyFlowM3h, npshaM: p.npshaM, bepFlowM3h: bep,
      fluidSg: p.fluidSg, fluidTempC: p.fluidTempC,
      sizeMinFlowM3h: p.size.minFlowM3h, sizeDiameterMm: p.size.diameterMm, sizeSpeedRpm: p.size.speedRpm,
      suctionSizeMm: p.model.suctionSizeMm, maxTemperatureC: p.model.maxTemperatureC, maxPressureBar: p.model.maxPressureBar, maxPowerKw: p.model.maxPowerKw,
    });

    if (checks.minFlow && checks.minFlow.status !== 'ok') {
      const v = { duty: flow(p.dutyFlowM3h), min: flow(checks.minFlow.minFlowM3h) };
      if (checks.minFlow.status === 'bad' && checks.minFlow.fromCatalog) add('hard_block', 'hydraulic', 'BELOW_MINIMUM_FLOW', 'The duty flow of {duty} is below the minimum continuous flow of {min}.', v, 'Choose a smaller pump.');
      else add('warning', 'hydraulic', 'NEAR_MINIMUM_FLOW', 'The duty flow of {duty} is close to or below the lowest recommended flow of {min}.', v);
    }
    if (bep && (p.dutyFlowM3h / bep) * 100 > AOR_LIMITS_PCT.max) {
      add('warning', 'hydraulic', 'ABOVE_OPERATING_REGION', `The duty flow is ${Math.round((p.dutyFlowM3h / bep) * 100)}% of the best efficiency flow, above the allowable ${AOR_LIMITS_PCT.max}%.`, undefined, 'Choose a larger pump.');
    }

    // --- NPSH ---
    if (p.npshaM === null || !(p.npshaM > 0)) {
      add('warning', 'hydraulic', 'NPSH_NOT_CHECKED', 'No NPSH available is entered, so cavitation cannot be checked.');
    } else if (Number.isFinite(at.npshr)) {
      const v = { available: head(p.npshaM), required: head(at.npshr) };
      const wanted = checks.suctionEnergy?.suggestedRatio ?? 1.1;
      if (p.npshaM < at.npshr) add('hard_block', 'hydraulic', 'NPSH_SHORT', 'The pump will cavitate: {available} of NPSH is available and it needs {required}.', v, 'Choose a pump that needs less NPSH, or raise the suction level.');
      else if (at.npshr > 0 && p.npshaM / at.npshr < wanted) add('warning', 'hydraulic', 'NPSH_MARGIN_LOW', `The NPSH margin is small: {available} available and {required} required. A ratio of ${wanted.toFixed(1)} or more is usual for this pump.`, v);
    }

    if (checks.temperature.status === 'bad') add('hard_block', 'hydraulic', 'TEMPERATURE_OVER_LIMIT', 'The liquid at {value} is over the {limit} limit of this pump.', { value: { value: checks.temperature.value!, quantity: 'temp' }, limit: { value: checks.temperature.limit!, quantity: 'temp' } });
    else if (checks.temperature.status === 'warn') add('warning', 'hydraulic', 'TEMPERATURE_NEAR_LIMIT', 'The liquid at {value} is close to the {limit} limit of this pump.', { value: { value: checks.temperature.value!, quantity: 'temp' }, limit: { value: checks.temperature.limit!, quantity: 'temp' } });
    if (checks.pressure.status === 'bad' || checks.pressure.status === 'warn') {
      const v = { value: { value: checks.pressure.value!, quantity: 'pressure' as const }, limit: { value: checks.pressure.limit!, quantity: 'pressure' as const } };
      if (checks.pressure.status === 'bad') add('hard_block', 'hydraulic', 'PRESSURE_OVER_LIMIT', 'The shutoff pressure of {value} is over the {limit} casing rating.', v);
      else add('warning', 'hydraulic', 'PRESSURE_NEAR_LIMIT', 'The shutoff pressure of {value} is close to the {limit} casing rating, before any suction pressure.', v);
    }
    if (checks.power.status === 'bad' || checks.power.status === 'warn') {
      const v = { value: power(checks.power.value!), limit: power(checks.power.limit!) };
      if (checks.power.status === 'bad') add('hard_block', 'hydraulic', 'POWER_OVER_FRAME_LIMIT', 'The pump can draw {value}, over the {limit} limit of its frame.', v);
      else add('warning', 'hydraulic', 'POWER_NEAR_FRAME_LIMIT', 'The pump can draw {value}, close to the {limit} limit of its frame.', v);
    }
    if (checks.shutoff?.status === 'warn') {
      add('warning', 'hydraulic', 'FLAT_CURVE', checks.shutoff.droops
        ? 'The head curve droops toward shutoff, which can be unstable at low flow or in parallel.'
        : 'The head rises less than 10% to shutoff. Take care with parallel pumps and flow control.');
    }

    if (Number.isFinite(at.power)) dutyKw = at.power * p.fluidSg;
    endOfCurveKw = checks.power.value;
  }

  // --- Motor ---
  if (!p.motor) {
    add('warning', 'motor', 'NO_MOTOR', 'No motor is chosen, so this pump is quoted without a driver.');
    return out;
  }
  const sizing = { basis: p.api610 ? 'api610' as const : 'duty' as const, dutyKw, endOfCurveKw, useServiceFactor: false };
  const fit = motorFit(sizing, p.motor, p.speedRpm);
  if (dutyKw !== null) {
    const v = { rating: power(p.motor.powerKw), duty: power(dutyKw), need: power(requiredKw(sizing, p.motor.powerKw) ?? dutyKw) };
    if (dutyKw > p.motor.powerKw * Math.max(1, p.motor.serviceFactor || 1)) add('hard_block', 'motor', 'MOTOR_TOO_SMALL', `Motor ${p.motor.name} is too small: it is rated {rating} and the pump draws {duty} at the duty point.`, v, 'Use the recommended motor on the Motor step.');
    else if (fit.powerOk === false) add('warning', 'motor', 'MOTOR_MARGIN_LOW', `Motor ${p.motor.name} has little to spare: it is rated {rating} and the usual sizing rule asks for {need}.`, v);
  }
  if (!fit.speedOk) {
    const speeds = `Motor ${p.motor.name} runs at ${p.motor.speedRpm} rpm and the pump at ${p.speedRpm} rpm`;
    if (!p.hasDrive) add('hard_block', 'motor', 'MOTOR_SPEED_MISMATCH', `${speeds}.`, undefined, 'Choose a motor of the pump speed, or add a variable speed drive.');
    else if (p.speedRpm > p.motor.speedRpm) add('warning', 'motor', 'DRIVE_ABOVE_BASE_SPEED', `${speeds}, so the drive must run the motor above its rated speed.`);
  }
  return out;
}

/** The speeds a pump may be set to, from its catalog speed. */
export function speedLimits(catalogRpm: number): { min: number; max: number } {
  return { min: Math.ceil(catalogRpm * LOWEST_SPEED_SHARE), max: Math.floor(catalogRpm * (1 + SPEED_ABOVE_CATALOG)) };
}

export interface PumpLimits {
  catalogSpeedRpm: number;
  minTrimMm: number;
  maxTrimMm: number;
  maxStages: number;
  /** Engineering approved a trim outside the range as a special request */
  trimApproved?: boolean;
}

/** Check typed pump values against what this pump can be. Returns what is wrong, or null. */
export function pumpValueProblem(v: {
  speed_rpm?: unknown; impeller_trim_mm?: unknown; num_stages?: unknown; duty_flow_m3h?: unknown; duty_head_m?: unknown; npsha_m?: unknown;
}, limits: PumpLimits): string | null {
  const number = (x: unknown) => (typeof x === 'number' || (typeof x === 'string' && x.trim() !== '') ? Number(x) : NaN);
  const given = (x: unknown) => x !== undefined && x !== null;
  if (given(v.duty_flow_m3h) && !(number(v.duty_flow_m3h) > 0 && number(v.duty_flow_m3h) <= 1_000_000)) return 'The duty flow must be more than 0';
  if (given(v.duty_head_m) && !(number(v.duty_head_m) > 0 && number(v.duty_head_m) <= 10_000)) return 'The duty head must be more than 0';
  if (given(v.npsha_m) && !(number(v.npsha_m) >= 0 && number(v.npsha_m) <= 1000)) return 'NPSH available must be 0 or more';
  if (given(v.speed_rpm)) {
    const { min, max } = speedLimits(limits.catalogSpeedRpm);
    const n = number(v.speed_rpm);
    if (!Number.isInteger(n) || n < min || n > max) return `The speed must be a whole number from ${min} to ${max} rpm for this pump`;
  }
  if (given(v.impeller_trim_mm)) {
    const n = number(v.impeller_trim_mm);
    // A special trim engineering approved may go under the range, never over what fits the casing
    const min = limits.trimApproved ? limits.minTrimMm * 0.5 : limits.minTrimMm;
    if (!(n >= min && n <= limits.maxTrimMm)) return `The impeller diameter must be from ${min} to ${limits.maxTrimMm} mm for this pump`;
  }
  if (given(v.num_stages)) {
    const n = number(v.num_stages);
    if (!Number.isInteger(n) || n < 1 || n > limits.maxStages) return limits.maxStages === 1 ? 'This pump has one stage' : `The number of stages must be a whole number from 1 to ${limits.maxStages}`;
  }
  return null;
}
