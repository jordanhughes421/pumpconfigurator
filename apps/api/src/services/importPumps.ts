// Bulk import of the pump catalog: one row per pump size, carrying its model and
// family. Pure planning only (no database); bulkImport.ts loads and saves.

import { DOE_SCOPE_CODES, FLOW_REGIMES, HI_TYPE_CODES, ORIENTATIONS, STAGING, familyTypeProblem, standardTypeOf } from '@magnum-opus/shared';
import {
  type CellValue, type ColumnDef, type FieldChange, type ParsedRow, type PlannedRow, type RowIssue,
  diffRow, markDuplicates, sameValue,
} from './importTable.js';

export const PUMP_COLUMNS: ColumnDef[] = [
  { key: 'family', header: 'Family', type: 'text', required: true, max: 100, help: 'Product family the model belongs to. A new name adds a family.', example: 'End Suction ANSI', aliases: ['family name', 'pump family'] },
  { key: 'hi_type_code', header: 'Pump type', type: 'text', required: true, options: HI_TYPE_CODES, help: `Hydraulic Institute type (${HI_TYPE_CODES.join(', ')}) or one of your custom types such as OH1-MAG. It decides the component list of the pump.`, example: 'OH1', aliases: ['hi type', 'hi type code', 'type'] },
  { key: 'model_code', header: 'Model', type: 'text', required: true, max: 50, help: 'Model code. Rows with the same model share the model columns.', example: 'ES-6x4-13', aliases: ['model code'] },
  { key: 'size_designation', header: 'Size', type: 'text', required: true, max: 50, help: 'Name of the size within the model. Rows are matched on model and size.', example: '6x4-13/300', aliases: ['size designation', 'size name'] },
  { key: 'impeller_diameter_mm', header: 'Impeller diameter (mm)', type: 'number', min: 1, max: 5000, help: 'Rated impeller diameter of this size in millimetres. Needed for a new size.', example: 300, aliases: ['impeller diameter', 'impeller mm'] },
  { key: 'speed_rpm', header: 'Speed (rpm)', type: 'integer', min: 1, max: 30000, help: 'Speed of this size. Left blank on a new size, the model rated speed is used.', example: 1750, aliases: ['speed'] },
  { key: 'num_stages', header: 'Stages', type: 'integer', min: 1, max: 100, help: 'Number of stages of this size.', example: 1, aliases: ['num stages', 'number of stages'] },
  { key: 'rated_flow_m3h', header: 'Rated flow (m³/h)', type: 'number', min: 0, max: 1000000, help: 'Flow at best efficiency in cubic metres per hour.', example: 160, aliases: ['rated flow', 'bep flow'] },
  { key: 'rated_head_m', header: 'Rated head (m)', type: 'number', min: 0, max: 100000, help: 'Head at best efficiency in metres. Selection needs it.', example: 52, aliases: ['rated head', 'bep head'] },
  { key: 'rated_efficiency', header: 'Rated efficiency (%)', type: 'number', min: 0, max: 100, help: 'Efficiency at best efficiency point, in percent.', example: 78, aliases: ['rated efficiency', 'efficiency'] },
  { key: 'rated_power_kw', header: 'Rated power (kW)', type: 'number', min: 0, max: 1000000, help: 'Absorbed power at best efficiency in kilowatts.', example: 29, aliases: ['rated power'] },
  { key: 'rated_npshr_m', header: 'Rated NPSHr (m)', type: 'number', min: 0, max: 1000, help: 'NPSH required at best efficiency in metres.', example: 2.4, aliases: ['rated npshr', 'npshr'] },
  { key: 'min_flow_m3h', header: 'Min flow (m³/h)', type: 'number', min: 0, max: 1000000, help: 'Lowest flow the size is offered for. Selection needs it.', example: 40, aliases: ['min flow', 'minimum flow'] },
  { key: 'max_flow_m3h', header: 'Max flow (m³/h)', type: 'number', min: 0, max: 1000000, help: 'Highest flow the size is offered for. Selection needs it.', example: 240, aliases: ['max flow', 'maximum flow'] },
  { key: 'max_impeller_mm', header: 'Model max impeller (mm)', type: 'number', min: 1, max: 5000, help: 'Largest impeller the model takes. Needed for a new model.', example: 330, aliases: ['max impeller', 'max impeller mm'] },
  { key: 'min_impeller_mm', header: 'Model min impeller (mm)', type: 'number', min: 1, max: 5000, help: 'Smallest impeller the model takes. Needed for a new model.', example: 260, aliases: ['min impeller', 'min impeller mm'] },
  { key: 'rated_speed_rpm', header: 'Model rated speed (rpm)', type: 'integer', min: 1, max: 30000, help: 'Nominal speed of the model. Needed for a new model.', example: 1750, aliases: ['rated speed', 'model speed'] },
  { key: 'frame_size', header: 'Frame', type: 'text', max: 20, help: 'Bearing frame or power end.', example: 'MTX', aliases: ['frame size'] },
  { key: 'suction_size_mm', header: 'Suction (mm)', type: 'integer', min: 1, max: 5000, help: 'Suction nozzle size in millimetres.', example: 150, aliases: ['suction size', 'suction'] },
  { key: 'discharge_size_mm', header: 'Discharge (mm)', type: 'integer', min: 1, max: 5000, help: 'Discharge nozzle size in millimetres.', example: 100, aliases: ['discharge size', 'discharge'] },
  { key: 'max_stages', header: 'Model max stages', type: 'integer', min: 1, max: 100, help: 'Most stages the model can have.', example: 1, aliases: ['max stages'] },
  { key: 'max_power_kw', header: 'Frame power limit (kW)', type: 'number', min: 0, max: 1000000, help: 'Highest power the frame takes, in kilowatts.', example: 75, aliases: ['max power', 'max power kw'] },
  { key: 'max_temperature_c', header: 'Max temperature (°C)', type: 'number', min: -273, max: 2000, help: 'Highest liquid temperature in degrees Celsius.', example: 120, aliases: ['max temperature'] },
  { key: 'max_pressure_bar', header: 'Max pressure (bar)', type: 'number', min: 0, max: 5000, help: 'Highest working pressure in bar.', example: 16, aliases: ['max pressure'] },
  { key: 'weight_kg', header: 'Weight (kg)', type: 'number', min: 0, max: 1000000, help: 'Bare pump weight in kilograms.', example: 310, aliases: ['weight'] },
  { key: 'doe_class', header: 'DOE class', type: 'enum', options: DOE_SCOPE_CODES, help: 'US DOE pump equipment class of the model (ESCC, ESFM, IL, RSV, ST), or not_covered. The nominal speed is added per size.', example: 'ESFM', aliases: ['doe equipment class', 'equipment class'] },
  { key: 'doe_basic_model', header: 'DOE basic model', type: 'text', max: 100, help: 'Basic model number the model is certified to DOE under.', example: 'ES-6x4-13-18', aliases: ['basic model', 'basic model number'] },
  { key: 'pei_cl', header: 'PEIcl', type: 'number', min: 0.01, max: 9.99, help: 'Constant load PEI of the model, as rated by you. Not calculated by the app.', example: 0.93, aliases: ['pei cl', 'pei constant load'] },
  { key: 'pei_vl', header: 'PEIvl', type: 'number', min: 0.01, max: 9.99, help: 'Variable load PEI of the model, as rated by you.', example: 0.46, aliases: ['pei vl', 'pei variable load'] },
  { key: 'manufactured_in_us', header: 'Made in the US', type: 'boolean', help: 'yes when the bare pump is manufactured in the United States. BABA needs it.', example: 'yes', aliases: ['manufactured in us', 'us made'] },
  { key: 'size_doe_basic_model', header: 'Size DOE basic model', type: 'text', max: 100, help: 'Only when this size has its own basic model, such as another nominal speed. Blank uses the model value.' },
  { key: 'size_pei_cl', header: 'Size PEIcl', type: 'number', min: 0.01, max: 9.99, help: 'Only when this size has its own constant load PEI. Blank uses the model value.' },
  { key: 'size_pei_vl', header: 'Size PEIvl', type: 'number', min: 0.01, max: 9.99, help: 'Only when this size has its own variable load PEI. Blank uses the model value.' },
  { key: 'flow_regime', header: 'Flow regime', type: 'enum', options: FLOW_REGIMES, help: 'For a new family. Left blank, radial.', example: 'radial' },
  { key: 'orientation', header: 'Orientation', type: 'enum', options: ORIENTATIONS, help: 'For a new family. Left blank, it follows the pump type.', example: 'horizontal' },
  { key: 'staging', header: 'Staging', type: 'enum', options: STAGING, help: 'For a new family. Left blank, it follows the model max stages.', example: 'single_stage' },
];

