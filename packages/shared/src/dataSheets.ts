import { LIQUID_KINDS, isGlycol, glycolProperties } from './viscosity.js';
import { standardTypeOf } from './pumpTypes.js';
// Data sheet formats and model dimensions.
//
// A pump model offers one or more data sheet formats. The standard format is always
// offered; the others depend on the pump type and can be switched per model. Each
// format lays out the same pump in the arrangement its readers expect. They follow
// the style of the named standard and are not reproductions of its published forms.
//
// Dimensions are a list per model. Each pump type has a starting list of the
// dimensions an outline drawing of that type normally gives; a model can add its own.

import type { CurveSet } from './types.js';
import { evaluateCurve } from './curveEngine.js';

export const DATA_SHEET_FORMATS = [
  { code: 'house', name: 'Standard', description: 'The general data sheet for any pump' },
  { code: 'hi', name: 'HI style', description: 'Arranged like a Hydraulic Institute pump data sheet: liquid, operating conditions, performance, construction, driver' },
  { code: 'api610', name: 'API 610 style', description: 'For refinery and process pumps: operating and site conditions, performance with minimum flow, materials, seal, bearings, testing' },
  { code: 'nfpa20', name: 'NFPA 20 fire pump', description: 'For fire pumps: rated point, churn pressure, 150 % flow point and the largest power on the curve' },
] as const;
export type DataSheetFormat = (typeof DATA_SHEET_FORMATS)[number]['code'];
const CODES: readonly string[] = DATA_SHEET_FORMATS.map(f => f.code);

/** Pump types NFPA 20 has fire pumps of: end suction, in-line, horizontal split case, vertical turbine. */
const FIRE_PUMP_TYPES = ['OH1', 'OH3', 'OH4', 'OH5', 'BB1', 'VS1'];
/** Pump types API 610 accepts only with the purchaser's approval; the format is off for them until switched on. */
const API_610_BY_APPROVAL = ['OH1', 'OH4', 'OH5'];

export const isFirePumpType = (hiTypeCode: string): boolean => FIRE_PUMP_TYPES.includes(standardTypeOf(hiTypeCode) ?? hiTypeCode);
export const needsApi610Approval = (hiTypeCode: string): boolean => API_610_BY_APPROVAL.includes(standardTypeOf(hiTypeCode) ?? hiTypeCode);

/** The formats that fit a pump type at all. */
export function formatsForType(hiTypeCode: string): DataSheetFormat[] {
  const t = standardTypeOf(hiTypeCode) ?? hiTypeCode;
  const out: DataSheetFormat[] = ['house', 'hi', 'api610'];
  if (FIRE_PUMP_TYPES.includes(t)) out.push('nfpa20');
  return out;
}

/** The formats a model of this type offers until someone chooses otherwise. */
export function defaultFormats(hiTypeCode: string): DataSheetFormat[] {
  return formatsForType(hiTypeCode).filter(f => f !== 'api610' || !API_610_BY_APPROVAL.includes(standardTypeOf(hiTypeCode) ?? hiTypeCode));
}

/** The formats a model offers: its stored choice, or the defaults of its type. The standard format is always there. */
export function availableFormats(stored: unknown, hiTypeCode: string): DataSheetFormat[] {
  const fits = formatsForType(hiTypeCode);
  if (!Array.isArray(stored)) return defaultFormats(hiTypeCode);
  return fits.filter(f => f === 'house' || stored.includes(f));
}

/** Check a model's list of formats. Returns the cleaned list in the fixed order. */
export function parseFormats(input: unknown, hiTypeCode: string): { error: string } | { formats: DataSheetFormat[] } {
  if (!Array.isArray(input) || input.some(v => typeof v !== 'string')) return { error: 'data_sheet_formats must be a list of format codes' };
  const unknown = input.find(v => !CODES.includes(v));
  if (unknown) return { error: `Unknown data sheet format: ${unknown}` };
  const fits = formatsForType(hiTypeCode);
  const wrong = input.find(v => !fits.includes(v));
  if (wrong) return { error: `The ${DATA_SHEET_FORMATS.find(f => f.code === wrong)!.name} format does not apply to ${hiTypeCode} pumps` };
  return { formats: fits.filter(f => f === 'house' || input.includes(f)) };
}

