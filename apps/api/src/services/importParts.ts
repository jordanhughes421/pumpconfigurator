// Bulk import of model engineering data: the parts list of each model (usage,
// quantity, spare class) and the numbers of its parts (your own part number,
// pattern number, revision). Pure planning only; bulkImport.ts loads and saves.
//
// Both kinds update rows that already exist. The parts list is built, and part
// numbers are generated, in Model setup, because those steps follow the pump type
// and the numbering pattern.

import { PART_USAGES, SPARE_CLASSES } from './modelParts.js';
import {
  type CellValue, type ColumnDef, type ParsedRow, type PlannedRow, type RowIssue,
  diffRow, markDuplicates, normalizeHeader,
} from './importTable.js';

type Values = Record<string, CellValue>;
const filled = (v: CellValue | undefined): v is string | number | boolean => v !== null && v !== undefined;
const loose = (v: CellValue | undefined) => normalizeHeader(String(v ?? ''));

const MODEL_COL: ColumnDef = { key: 'model_code', header: 'Model', type: 'text', required: true, max: 50, help: 'Model code, as in the catalog.', example: 'ES-6x4-13', aliases: ['model code'] };
const COMPONENT_COL: ColumnDef = { key: 'component', header: 'Part', type: 'text', required: true, max: 100, help: 'Part name as shown in Model setup, for example Impeller or Casing Wear Ring.', example: 'Impeller', aliases: ['component', 'part name', 'description'] };

export const PARTS_LIST_COLUMNS: ColumnDef[] = [
  MODEL_COL,
  COMPONENT_COL,
  { key: 'usage', header: 'Usage', type: 'enum', options: PART_USAGES, help: 'standard: on every pump. optional: can be added. not_used: this model does not have it.', example: 'standard' },
  { key: 'quantity', header: 'Quantity', type: 'integer', min: 1, max: 999, help: 'Quantity per pump, or per stage for parts that repeat with each stage.', example: 1, aliases: ['qty'] },
  { key: 'spare_class', header: 'Spare class', type: 'enum', options: [...SPARE_CLASSES, 'none'], help: 'commissioning, operating or capital spare. none means it is not a spare.', example: 'operating', aliases: ['spare'] },
  { key: 'is_domestic', header: 'US origin', type: 'boolean', help: 'yes when the part is mined, produced or manufactured in the United States, no when it is not. BABA needs it.', example: 'yes', aliases: ['origin us', 'us made', 'domestic', 'is domestic'] },
  { key: 'component_cost', header: 'Part cost', type: 'number', min: 0, max: 9999999999, help: 'Internal cost of one piece, for the BABA 55 % cost test. Use one currency for the whole pump. Only an admin can load or download it.', example: 480, aliases: ['component cost', 'cost'] },
  { key: 'notes', header: 'Notes', type: 'text', max: 2000, help: 'Anything else worth recording.', example: '' },
];

export const WETTED_AREA_COLUMNS: ColumnDef[] = [
  MODEL_COL,
  { key: 'size_designation', header: 'Size', type: 'text', max: 50, help: 'Size within the model. Left blank, the area applies to every size of the model.', example: '6x4-13/300', aliases: ['size name', 'size designation'] },
  COMPONENT_COL,
  { key: 'wetted_area_cm2', header: 'Wetted area (cm²)', type: 'number', min: 0.01, max: 10000000, help: 'Surface of one piece in contact with the liquid, in square centimetres. For parts that repeat with each stage, one stage.', example: 1850, aliases: ['wetted area', 'area', 'wetted area cm2'] },
];

export const PART_NUMBER_COLUMNS: ColumnDef[] = [
  MODEL_COL,
  COMPONENT_COL,
  { key: 'material_code', header: 'Material code', type: 'text', required: true, max: 30, help: 'Material the part is made of, as in Catalog, Materials.', example: 'SS_CF8M', aliases: ['material'] },
  { key: 'generated_number', header: 'Part number', type: 'text', max: 100, help: 'The number generated from the numbering pattern. For reference only; it is not changed by the import.', example: 'ES6413-0230-S6', aliases: ['generated number', 'our part number'] },
  { key: 'external_number', header: 'Your part number', type: 'text', max: 100, help: 'The number from your own system (ERP or drawing register). Shown in place of the generated number when filled in.', example: '4401-2207-316', aliases: ['external number', 'erp number', 'item number'] },
  { key: 'pattern_number', header: 'Pattern number', type: 'text', max: 50, help: 'Casting pattern the part is made from.', example: 'D-5727', aliases: ['pattern'] },
  { key: 'revision', header: 'Revision', type: 'text', max: 10, help: '1 to 10 letters or digits.', example: 'B', aliases: ['rev'] },
  { key: 'notes', header: 'Notes', type: 'text', max: 2000, help: 'Anything else worth recording.', example: '' },
];

