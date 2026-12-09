import { standardTypeOf } from './pumpTypes.js';
// US DOE energy conservation standard for clean water pumps (10 CFR 431 Subpart Y).
// The app does not calculate PEI: the manufacturer enters the rated values of each
// basic model. These pure rules decide which equipment class a pump size falls in,
// which values apply to it, and what is missing or out of line.

/** DOE pump equipment class families; the nominal speed (1800 or 3600) is added per size. */
export const DOE_CLASS_BASES = [
  { code: 'ESCC', name: 'End suction close-coupled' },
  { code: 'ESFM', name: 'End suction frame mounted' },
  { code: 'IL', name: 'In-line' },
  { code: 'RSV', name: 'Radially split, multi-stage, vertical, in-line diffuser casing' },
  { code: 'ST', name: 'Submersible turbine' },
] as const;
export type DoeClassBase = (typeof DOE_CLASS_BASES)[number]['code'];
/** Stored on a model whose pumps the manufacturer has decided are not covered (fire pump, self-priming, out of the power range ...) */
export const DOE_NOT_COVERED = 'not_covered';
export const DOE_SCOPE_CODES = [...DOE_CLASS_BASES.map(c => c.code), DOE_NOT_COVERED] as const;

/** The standard is met when the PEI is 1.00 or less. */
export const PEI_LIMIT = 1;

/**
 * Class a pump type usually falls in, used to flag models whose DOE scope has not been
 * decided. Only a hint: the manufacturer sets the class (or "not covered") per model.
 */
export function likelyDoeClass(hiTypeCode: string): DoeClassBase | null {
  const t = standardTypeOf(hiTypeCode);
  if (t === 'OH1') return 'ESFM';
  if (t && ['OH3', 'OH4', 'OH5'].includes(t)) return 'IL';
  return null;
}

/** Nominal speed of the equipment class: 1800 for 1440 to 2160 rpm, 3600 for 2880 to 4320 rpm, else none. */
export function doeNominalSpeed(speedRpm: number | null | undefined): 1800 | 3600 | null {
  if (speedRpm == null || !Number.isFinite(speedRpm)) return null;
  if (speedRpm >= 1440 && speedRpm <= 2160) return 1800;
  if (speedRpm >= 2880 && speedRpm <= 4320) return 3600;
  return null;
}

export interface DoeModelValues {
  /** Class family (ESCC, ESFM, IL, RSV, ST), "not_covered", or null when not decided */
  doe_class: string | null;
  basic_model: string | null;
  pei_cl: number | null;
  pei_vl: number | null;
}
/** A size may carry its own values; a blank falls back to the model's. */
export interface DoeSizeValues {
  speed_rpm: number;
  basic_model: string | null;
  pei_cl: number | null;
  pei_vl: number | null;
}

export type DoeStatus = 'rated' | 'missing' | 'above_limit' | 'unset' | 'not_covered' | 'not_applicable';

export interface DoeRating {
  status: DoeStatus;
  /** e.g. "ESFM.1800"; null when not covered or the speed is outside both nominal bands */
  equipment_class: string | null;
  basic_model: string | null;
  pei_cl: number | null;
  pei_vl: number | null;
  /** Where the values came from: the size's own, the model's, or none */
  source: 'size' | 'model' | null;
  /** One plain sentence when something needs attention, else null */
  note: string | null;
}

const blank = (v: string | null | undefined) => v == null || v.trim() === '';

/** The DOE rating that applies to one pump size of a model. */
export function doeRating(hiTypeCode: string, model: DoeModelValues, size: DoeSizeValues): DoeRating {
  const own = !blank(size.basic_model) || size.pei_cl != null || size.pei_vl != null;
  const basic_model = blank(size.basic_model) ? (blank(model.basic_model) ? null : model.basic_model) : size.basic_model;
  const pei_cl = size.pei_cl ?? model.pei_cl;
  const pei_vl = size.pei_vl ?? model.pei_vl;
  const anyValue = pei_cl != null || pei_vl != null;
  const source = own ? 'size' : (anyValue || basic_model) ? 'model' : null;
  const base = { basic_model, pei_cl, pei_vl, source } as const;

  if (model.doe_class === DOE_NOT_COVERED) return { ...base, status: 'not_covered', equipment_class: null, note: null };
  if (blank(model.doe_class)) {
    const likely = likelyDoeClass(hiTypeCode);
    if (likely && doeNominalSpeed(size.speed_rpm) && !anyValue) {
      return { ...base, status: 'unset', equipment_class: null, note: `${hiTypeCode} pumps are usually DOE ${likely} pumps. Enter the PEI or mark the model not covered.` };
    }
    // Values entered without a class still show; nothing to flag on other types
    return { ...base, status: anyValue ? 'rated' : 'not_applicable', equipment_class: null, note: null };
  }

  const nominal = doeNominalSpeed(size.speed_rpm);
  const equipment_class = nominal ? `${model.doe_class}.${nominal}` : null;
  if (!nominal) {
    return { ...base, status: anyValue ? 'rated' : 'not_applicable', equipment_class, note: `${size.speed_rpm} rpm is outside the DOE nominal speeds (1800 and 3600 rpm).` };
  }
  if (!anyValue) return { ...base, status: 'missing', equipment_class, note: `No PEI entered for ${equipment_class}.` };
  const worst = Math.max(pei_cl ?? 0, pei_vl ?? 0);
  if (worst > PEI_LIMIT) {
    return { ...base, status: 'above_limit', equipment_class, note: `PEI ${worst.toFixed(2)} is above ${PEI_LIMIT.toFixed(2)}: this pump does not meet the DOE standard.` };
  }
  return { ...base, status: 'rated', equipment_class, note: null };
}

/** A typed PEI: blank is null, otherwise a number above 0 and below 10. Throws a plain message. */
export function parsePei(value: unknown, label = 'PEI'): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(n) || n <= 0 || n >= 10) throw new Error(`${label} must be a number above 0, such as 0.92`);
  return Math.round(n * 100) / 100;
}

/** "PEIcl 0.92 · PEIvl 0.45", or null when neither is entered */
export function peiText(r: Pick<DoeRating, 'pei_cl' | 'pei_vl'>): string | null {
  const parts = [r.pei_cl != null ? `PEIcl ${r.pei_cl.toFixed(2)}` : null, r.pei_vl != null ? `PEIvl ${r.pei_vl.toFixed(2)}` : null].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}