/**
 * The format a pump's data sheet opens in: the one saved on the pump if the model
 * still offers it, otherwise the one the project's certifications point to, otherwise standard.
 */
export function chooseFormat(saved: string | null | undefined, available: DataSheetFormat[], certifications: string[] = []): DataSheetFormat {
  if (saved && (available as string[]).includes(saved)) return saved as DataSheetFormat;
  if (available.includes('nfpa20') && certifications.some(c => c === 'NFPA20' || c === 'FM' || c === 'UL448')) return 'nfpa20';
  if (available.includes('api610') && certifications.includes('API610')) return 'api610';
  return 'house';
}

// --- Dimensions --------------------------------------------------------------

export type DimensionKind = 'length' | 'text';
export interface DimensionTemplateRow { key: string; label: string; kind: DimensionKind }

const NOZZLES: DimensionTemplateRow[] = [
  { key: 'suction_flange', label: 'Suction flange rating and facing', kind: 'text' },
  { key: 'discharge_flange', label: 'Discharge flange rating and facing', kind: 'text' },
];
const d = (key: string, label: string): DimensionTemplateRow => ({ key, label, kind: 'length' });

const END_SUCTION = [
  d('cp', 'Overall length of pump (CP)'),
  d('d', 'Shaft centerline height above feet (D)'),
  d('x', 'Discharge flange face to shaft centerline (X)'),
  d('y', 'Suction flange face to discharge centerline (Y)'),
  d('o', 'Overall height (O)'),
  d('e1', 'Foot bolt spacing across, casing end (2E1)'),
  d('e2', 'Foot bolt spacing across, bearing end (2E2)'),
  d('f', 'Foot bolt spacing along the shaft (F)'),
  d('h', 'Foot bolt hole diameter (H)'),
  d('u', 'Shaft diameter at coupling (U)'),
  d('v', 'Shaft extension length (V)'),
];
const IN_LINE = [
  d('face_to_face', 'Suction face to discharge face'),
  d('centerline_to_face', 'Pump centerline to flange face'),
  d('overall_height', 'Overall height without motor'),
  d('flange_centerline_height', 'Flange centerline above the support face'),
  d('motor_mount', 'Motor mounting flange diameter'),
  d('max_width', 'Largest width across the casing'),
];
const BETWEEN_BEARINGS = [
  d('overall_length', 'Overall length of pump'),
  d('overall_width', 'Overall width of pump'),
  d('overall_height', 'Overall height of pump'),
  d('centerline_height', 'Shaft centerline height above feet'),
  d('suction_to_centerline', 'Suction flange face to pump centerline'),
  d('discharge_to_centerline', 'Discharge flange face to pump centerline'),
  d('foot_spacing_across', 'Foot bolt spacing across'),
  d('foot_spacing_along', 'Foot bolt spacing along the shaft'),
  d('foot_hole', 'Foot bolt hole diameter'),
  d('shaft_diameter', 'Shaft diameter at coupling'),
  d('shaft_extension', 'Shaft extension length'),
];
const VERTICAL = [
  d('setting_length', 'Length below the mounting base'),
  d('bowl_diameter', 'Largest bowl diameter'),
  d('column_diameter', 'Column pipe diameter'),
  d('head_height', 'Discharge head height above the mounting base'),
  d('discharge_height', 'Discharge centerline above the mounting base'),
  d('discharge_to_centerline', 'Discharge flange face to shaft centerline'),
  d('base_size', 'Mounting base size, square or diameter'),
  d('base_bolt_circle', 'Mounting base bolt circle'),
  d('min_submergence', 'Minimum submergence'),
  d('shaft_diameter', 'Shaft diameter at coupling'),
];
const CAN = [d('can_diameter', 'Can or barrel outside diameter'), d('can_length', 'Can or barrel length')];