export interface ExistingModelPart {
  id: string;
  model_code: string;
  component_key: string;
  component_name: string;
  values: Values;
}
export interface ExistingPart extends ExistingModelPart {
  /** The part that holds the numbers: itself, or the part it shares. */
  target_id: string;
  material_code: string;
}

interface Located<T> { hit?: T; issues: RowIssue[] }

/** Find the record a row means by model, part name (or key) and, for numbered parts, material. */
function locate<T extends ExistingModelPart & { material_code?: string }>(v: Values, all: T[], needMaterial: boolean, missingHint: string): Located<T> {
  const issues: RowIssue[] = [];
  const header: Record<string, string> = { model_code: 'Model', component: 'Part', material_code: 'Material code' };
  for (const k of ['model_code', 'component', ...(needMaterial ? ['material_code'] : [])]) {
    if (!filled(v[k])) issues.push({ column: k, message: `${header[k]} is required` });
  }
  if (issues.length > 0) return { issues };
  const ofModel = all.filter(p => loose(p.model_code) === loose(v.model_code));
  if (ofModel.length === 0) return { issues: [{ column: 'model_code', message: `Model ${v.model_code} ${missingHint}` }] };
  const ofPart = ofModel.filter(p => loose(p.component_name) === loose(v.component) || loose(p.component_key) === loose(v.component));
  if (ofPart.length === 0) return { issues: [{ column: 'component', message: `Model ${v.model_code} has no part called "${v.component}". Download the current list to see the names.` }] };
  if (!needMaterial) return { hit: ofPart[0], issues };
  const hit = ofPart.find(p => loose(p.material_code) === loose(v.material_code));
  if (!hit) return { issues: [{ column: 'material_code', message: `${ofPart[0].component_name} of model ${v.model_code} has no numbered part in ${v.material_code}. Generate part numbers in Model setup first.` }] };
  return { hit, issues };
}

/** Plan updates to the parts lists of models. Returns the fields to set per row. */
export function planPartsList(rows: ParsedRow[], existing: ExistingModelPart[], opts: { seesCost?: boolean } = {}): { plan: PlannedRow[]; ops: Map<number, { id: string; set: Values }> } {
  const ops = new Map<number, { id: string; set: Values }>();
  const located = rows.map(row => ({ row, ...locate(row.values, existing, false, 'has no parts list yet, or is not in the catalog. Build the parts list in Model setup first.') }));
  markDuplicates(located.map(l => ({ line: l.row.line, issues: l.issues, hit: l.hit })), r => r.hit?.id ?? null, 'model and part');

  const plan = located.map(({ row, hit, issues: found }): PlannedRow => {
    const issues = [...row.issues, ...found];
    if (opts.seesCost === false && filled(row.values.component_cost)) {
      issues.push({ column: 'component_cost', message: 'Only an admin can load part costs. Clear this column to load the rest.' });
    }
    const label = [row.values.model_code, hit?.component_name ?? row.values.component].filter(Boolean).join(' · ') || `Row ${row.line}`;
    if (issues.length > 0 || !hit) return { line: row.line, action: 'error', label, changes: [], issues };
    // "none" clears the spare class, which a blank cell cannot do
    const current = { ...hit.values, spare_class: hit.values.spare_class ?? 'none' };
    const changes = diffRow(row.values, current, ['usage', 'quantity', 'spare_class', 'is_domestic', 'component_cost', 'notes']);
    if (changes.length > 0) ops.set(row.line, { id: hit.id, set: Object.fromEntries(changes.map(c => [c.column, c.to])) });
    return { line: row.line, action: changes.length > 0 ? 'update' : 'unchanged', label, changes, issues };
  });
  return { plan, ops };
}

/** A wetted part of one size, with the area on file (null = none yet). */
export interface ExistingWettedArea extends ExistingModelPart {
  size_id: string;
  size_designation: string;
}
export interface WettedAreaOp { size_id: string; component_key: string; wetted_area_cm2: number }

