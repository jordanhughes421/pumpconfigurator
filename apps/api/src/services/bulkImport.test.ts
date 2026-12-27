// Unit tests for the bulk import rules (no database needed): reading CSV, matching
// headings, checking cells, and planning what each row adds or changes.
import { describe, expect, it } from 'vitest';
import {
  type ColumnDef, coerceCell, diffRow, mapHeaders, normalizeHeader, parseCsv, parseNumber, readRows, summarize, toCsv,
} from './importTable.js';
import {
  IMPORT_KINDS, KINDS, columnChoices, planMaterials, planPrices, readFileTable, writeTemplateWorkbook, type MaterialRecord, type PriceableItem,
} from './bulkImport.js';
import { defaultOrientation, planPumps, type ExistingCatalog } from './importPumps.js';
import { planPartNumbers, planPartsList, planWettedAreas, type ExistingModelPart, type ExistingWettedArea, type ExistingPart } from './importParts.js';
import { planDrivers, type DriverRecord } from './importDrivers.js';

describe('parseCsv', () => {
  it('reads quoted cells, doubled quotes and line breaks inside quotes', () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\n"two\nlines",z\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"'], ['two\nlines', 'z']]);
  });
  it('drops the byte order mark and keeps a last row with no line break', () => {
    expect(parseCsv('﻿code,name\nA,B')).toEqual([['code', 'name'], ['A', 'B']]);
  });
  it('detects semicolons and tabs, and honours the Excel sep= hint', () => {
    expect(parseCsv('a;b;c\n1,5;2;3')).toEqual([['a', 'b', 'c'], ['1,5', '2', '3']]);
    expect(parseCsv('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCsv('sep=;\na;b\n1;2')).toEqual([['a', 'b'], ['1', '2']]);
  });
  it('round-trips through toCsv', () => {
    const table = [['Name', 'Note'], ['Plain', 'has, comma'], ['Quote "q"', 'line\nbreak']];
    expect(parseCsv(toCsv(table))).toEqual(table);
    expect(toCsv([[true, false, null, 1.5]])).toBe('﻿yes,no,,1.5\r\n');
  });
});

describe('parseNumber', () => {
  it('accepts thousands separators, currency signs and decimal commas', () => {
    expect(parseNumber('1,234.50')).toBe(1234.5);
    expect(parseNumber('$ 1234.5')).toBe(1234.5);
    expect(parseNumber('1234,5')).toBe(1234.5);
    expect(parseNumber('1.234,5')).toBe(1234.5);
    expect(parseNumber('-3')).toBe(-3);
    expect(parseNumber('1e3')).toBe(1000);
  });
  it('rejects text and numbers with units', () => {
    expect(parseNumber('abc')).toBeNull();
    expect(parseNumber('12 mm')).toBeNull();
    expect(parseNumber('1,2,3')).toBeNull();
  });
});

const COLS: ColumnDef[] = [
  { key: 'code', header: 'Code', type: 'text', required: true, max: 5, help: '' },
  { key: 'max_temp_c', header: 'Max temperature (°C)', type: 'number', min: 0, max: 1000, help: '', aliases: ['max temp'] },
  { key: 'qty', header: 'Quantity', type: 'integer', min: 1, help: '' },
  { key: 'ok', header: 'Approved', type: 'boolean', help: '' },
  { key: 'group', header: 'Group', type: 'enum', options: ['cast_iron', 'ss_austenitic'], help: '' },
];
const col = (key: string) => COLS.find(c => c.key === key)!;

describe('mapHeaders', () => {
  it('matches the template heading, the key and aliases, whatever the case or punctuation', () => {
    expect(normalizeHeader('Max temperature (°C) *')).toBe('max temperature c');
    const m = mapHeaders(['CODE', 'max_temp_c', 'Quantity', '', 'Extra'], COLS);
    expect(m.keys).toEqual(['code', 'max_temp_c', 'qty', null, null]);
    expect(m.unknown).toEqual(['Extra']);
    expect(m.missing).toEqual([]);
    expect(mapHeaders(['code', 'Max Temp'], COLS).keys).toEqual(['code', 'max_temp_c']);
  });
  it('reports missing required columns and repeated columns', () => {
    expect(mapHeaders(['Quantity'], COLS).missing).toEqual(['Code']);
    expect(mapHeaders(['Code', 'code'], COLS).duplicated).toEqual(['code']);
  });
});

describe('coerceCell', () => {
  it('trims text and limits its length', () => {
    expect(coerceCell(col('code'), '  AB ')).toEqual({ value: 'AB' });
    expect(coerceCell(col('code'), 'ABCDEF')).toHaveProperty('error');
  });
  it('treats blank as no value', () => {
    for (const c of COLS) expect(coerceCell(c, '  ')).toEqual({ value: null });
    expect(coerceCell(col('qty'), null)).toEqual({ value: null });
  });
  it('checks numbers, whole numbers and limits', () => {
    expect(coerceCell(col('max_temp_c'), '425.5')).toEqual({ value: 425.5 });
    expect(coerceCell(col('max_temp_c'), 425)).toEqual({ value: 425 });
    expect(coerceCell(col('max_temp_c'), 'hot')).toEqual({ error: 'Max temperature (°C) must be a number, not "hot"' });
    expect(coerceCell(col('max_temp_c'), '1200')).toHaveProperty('error');
    expect(coerceCell(col('qty'), '2.5')).toHaveProperty('error');
    expect(coerceCell(col('qty'), '0')).toHaveProperty('error');
  });
  it('reads yes and no in the usual spellings', () => {
    for (const t of ['yes', 'Y', 'TRUE', '1', true]) expect(coerceCell(col('ok'), t)).toEqual({ value: true });
    for (const t of ['no', 'N', 'false', '0', false]) expect(coerceCell(col('ok'), t)).toEqual({ value: false });
    expect(coerceCell(col('ok'), 'maybe')).toHaveProperty('error');
  });
  it('matches a choice loosely and lists the choices when it is wrong', () => {
    expect(coerceCell(col('group'), 'SS Austenitic')).toEqual({ value: 'ss_austenitic' });
    expect(coerceCell(col('group'), 'brass')).toEqual({ error: 'Group "brass" is not one of: cast_iron, ss_austenitic' });
  });
});

describe('readRows', () => {
  it('numbers rows as the spreadsheet does, skips blank rows and keeps cell errors on the row', () => {
    const r = readRows([['Code', 'Quantity'], ['A', '2'], ['', ''], ['B', 'x']], COLS);
    expect(r.fileProblems).toEqual([]);
    expect(r.rows.map(x => x.line)).toEqual([2, 4]);
    expect(r.rows[0]).toMatchObject({ values: { code: 'A', qty: 2 }, issues: [] });
    expect(r.rows[1].issues).toEqual([{ column: 'qty', message: 'Quantity must be a number, not "x"' }]);
  });
  it('explains a file it cannot use', () => {
    expect(readRows([], COLS).fileProblems).toEqual(['The file is empty.']);
    expect(readRows([['foo', 'bar'], ['1', '2']], COLS).fileProblems[0]).toMatch(/None of the column headings/);
    expect(readRows([['Quantity'], ['1']], COLS).fileProblems).toEqual(['Missing column: Code.']);
    expect(readRows([['Code']], COLS).fileProblems).toEqual(['The file has headings but no rows.']);
  });
});

describe('diffRow', () => {
  it('ignores blank cells and equal values', () => {
    expect(diffRow({ a: null, b: 'x', c: 2, d: 3 }, { a: 'keep', b: 'x', c: 2.0000000001, d: 4 }, ['a', 'b', 'c', 'd']))
      .toEqual([{ column: 'd', from: 4, to: 3 }]);
  });
});

const row = (line: number, values: Record<string, unknown>) => ({ line, values: values as never, issues: [] });

describe('planMaterials', () => {
  const existing: MaterialRecord[] = [
    { material_code: 'CI_A48', common_name: 'Gray Cast Iron', material_group: 'cast_iron', lead_content_pct: 0, notes: null },
  ];
  it('adds new codes, updates changed ones and leaves the rest', () => {
    const plan = planMaterials([
      row(2, { material_code: 'SS_CF8M', common_name: '316 SS', material_group: 'ss_austenitic', max_temperature_c: 425 }),
      row(3, { material_code: 'ci_a48', common_name: null, material_group: null, lead_content_pct: 0.05 }),
      row(4, { material_code: 'CI_A48', common_name: 'Gray Cast Iron', material_group: 'cast_iron' }),
    ], existing);
    expect(plan.map(p => p.action)).toEqual(['create', 'update', 'error']);
    expect(plan[1].changes).toEqual([{ column: 'lead_content_pct', from: 0, to: 0.05 }]);
    expect(plan[2].issues[0].message).toMatch(/Same material code as row 3/);
    expect(planMaterials([row(2, { material_code: 'CI_A48', common_name: 'Gray Cast Iron' })], existing)[0].action).toBe('unchanged');
  });
  it('needs a name and group only for a new material', () => {
    const plan = planMaterials([row(2, { material_code: 'NEW', common_name: null, material_group: null })], existing);
    expect(plan[0].action).toBe('error');
    expect(plan[0].issues.map(i => i.column)).toEqual(['common_name', 'material_group']);
  });
  it('carries cell errors through and rejects odd codes', () => {
    const bad = { line: 2, values: { material_code: 'A;B', common_name: 'x', material_group: 'cast_iron' } as never, issues: [{ column: 'notes', message: 'too long' }] };
    const plan = planMaterials([bad], existing);
    expect(plan[0].action).toBe('error');
    expect(plan[0].issues).toHaveLength(2);
  });
});

describe('planPrices', () => {
  const item = (over: Partial<PriceableItem>): PriceableItem => ({ kind: 'pump_size', ref_id: 'id-1', label: '6x4-13/300', group: 'OH1-6x4', price: null, cost: null, lead_time_weeks: null, ...over });
  const items = [
    item({}),
    item({ ref_id: 'id-2', label: '6x4-13/300', group: 'OH2-6x4', price: 9000, cost: 5000, lead_time_weeks: 8 }),
    item({ kind: 'seal_type', ref_id: 'packed', label: 'packed', group: 'Seals', price: 250 }),
  ];
  it('matches on the reference first, and skips rows with no price', () => {
    const { plan, targets } = planPrices([
      row(2, { kind: 'Pump size', group: 'renamed', item: 'renamed', price: 12500.456, ref_id: 'id-1' }),
      row(3, { kind: 'Pump size', group: 'OH2-6x4', item: '6x4-13/300', ref_id: 'id-2' }),
    ], items);
    expect(plan.map(p => p.action)).toEqual(['create', 'skip']);
    expect(targets.get(2)).toEqual({ kind: 'pump_size', ref_id: 'id-1', price: 12500.46, cost: null, lead_time_weeks: null });
    expect(plan[1].note).toBe('No price entered');
  });
  it('matches by name within the model, and asks which when the name repeats', () => {
    const byName = planPrices([row(2, { kind: 'Pump size', group: 'oh2-6X4', item: '6x4-13/300', price: 9500 })], items);
    expect(byName.plan[0]).toMatchObject({ action: 'update', changes: [{ column: 'price', from: 9000, to: 9500 }] });
    // Cost and lead time are kept when the row leaves them blank
    expect(byName.targets.get(2)).toMatchObject({ ref_id: 'id-2', cost: 5000, lead_time_weeks: 8 });
    const unclear = planPrices([row(2, { kind: 'Pump size', item: '6x4-13/300', price: 1 })], items);
    expect(unclear.plan[0].issues[0].message).toMatch(/2 pump size items are called/);
  });
  it('reports unknown items, repeated items and a cost without a price', () => {
    const { plan } = planPrices([
      row(2, { kind: 'Seal', item: 'Packed', price: 250 }),
      row(3, { kind: 'Seal', item: 'packed', price: 300 }),
      row(4, { kind: 'Seal', item: 'unobtainium', price: 1 }),
      row(5, { kind: 'Pump size', item: '6x4-13/300', group: 'OH9', price: 1 }),
      row(6, { kind: 'Pump size', ref_id: 'id-1', item: 'x', cost: 5 }),
      row(7, { kind: null, item: 'x', price: 5 }),
    ], items);
    expect(plan.map(p => p.action)).toEqual(['unchanged', 'error', 'error', 'error', 'error', 'error']);
    expect(plan[1].issues[0].message).toMatch(/Same item as row 2/);
    expect(plan[2].issues[0].message).toMatch(/No seal called "unobtainium"/);
    expect(plan[3].issues[0].message).toMatch(/in OH9/);
    expect(plan[4].issues[0].message).toMatch(/cost needs a price/);
    expect(summarize(plan)).toMatchObject({ total: 6, unchanged: 1, error: 5 });
  });
});

describe('import kinds', () => {
  it('every kind has unique column keys and headings that map back to themselves', () => {
    for (const kind of Object.values(KINDS)) {
      const m = mapHeaders(kind.columns.map(c => c.header), kind.columns);
      expect(m.keys).toEqual(kind.columns.map(c => c.key));
      expect(new Set(m.keys).size).toBe(kind.columns.length);
    }
  });
});

describe('planPumps', () => {
  const existing: ExistingCatalog = {
    families: [{ id: 'f1', name: 'End Suction', hi_type_code: 'OH1' }],
    models: [{ id: 'm1', family_id: 'f1', model_code: 'ES-6x4', values: { max_impeller_mm: 330, min_impeller_mm: 260, rated_speed_rpm: 1750, max_stages: 1, frame_size: null } }],
    sizes: [{ id: 's1', model_id: 'm1', size_designation: '6x4/300', values: { impeller_diameter_mm: 300, speed_rpm: 1750, rated_flow_m3h: 160, rated_head_m: 50 } }],
  };
  const base = { family: 'End Suction', hi_type_code: 'OH1', model_code: 'ES-6x4' };

  it('adds a size to an existing model and updates a size and its model', () => {
    const { plan, ops } = planPumps([
      row(2, { ...base, size_designation: '6x4/320', impeller_diameter_mm: 320, rated_flow_m3h: 170 }),
      row(3, { ...base, size_designation: '6x4/300', rated_head_m: 52, frame_size: 'MTX' }),
      row(4, { ...base, size_designation: '6X4/300 ' }),
    ], existing);
    expect(plan.map(p => p.action)).toEqual(['create', 'update', 'error']);
    expect(ops.get(2)).toMatchObject({ family: { id: 'f1' }, model: { id: 'm1', set: {} }, size: { id: null, set: { impeller_diameter_mm: 320, speed_rpm: 1750, rated_flow_m3h: 170 } } });
    expect(plan[1].changes).toEqual([{ column: 'frame_size', from: null, to: 'MTX' }, { column: 'rated_head_m', from: 50, to: 52 }]);
    expect(ops.get(3)).toMatchObject({ model: { id: 'm1', set: { frame_size: 'MTX' } }, size: { id: 's1', set: { rated_head_m: 52 } } });
    expect(plan[2].issues[0].message).toMatch(/Same model and size as row 3/);
  });
  it('leaves a matching row unchanged', () => {
    const { plan } = planPumps([row(2, { ...base, size_designation: '6x4/300', impeller_diameter_mm: 300, max_impeller_mm: 330 })], existing);
    expect(plan[0]).toMatchObject({ action: 'unchanged', changes: [] });
  });
  it('creates a family and model once, and later rows of the model reuse its columns', () => {
    const fresh = { family: 'Ring Section', hi_type_code: 'BB4', model_code: 'RS-4x3' };
    const { plan, ops } = planPumps([
      row(2, { ...fresh, size_designation: 'A', impeller_diameter_mm: 200, max_impeller_mm: 220, min_impeller_mm: 180, rated_speed_rpm: 3560, max_stages: 8 }),
      row(3, { ...fresh, size_designation: 'B', impeller_diameter_mm: 210 }),
    ], existing);
    expect(plan.map(p => p.action)).toEqual(['create', 'create']);
    expect(plan[0].changes.slice(0, 2).map(c => c.to)).toEqual(['Ring Section (new family)', 'RS-4x3 (new model)']);
    expect(plan[1].changes.map(c => c.column)).toEqual(['impeller_diameter_mm', 'speed_rpm']);
    expect(ops.get(3)).toMatchObject({
      family: { id: null, orientation: 'horizontal', staging: 'multi_stage', flow_regime: 'radial' },
      model: { id: null, set: { max_impeller_mm: 220, rated_speed_rpm: 3560 } },
      size: { set: { impeller_diameter_mm: 210, speed_rpm: 3560 } },
    });
  });
  it('explains what a new model or size is missing and catches impossible values', () => {
    const { plan } = planPumps([
      row(2, { family: 'New', hi_type_code: 'VS1', model_code: 'VT-1', size_designation: 'A', impeller_diameter_mm: 200 }),
      row(3, { ...base, size_designation: 'new' }),
      row(4, { ...base, size_designation: 'big', impeller_diameter_mm: 400 }),
      row(5, { ...base, size_designation: 'flows', impeller_diameter_mm: 300, min_flow_m3h: 50, max_flow_m3h: 40 }),
      row(6, { family: 'Other', hi_type_code: 'OH2', model_code: 'ES-6x4', size_designation: 'x', impeller_diameter_mm: 300 }),
      row(7, { family: null, hi_type_code: null, model_code: 'X', size_designation: null }),
    ], existing);
    expect(plan.every(p => p.action === 'error')).toBe(true);
    expect(plan[0].issues.map(i => i.column)).toEqual(['max_impeller_mm', 'min_impeller_mm', 'rated_speed_rpm']);
    expect(plan[1].issues[0].message).toBe('Impeller diameter is required for a new size');
    expect(plan[2].issues[0].message).toMatch(/outside the model range 260 to 330 mm/);
    expect(plan[3].issues[0].message).toBe('Min flow is larger than max flow');
    expect(plan[4].issues[0].message).toMatch(/already in family End Suction \(OH1\)/);
    expect(plan[5].issues.map(i => i.column)).toEqual(['family', 'hi_type_code', 'size_designation']);
  });
  it('flags rows of one model that disagree', () => {
    const fresh = { family: 'F', hi_type_code: 'OH2', model_code: 'M', max_impeller_mm: 300, min_impeller_mm: 200, rated_speed_rpm: 1750 };
    const { plan } = planPumps([
      row(2, { ...fresh, size_designation: 'A', impeller_diameter_mm: 250 }),
      row(3, { ...fresh, size_designation: 'B', impeller_diameter_mm: 250, max_impeller_mm: 310 }),
    ], existing);
    expect(plan[1].issues[0].message).toBe('Model max impeller (mm) differs from row 2 for the same model');
  });
  it('picks the usual orientation for the pump type', () => {
    expect(['OH1', 'OH4', 'BB3', 'VS6'].map(defaultOrientation)).toEqual(['horizontal', 'inline', 'horizontal', 'vertical']);
  });
});

describe('planPartsList', () => {
  const existing: ExistingModelPart[] = [
    { id: 'p1', model_code: 'ES-6x4', component_key: 'impeller', component_name: 'Impeller', values: { usage: 'standard', quantity: 1, spare_class: null, notes: null } },
    { id: 'p2', model_code: 'ES-6x4', component_key: 'wear_ring_casing', component_name: 'Casing Wear Ring', values: { usage: 'standard', quantity: 1, spare_class: 'operating', notes: null } },
  ];
  it('matches on part name or key and updates only what a row fills in', () => {
    const { plan, ops } = planPartsList([
      row(2, { model_code: 'es-6X4', component: 'impeller', quantity: 2, spare_class: 'capital' }),
      row(3, { model_code: 'ES-6x4', component: 'wear_ring_casing', spare_class: 'none' }),
      row(4, { model_code: 'ES-6x4', component: 'Casing wear ring', usage: 'standard' }),
    ], existing);
    expect(plan.map(p => p.action)).toEqual(['update', 'update', 'error']);
    expect(ops.get(2)).toEqual({ id: 'p1', set: { quantity: 2, spare_class: 'capital' } });
    expect(ops.get(3)).toEqual({ id: 'p2', set: { spare_class: 'none' } });
    expect(plan[2].issues[0].message).toMatch(/Same model and part as row 3/);
  });
  it('treats "none" on a part that is not a spare as no change', () => {
    expect(planPartsList([row(2, { model_code: 'ES-6x4', component: 'Impeller', spare_class: 'none', quantity: 1 })], existing).plan[0].action).toBe('unchanged');
  });
  it('says where to go when the model or part is not there', () => {
    const { plan } = planPartsList([
      row(2, { model_code: 'NOPE', component: 'Impeller' }),
      row(3, { model_code: 'ES-6x4', component: 'Flux capacitor' }),
      row(4, { model_code: null, component: null }),
    ], existing);
    expect(plan[0].issues[0].message).toMatch(/Build the parts list in Model setup first/);
    expect(plan[1].issues[0].message).toMatch(/has no part called "Flux capacitor"/);
    expect(plan[2].issues.map(i => i.column)).toEqual(['model_code', 'component']);
  });
});

describe('part origin and cost in the parts list', () => {
  const existing: ExistingModelPart[] = [
    { id: 'p1', model_code: 'ES-6x4', component_key: 'impeller', component_name: 'Impeller', values: { usage: 'standard', quantity: 1, spare_class: null, notes: null, is_domestic: null, component_cost: null } },
  ];
  const rows = () => [row(2, { model_code: 'ES-6x4', component: 'Impeller', is_domestic: false, component_cost: 480 })];
  it('loads both, a "no" included', () => {
    expect(planPartsList(rows(), existing).ops.get(2)).toEqual({ id: 'p1', set: { is_domestic: false, component_cost: 480 } });
  });
  it('refuses costs from someone who may not see them', () => {
    const { plan, ops } = planPartsList(rows(), existing, { seesCost: false });
    expect(plan[0].issues[0]).toMatchObject({ column: 'component_cost', message: expect.stringMatching(/Only an admin/) });
    expect(ops.size).toBe(0);
  });
});

describe('planWettedAreas', () => {
  const at = (size: string, area: number | null): ExistingWettedArea => ({
    id: 'p1', model_code: 'ES-6x4', component_key: 'impeller', component_name: 'Impeller', size_id: size, size_designation: size, values: { wetted_area_cm2: area },
  });
  const existing = [at('A', null), at('B', 900)];
  it('adds, changes and leaves areas alone', () => {
    const { plan, ops } = planWettedAreas([
      row(2, { model_code: 'ES-6x4', size_designation: 'a', component: 'impeller', wetted_area_cm2: 850.123 }),
      row(3, { model_code: 'ES-6x4', size_designation: 'B', component: 'Impeller', wetted_area_cm2: 900 }),
    ], existing);
    expect(plan.map(p => p.action)).toEqual(['create', 'unchanged']);
    expect(ops.get(2)).toEqual([{ size_id: 'A', component_key: 'impeller', wetted_area_cm2: 850.12 }]);
  });
  it('applies a row without a size to every size, except where a row names the size', () => {
    const { ops } = planWettedAreas([
      row(2, { model_code: 'ES-6x4', component: 'Impeller', wetted_area_cm2: 700 }),
      row(3, { model_code: 'ES-6x4', size_designation: 'B', component: 'Impeller', wetted_area_cm2: 950 }),
    ], existing);
    expect(ops.get(2)!.map(o => o.size_id)).toEqual(['A']);
    expect(ops.get(3)!.map(o => o.size_id)).toEqual(['B']);
  });
  it('skips a row without an area and reports an unknown size', () => {
    const { plan } = planWettedAreas([
      row(2, { model_code: 'ES-6x4', size_designation: 'A', component: 'Impeller', wetted_area_cm2: null }),
      row(3, { model_code: 'ES-6x4', size_designation: 'C', component: 'Impeller', wetted_area_cm2: 1 }),
    ], existing);
    expect(plan[0].action).toBe('skip');
    expect(plan[1].issues[0].message).toMatch(/no size called "C"/);
  });
});

describe('planPartNumbers', () => {
  const part = (over: Partial<ExistingPart>): ExistingPart => ({
    id: 'a', target_id: 'a', model_code: 'ES-6x4', component_key: 'impeller', component_name: 'Impeller', material_code: 'SS_CF8M',
    values: { generated_number: 'ES-0230-S6', external_number: null, pattern_number: null, revision: 'A', notes: null }, ...over,
  });
  const existing = [part({}), part({ id: 'b', target_id: 'a', model_code: 'ES-8x6' }), part({ id: 'c', target_id: 'c', material_code: 'CI_A48' })];

  it('fills in your number, pattern and revision; the generated number is never changed', () => {
    const { plan, ops } = planPartNumbers([
      row(2, { model_code: 'ES-6x4', component: 'Impeller', material_code: 'ss_cf8m', generated_number: 'SOMETHING-ELSE', external_number: 'ERP-1', pattern_number: 'D-5727', revision: 'b' }),
      row(3, { model_code: 'ES-6x4', component: 'Impeller', material_code: 'CI_A48', revision: 'A' }),
    ], existing);
    expect(plan.map(p => p.action)).toEqual(['update', 'unchanged']);
    expect(ops.get(2)).toEqual({ id: 'a', set: { external_number: 'ERP-1', pattern_number: 'D-5727', revision: 'B' } });
  });
  it('updates a shared part once and rejects a second row for it', () => {
    const { plan, ops } = planPartNumbers([
      row(2, { model_code: 'ES-8x6', component: 'Impeller', material_code: 'SS_CF8M', external_number: 'ERP-1' }),
      row(3, { model_code: 'ES-6x4', component: 'Impeller', material_code: 'SS_CF8M', external_number: 'ERP-2' }),
    ], existing);
    expect(ops.get(2)).toEqual({ id: 'a', set: { external_number: 'ERP-1' } });
    expect(plan[1]).toMatchObject({ action: 'error', issues: [{ message: 'Same part as row 2. Keep one of them.' }] });
  });
  it('checks the revision and points to Model setup for a part with no number', () => {
    const { plan } = planPartNumbers([
      row(2, { model_code: 'ES-6x4', component: 'Impeller', material_code: 'SS_CF8M', revision: 'rev 2!' }),
      row(3, { model_code: 'ES-6x4', component: 'Impeller', material_code: 'BRONZE' }),
    ], existing);
    expect(plan[0].issues[0].message).toBe('Revision must be 1 to 10 letters or digits');
    expect(plan[1].issues[0].message).toMatch(/no numbered part in BRONZE\. Generate part numbers in Model setup first/);
  });
});

describe('planDrivers', () => {
  const motors: DriverRecord[] = [
    { model_number: 'EM4115T', manufacturer: 'Baldor', power_kw: 37.3, power_hp: 50, speed_rpm: 1780, voltage: '460V', enclosure: 'TEFC', frame: '326T', full_load_amps: null },
  ];
  it('adds a new motor from horsepower and works out kW and poles', () => {
    const { plan, values } = planDrivers('motor', [
      row(2, { model_number: 'EM2333T', power_kw: null, power_hp: 15, speed_rpm: 1765, voltage: '460V', enclosure: 'TEFC', frame: '254T' }),
    ], motors);
    expect(plan[0].action).toBe('create');
    expect(values.get(2)).toMatchObject({ power_kw: 11.19, power_hp: 15, poles: 4, frequency_hz: 60 });
  });
  it('updates a motor matched on its model number, capitals ignored, and leaves blank cells alone', () => {
    const { plan } = planDrivers('motor', [row(2, { model_number: 'em4115t', full_load_amps: 60, frame: null })], motors);
    expect(plan[0].action).toBe('update');
    expect(plan[0].changes).toEqual([{ column: 'full_load_amps', from: null, to: 60 }]);
  });
  it('does not call rounding between kW and hp a change', () => {
    const same = planDrivers('motor', [row(2, { model_number: 'EM4115T', power_hp: 50 })], motors);
    expect(same.plan[0].action).toBe('unchanged');
    const more = planDrivers('motor', [row(2, { model_number: 'EM4115T', power_hp: 60 })], motors);
    expect(more.plan[0].changes).toEqual([{ column: 'power_kw', from: 37.3, to: 44.76 }, { column: 'power_hp', from: 50, to: 60 }]);
  });
  it('says what a new motor still needs', () => {
    const { plan } = planDrivers('motor', [row(2, { model_number: 'NEW-1', manufacturer: 'X' })], motors);
    expect(plan[0].action).toBe('error');
    expect(plan[0].issues.map(i => i.column)).toEqual(['power_kw', 'speed_rpm', 'voltage', 'enclosure', 'frame']);
  });
  it('flags a repeated model number and a wrong phase', () => {
    const { plan } = planDrivers('motor', [
      row(2, { model_number: 'EM4115T', phase: 2 }),
      row(3, { model_number: 'em4115t', frame: '326TS' }),
    ], motors);
    expect(plan.map(p => p.action)).toEqual(['error', 'error']);
    expect(plan[1].issues[0].message).toMatch(/Same model number as row 2/);
  });
  it('plans drives the same way, needing current, voltage and enclosure when new', () => {
    const drives: DriverRecord[] = [{ model_number: 'VFD-65', power_kw: 37, output_current_a: 65, voltage: '480V', enclosure: 'NEMA 1', has_bypass: false }];
    const { plan } = planDrivers('drive', [
      row(2, { model_number: 'VFD-65', has_bypass: true }),
      row(3, { model_number: 'VFD-77', power_kw: 45, output_current_a: 77, voltage: '480V', enclosure: 'NEMA 12' }),
      row(4, { model_number: 'VFD-96', power_kw: 55 }),
    ], drives);
    expect(plan.map(p => p.action)).toEqual(['update', 'create', 'error']);
    expect(plan[0].changes).toEqual([{ column: 'has_bypass', from: false, to: true }]);
    expect(plan[2].issues.map(i => i.column)).toEqual(['output_current_a', 'voltage', 'enclosure']);
  });
});

describe('Excel templates', () => {
  it('offers pick lists for fixed choices, yes/no and catalog references', () => {
    const lists = columnChoices(KINDS.part_numbers.columns, { model_code: ['A', 'B', 'A'] });
    expect(lists.model_code).toEqual(['A', 'B']);
    expect(columnChoices(KINDS.materials.columns).is_ferrous).toEqual(['yes', 'no']);
    expect(columnChoices(KINDS.pumps.columns).hi_type_code).toContain('VS7');
  });

  for (const kind of IMPORT_KINDS) {
    it(`${kind}: the blank template reads back with every heading, and the example row passes the checks`, async () => {
      const info = KINDS[kind];
      const file = await writeTemplateWorkbook(info, [], columnChoices(info.columns));
      const blank = readRows(await readFileTable(file, kind), info.columns);
      expect(blank.header.missing).toEqual([]);
      expect(blank.header.unknown).toEqual([]);
      expect(blank.fileProblems).toEqual(['The file has headings but no rows.']);

      // The Example sheet, as if the user copied the row into the data sheet
      const example = info.columns.map(c => c.example ?? null);
      const read = readRows([info.columns.map(c => c.header), example], info.columns);
      expect(read.rows[0].issues).toEqual([]);
    });
  }

  it('a filled template reads back as the same values', async () => {
    const info = KINDS.materials;
    const row = { material_code: 'SS_CF8M', common_name: '316 (cast)', material_group: 'ss_austenitic', is_ferrous: true, density_kg_m3: 7750 };
    const file = await writeTemplateWorkbook(info, [row], columnChoices(info.columns));
    const read = readRows(await readFileTable(file, 'materials'), info.columns);
    expect(read.fileProblems).toEqual([]);
    expect(read.rows[0].values).toMatchObject(row);
  });
});