export const SIZE_KEYS = ['impeller_diameter_mm', 'speed_rpm', 'num_stages', 'rated_flow_m3h', 'rated_head_m', 'rated_efficiency', 'rated_power_kw', 'rated_npshr_m', 'min_flow_m3h', 'max_flow_m3h', 'size_doe_basic_model', 'size_pei_cl', 'size_pei_vl'] as const;
export const MODEL_KEYS = ['max_impeller_mm', 'min_impeller_mm', 'rated_speed_rpm', 'frame_size', 'suction_size_mm', 'discharge_size_mm', 'max_stages', 'max_power_kw', 'max_temperature_c', 'max_pressure_bar', 'weight_kg', 'doe_class', 'doe_basic_model', 'pei_cl', 'pei_vl', 'manufactured_in_us'] as const;
const FAMILY_KEYS = ['flow_regime', 'orientation', 'staging'] as const;

type Values = Record<string, CellValue>;
export interface ExistingFamily { id: string; name: string; hi_type_code: string }
export interface ExistingModel { id: string; family_id: string; model_code: string; values: Values }
export interface ExistingSize { id: string; model_id: string; size_designation: string; values: Values }
export interface ExistingCatalog {
  families: ExistingFamily[]; models: ExistingModel[]; sizes: ExistingSize[];
  /** Pump types that have a parts list (standard and custom); the standard types when left out */
  pump_types?: string[];
}