/** Plan wetted areas per model, size and part. A row without a size applies to every size of the model. */
export function planWettedAreas(rows: ParsedRow[], existing: ExistingWettedArea[]): { plan: PlannedRow[]; ops: Map<number, WettedAreaOp[]> } {
  const ops = new Map<number, WettedAreaOp[]>();
  const located = rows.map(row => {
    const v = row.values;
    const size = filled(v.size_designation) ? loose(v.size_designation) : null;
    const { hit, issues } = locate(v, existing, false, 'has no parts list yet, or is not in the catalog. Build the parts list in Model setup first.');
    let targets: ExistingWettedArea[] = [];
    if (hit) {
      const ofPart = existing.filter(e => loose(e.model_code) === loose(hit.model_code) && e.component_key === hit.component_key);
      targets = size === null ? ofPart : ofPart.filter(e => loose(e.size_designation) === size);
      if (targets.length === 0) issues.push({ column: 'size_designation', message: `Model ${v.model_code} has no size called "${v.size_designation}"` });
    }
    return { line: row.line, row, hit, targets, issues };
  });
  markDuplicates(located, r => (r.hit && r.targets.length > 0 ? `${r.hit.model_code}|${loose(r.row.values.size_designation)}|${r.hit.component_key}` : null), 'model, size and part');

  // A row for one size wins over a row for every size, whichever comes first
  const named = new Set(located.filter(l => filled(l.row.values.size_designation) && filled(l.row.values.wetted_area_cm2)).flatMap(l => l.targets.map(t => `${t.size_id}|${t.component_key}`)));

  const plan = located.map(({ row, hit, targets, issues: found }): PlannedRow => {
    const issues = [...row.issues, ...found];
    const v = row.values;
    const label = [v.model_code, v.size_designation ?? 'every size', hit?.component_name ?? v.component].filter(Boolean).join(' · ') || `Row ${row.line}`;
    if (issues.length > 0 || !hit) return { line: row.line, action: 'error', label, changes: [], issues };
    const area = v.wetted_area_cm2;
    if (typeof area !== 'number') return { line: row.line, action: 'skip', label, changes: [], issues, note: 'No area entered' };
    const all = !filled(v.size_designation);
    const wanted = Math.round(area * 100) / 100;
    const touched = targets
      .filter(t => !all || !named.has(`${t.size_id}|${t.component_key}`))
      .filter(t => t.values.wetted_area_cm2 !== wanted);
    if (touched.length === 0) return { line: row.line, action: 'unchanged', label, changes: [], issues };
    ops.set(row.line, touched.map(t => ({ size_id: t.size_id, component_key: t.component_key, wetted_area_cm2: wanted })));
    const before = [...new Set(touched.map(t => t.values.wetted_area_cm2))];
    return {
      line: row.line,
      action: before.every(b => b === null) ? 'create' : 'update',
      label,
      changes: [{ column: 'wetted_area_cm2', from: before.length === 1 ? before[0] : 'several values', to: wanted }],
      issues,
    };
  });
  return { plan, ops };
}

/** Plan updates to part numbers: your own number, the pattern number, revision and notes. */
export function planPartNumbers(rows: ParsedRow[], existing: ExistingPart[]): { plan: PlannedRow[]; ops: Map<number, { id: string; set: Values }> } {
  const ops = new Map<number, { id: string; set: Values }>();
  const located = rows.map(row => ({ row, ...locate(row.values, existing, true, 'has no numbered parts yet, or is not in the catalog. Generate part numbers in Model setup first.') }));
  // Two models sharing one part edit the same record, so they count as the same row
  markDuplicates(located.map(l => ({ line: l.row.line, issues: l.issues, hit: l.hit })), r => r.hit?.target_id ?? null, 'part');

  const plan = located.map(({ row, hit, issues: found }): PlannedRow => {
    const issues = [...row.issues, ...found];
    const v = row.values;
    const label = [v.model_code, hit?.component_name ?? v.component, v.material_code].filter(Boolean).join(' · ') || `Row ${row.line}`;
    if (filled(v.revision) && !/^[A-Za-z0-9.]{1,10}$/.test(String(v.revision))) {
      issues.push({ column: 'revision', message: 'Revision must be 1 to 10 letters or digits' });
    }
    if (issues.length > 0 || !hit) return { line: row.line, action: 'error', label, changes: [], issues };
    const wanted = { ...v, revision: filled(v.revision) ? String(v.revision).toUpperCase() : null };
    const changes = diffRow(wanted, hit.values, ['external_number', 'pattern_number', 'revision', 'notes']);
    if (changes.length > 0) ops.set(row.line, { id: hit.target_id, set: Object.fromEntries(changes.map(c => [c.column, c.to])) });
    return { line: row.line, action: changes.length > 0 ? 'update' : 'unchanged', label, changes, issues };
  });
  return { plan, ops };
}