/** The dimensions an outline of this pump type normally gives. Custom rows come on top. */
export function dimensionTemplate(hiTypeCode: string): DimensionTemplateRow[] {
  const t = standardTypeOf(hiTypeCode) ?? hiTypeCode.toUpperCase();
  let rows: DimensionTemplateRow[];
  if (t === 'OH1' || t === 'OH2') rows = END_SUCTION;
  else if (t.startsWith('OH')) rows = IN_LINE;
  else if (t.startsWith('BB')) rows = BETWEEN_BEARINGS;
  else if (t === 'VS6' || t === 'VS7') rows = [...VERTICAL, ...CAN];
  else rows = VERTICAL;
  return [...rows, ...NOZZLES];
}

// --- Fire pump points ----------------------------------------------------------

export interface FirePumpPoints {
  rated_flow_m3h: number;
  /** Head on the pump's curve at the rated flow */
  rated_head_m: number | null;
  rated_power_kw: number | null;
  /** Head at no flow. Null when the curve does not reach down to shutoff. */
  churn_head_m: number | null;
  churn_pct: number | null;
  overload_flow_m3h: number;
  /** Head at 150 % of rated flow. Null when the curve ends before it. */
  overload_head_m: number | null;
  overload_pct: number | null;
  /** Largest power anywhere on the curve, which sizes a fire pump driver */
  max_power_kw: number | null;
  max_power_flow_m3h: number | null;
  /** ok is null when the curve does not cover the point, so the rule could not be checked */
  checks: { rule: string; ok: boolean | null }[];
}

/** How close to zero flow a curve must start for its first point to count as shutoff. */
const SHUTOFF_REACH = 0.05;

/**
 * The points a fire pump is judged on, read from the pump's curve as trimmed:
 * churn (no flow) must not be over 140 % of rated head, and at 150 % of rated flow
 * the head must be at least 65 % of rated head.
 */
export function firePumpPoints(curves: CurveSet, ratedFlowM3h: number): FirePumpPoints {
  const at = (q: number) => { const v = evaluateCurve(curves.HQ, q); return Number.isFinite(v) ? v : null; };
  const r2 = (v: number | null) => (v === null ? null : Math.round(v * 100) / 100);
  const ratedHead = at(ratedFlowM3h);
  const ratedPower = evaluateCurve(curves.PQ, ratedFlowM3h);
  const reachesShutoff = curves.HQ.valid_q_min <= ratedFlowM3h * SHUTOFF_REACH;
  const churn = reachesShutoff ? at(curves.HQ.valid_q_min) : null;
  const overloadFlow = ratedFlowM3h * 1.5;
  const overload = at(overloadFlow);

  let maxPower: number | null = null;
  let maxPowerFlow: number | null = null;
  const { valid_q_min: lo, valid_q_max: hi } = curves.PQ;
  for (let i = 0; i <= 200; i++) {
    const q = lo + ((hi - lo) * i) / 200;
    const p = evaluateCurve(curves.PQ, q);
    if (Number.isFinite(p) && (maxPower === null || p > maxPower)) { maxPower = p; maxPowerFlow = q; }
  }

  const pct = (v: number | null) => (v === null || !ratedHead ? null : Math.round((v / ratedHead) * 1000) / 10);
  const churnPct = pct(churn);
  const overloadPct = pct(overload);
  return {
    rated_flow_m3h: ratedFlowM3h,
    rated_head_m: r2(ratedHead),
    rated_power_kw: Number.isFinite(ratedPower) ? r2(ratedPower) : null,
    churn_head_m: r2(churn),
    churn_pct: churnPct,
    overload_flow_m3h: r2(overloadFlow)!,
    overload_head_m: r2(overload),
    overload_pct: overloadPct,
    max_power_kw: r2(maxPower),
    max_power_flow_m3h: r2(maxPowerFlow),
    checks: [
      { rule: 'Churn head is not over 140 % of rated head', ok: churnPct === null ? null : churnPct <= 140 },
      { rule: 'Head at 150 % of rated flow is at least 65 % of rated head', ok: overloadPct === null ? null : overloadPct >= 65 },
    ],
  };
}