/** What saving one row does. Ids are set for records that exist; null means create. */
export interface PumpRowOp {
  family: { id: string | null; name: string; hi_type_code: string; flow_regime: string; orientation: string; staging: string };
  model: { id: string | null; model_code: string; set: Values };
  size: { id: string | null; size_designation: string; set: Values };
}

const key = (v: CellValue | undefined) => String(v ?? '').trim().toLowerCase();
const filled = (v: CellValue | undefined): v is string | number | boolean => v !== null && v !== undefined;
const pick = (values: Values, keys: readonly string[]): Values =>
  Object.fromEntries(keys.filter(k => filled(values[k])).map(k => [k, values[k]]));

/** Orientation a pump type normally has: vertically suspended, inline overhung, or horizontal. */
export function defaultOrientation(hiTypeCode: string): string {
  const t = standardTypeOf(hiTypeCode) ?? hiTypeCode;
  if (t.startsWith('VS')) return 'vertical';
  if (['OH3', 'OH4', 'OH5'].includes(t)) return 'inline';
  return 'horizontal';
}

/**
 * Plan a pump catalog import. Each row is a size; its model and family are created
 * when they do not exist yet, and model columns are updated when a row fills them in.
 */
export function planPumps(rows: ParsedRow[], existing: ExistingCatalog): { plan: PlannedRow[]; ops: Map<number, PumpRowOp> } {
  const familyByKey = new Map(existing.families.map(f => [`${f.hi_type_code}|${key(f.name)}`, f]));
  const familyById = new Map(existing.families.map(f => [f.id, f]));
  const modelByCode = new Map(existing.models.map(m => [key(m.model_code), m]));
  const sizeByKey = new Map(existing.sizes.map(s => [`${s.model_id}|${key(s.size_designation)}`, s]));
  const header = (k: string) => PUMP_COLUMNS.find(c => c.key === k)!.header;
  const knownTypes: readonly string[] = existing.pump_types ?? HI_TYPE_CODES;

  markDuplicates(rows, r => (r.values.model_code && r.values.size_designation ? `${key(r.values.model_code)}|${key(r.values.size_designation)}` : null), 'model and size');

  // The first row of each model in the file sets its model columns; later rows must agree
  const firstOfModel = new Map<string, ParsedRow>();
  const newFamiliesListed = new Set<string>();
  const ops = new Map<number, PumpRowOp>();

  const plan = rows.map((row): PlannedRow => {
    const v = row.values;
    const issues: RowIssue[] = [...row.issues];
    const label = [v.model_code, v.size_designation].filter(Boolean).join(' · ') || `Row ${row.line}`;
    for (const k of ['family', 'hi_type_code', 'model_code', 'size_designation']) {
      if (!filled(v[k]) && !issues.some(i => i.column === k)) issues.push({ column: k, message: `${header(k)} is required` });
    }
    const hiType = String(v.hi_type_code ?? '').trim().toUpperCase();
    v.hi_type_code = hiType;
    if (issues.length === 0) {
      const typeProblem = familyTypeProblem(hiType, knownTypes);
      if (typeProblem) issues.push({ column: 'hi_type_code', message: typeProblem });
    }
    if (issues.length > 0) return { line: row.line, action: 'error', label, changes: [], issues };

    const modelKey = key(v.model_code);
    const model = modelByCode.get(modelKey);
    let family = familyByKey.get(`${hiType}|${key(v.family)}`) ?? null;

    if (model) {
      const owner = familyById.get(model.family_id)!;
      if (key(owner.name) !== key(v.family) || owner.hi_type_code !== hiType) {
        issues.push({ column: 'family', message: `Model ${model.model_code} is already in family ${owner.name} (${owner.hi_type_code}). Use that family and pump type, or another model code.` });
      }
      family = owner;
    }

    const first = firstOfModel.get(modelKey);
    if (!first) firstOfModel.set(modelKey, row);
    else {
      if (key(first.values.family) !== key(v.family) || first.values.hi_type_code !== hiType) {
        issues.push({ column: 'family', message: `Row ${first.line} puts model ${v.model_code} in a different family or pump type` });
      }
      for (const k of MODEL_KEYS) {
        if (filled(v[k]) && filled(first.values[k]) && !sameValue(v[k], first.values[k])) {
          issues.push({ column: k, message: `${header(k)} differs from row ${first.line} for the same model` });
        }
      }
    }

    // A new model takes its required columns from this row or the first row of the model
    const modelSource = { ...pick(first?.values ?? {}, MODEL_KEYS), ...pick(v, MODEL_KEYS) };
    if (!model) {
      for (const k of ['max_impeller_mm', 'min_impeller_mm', 'rated_speed_rpm']) {
        if (!filled(modelSource[k])) issues.push({ column: k, message: `${header(k)} is required for a new model` });
      }
    }
    const merged = { ...(model?.values ?? {}), ...modelSource };
    if (filled(merged.min_impeller_mm) && filled(merged.max_impeller_mm) && (merged.min_impeller_mm as number) > (merged.max_impeller_mm as number)) {
      issues.push({ column: 'min_impeller_mm', message: 'Model min impeller is larger than the max impeller' });
    }

    const size = model ? sizeByKey.get(`${model.id}|${key(v.size_designation)}`) : undefined;
    const sizeSet = pick(v, SIZE_KEYS);
    if (!size) {
      if (!filled(sizeSet.impeller_diameter_mm)) issues.push({ column: 'impeller_diameter_mm', message: 'Impeller diameter is required for a new size' });
      if (!filled(sizeSet.speed_rpm) && filled(merged.rated_speed_rpm)) sizeSet.speed_rpm = merged.rated_speed_rpm;
    }
    const sizeNow = { ...(size?.values ?? {}), ...sizeSet };
    if (filled(sizeNow.min_flow_m3h) && filled(sizeNow.max_flow_m3h) && (sizeNow.min_flow_m3h as number) > (sizeNow.max_flow_m3h as number)) {
      issues.push({ column: 'min_flow_m3h', message: 'Min flow is larger than max flow' });
    }
    const d = sizeNow.impeller_diameter_mm;
    if (filled(d) && filled(merged.max_impeller_mm) && filled(merged.min_impeller_mm)
      && ((d as number) > (merged.max_impeller_mm as number) || (d as number) < (merged.min_impeller_mm as number))) {
      issues.push({ column: 'impeller_diameter_mm', message: `Impeller diameter ${d} mm is outside the model range ${merged.min_impeller_mm} to ${merged.max_impeller_mm} mm` });
    }
    if (issues.length > 0) return { line: row.line, action: 'error', label, changes: [], issues };

    const changes: FieldChange[] = [];
    const familyKey = `${hiType}|${key(v.family)}`;
    if (!family && !newFamiliesListed.has(familyKey)) {
      newFamiliesListed.add(familyKey);
      changes.push({ column: 'family', from: null, to: `${v.family} (new family)` });
    }
    const modelSet = model ? Object.fromEntries(diffRow(pick(v, MODEL_KEYS), model.values, [...MODEL_KEYS]).map(c => [c.column, c.to])) : modelSource;
    if (!model) {
      // Only the first row of a new model lists the model itself as a change
      if (first === undefined) {
        changes.push({ column: 'model_code', from: null, to: `${v.model_code} (new model)` });
        for (const k of MODEL_KEYS) if (filled(modelSource[k])) changes.push({ column: k, from: null, to: modelSource[k] });
      }
    } else {
      changes.push(...diffRow(pick(v, MODEL_KEYS), model.values, [...MODEL_KEYS]));
    }
    if (!size) for (const k of SIZE_KEYS) { if (filled(sizeSet[k])) changes.push({ column: k, from: null, to: sizeSet[k] }); }
    else changes.push(...diffRow(sizeSet, size.values, [...SIZE_KEYS]));

    const maxStages = (merged.max_stages as number | null | undefined) ?? 1;
    ops.set(row.line, {
      family: {
        id: family?.id ?? null, name: String(v.family), hi_type_code: hiType,
        flow_regime: (v.flow_regime as string | null) ?? 'radial',
        orientation: (v.orientation as string | null) ?? defaultOrientation(hiType),
        staging: (v.staging as string | null) ?? (maxStages > 1 ? 'multi_stage' : 'single_stage'),
      },
      model: { id: model?.id ?? null, model_code: String(v.model_code), set: modelSet },
      size: { id: size?.id ?? null, size_designation: String(v.size_designation), set: size ? Object.fromEntries(diffRow(sizeSet, size.values, [...SIZE_KEYS]).map(c => [c.column, c.to])) : sizeSet },
    });
    const action = !size ? 'create' : changes.length > 0 ? 'update' : 'unchanged';
    return { line: row.line, action, label, changes, issues };
  });

  // Family columns only apply to a new family; say so rather than ignore them silently
  for (const p of plan) {
    const op = ops.get(p.line);
    const row = rows.find(r => r.line === p.line)!;
    if (op?.family.id && FAMILY_KEYS.some(k => filled(row.values[k])) && p.action !== 'error') {
      p.note = 'Flow regime, orientation and staging are set when a family is added; this family exists, so they are left as they are.';
    }
  }
  return { plan, ops };
}
