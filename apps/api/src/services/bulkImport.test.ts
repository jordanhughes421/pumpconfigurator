// Unit tests for the bulk import rules (no database needed): reading CSV, matching
// headings, checking cells, and planning what each row adds or changes.
import { describe, expect, it } from 'vitest';
import {
  type ColumnDef, coerceCell, diffRow, mapHeaders, normalizeHeader, parseCsv, parseNumber, readRows, summarize, toCsv,
} from './importTable.js';
import { KINDS, planMaterials, planPrices, type MaterialRecord, type PriceableItem } from './bulkImport.js';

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