// --- Liquid details ------------------------------------------------------------

export interface LiquidDetails {
  fluidName?: string | null;
  fluidSg?: number;
  fluidTempC?: number | null;
  fluidViscosityCst?: number | null;
  vaporPressureBar?: number | null;
  suctionPressureBar?: number | null;
  liquidKind?: string | null;
  glycolPct?: number | null;
}

/**
 * Check the liquid and suction details of a pump. Only fields present in the input
 * are returned. Vapor pressure is absolute; suction pressure is gauge and may be a vacuum.
 */
export function parseLiquidDetails(input: Record<string, unknown>): { error: string } | { data: LiquidDetails } {
  const data: LiquidDetails = {};
  const number = (key: string, label: string, min: number, max: number, minOpen = false): { error: string } | { value: number | null } | null => {
    const v = input[key];
    if (v === undefined) return null;
    if (v === null || v === '') return { value: null };
    const n = Number(v);
    if (typeof v === 'boolean' || !Number.isFinite(n) || n < min || n > max || (minOpen && n === min)) return { error: `${label} must be ${minOpen ? 'more than' : 'at least'} ${min} and at most ${max}` };
    return { value: n };
  };
  if (input.fluid_name !== undefined) {
    const v = input.fluid_name;
    if (v !== null && (typeof v !== 'string' || v.trim().length > 100)) return { error: 'The liquid name must be text of at most 100 characters' };
    data.fluidName = v === null ? null : v.trim() || null;
  }
  if (input.liquid_kind !== undefined) {
    const v = input.liquid_kind;
    if (v !== null && !(LIQUID_KINDS as readonly unknown[]).includes(v)) return { error: `The liquid must be one of ${LIQUID_KINDS.join(', ')}` };
    data.liquidKind = v as string | null;
  }
  const pct = number('glycol_pct', 'Glycol percent', 0, 60);
  if (pct) { if ('error' in pct) return pct; data.glycolPct = pct.value; }
  const sg = number('fluid_sg', 'Specific gravity', 0, 25, true);
  if (sg) { if ('error' in sg) return sg; if (sg.value === null) return { error: 'Specific gravity is required' }; data.fluidSg = sg.value; }
  const fields = [
    ['fluid_temp_c', 'fluidTempC', 'Temperature', -273, 1000, false],
    ['fluid_viscosity_cst', 'fluidViscosityCst', 'Viscosity', 0, 1000000, true],
    ['vapor_pressure_bar', 'vaporPressureBar', 'Vapor pressure', 0, 1000, false],
    ['suction_pressure_bar', 'suctionPressureBar', 'Suction pressure', -1.02, 1000, false],
  ] as const;
  for (const [key, field, label, min, max, open] of fields) {
    const r = number(key, label, min, max, open);
    if (!r) continue;
    if ('error' in r) return r;
    data[field] = r.value;
  }
  return { data };
}

/**
 * For a glycol mixture, the SG and viscosity looked up from the strength and the
 * temperature (20 °C when none is given); null for any other liquid or no strength.
 */
export function glycolLiquidData(kind: string | null | undefined, pct: number | null | undefined, tempC: number | null | undefined):
  { fluidSg: number; fluidViscosityCst: number } | null {
  if (!isGlycol(kind) || pct == null) return null;
  const p = glycolProperties(kind, Number(pct), tempC == null ? 20 : Number(tempC));
  return { fluidSg: p.sg, fluidViscosityCst: p.viscosityCst };
}
