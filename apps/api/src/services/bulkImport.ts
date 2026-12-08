// Bulk import — load catalog data from Excel or CSV.
//
// Each import kind (materials, prices, ...) names its columns, how a row is matched
// to an existing record, and how it is saved. An import is always two steps: a
// preview that changes nothing and lists, per row, what would be added or changed
// and what is wrong; then an apply that re-reads the same file and saves in one
// transaction. Imports only add and update. They never delete, and a blank cell
// leaves the current value as it is.
//
// Pure planning functions are at the top (unit tested); data access is below.

import { PrismaClient, Prisma } from '@prisma/client';
import ExcelJS from 'exceljs';
import { MATERIAL_GROUPS } from '@magnum-opus/shared';
import { ModelPartError } from './modelParts.js';
import { PRICE_KINDS, getPriceBook, type PriceKind } from './pricing.js';
import {
  type CellValue, type ColumnDef, type ParsedRow, type PlannedRow, type RowIssue,
  diffRow, markDuplicates, normalizeHeader, parseCsv, readRows, summarize, toCsv,
} from './importTable.js';

const prisma = new PrismaClient();
type Tx = Prisma.TransactionClient;

export const IMPORT_KINDS = ['materials', 'prices'] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

export interface KindInfo {
  key: ImportKind;
  label: string;
  description: string;
  /** How a row finds the record it updates. */
  matching: string;
  columns: ColumnDef[];
  /** True when the import needs a price book to load into. */
  needs_book?: boolean;
}

// --- Materials ---------------------------------------------------------------

const MATERIAL_COLUMNS: ColumnDef[] = [
  { key: 'material_code', header: 'Material code', type: 'text', required: true, max: 30, help: 'Your short code for the material. Rows are matched on this code.', example: 'SS_CF8M' },
  { key: 'common_name', header: 'Name', type: 'text', required: true, max: 100, help: 'The name shown in material lists.', example: '316 Stainless Steel (Cast)', aliases: ['common name', 'material name', 'description'] },
  { key: 'material_group', header: 'Group', type: 'enum', required: true, options: MATERIAL_GROUPS, help: 'Material family, used for galvanic and certification checks.', example: 'ss_austenitic', aliases: ['material group'] },
  { key: 'specification', header: 'Specification', type: 'text', max: 100, help: 'Standard and grade.', example: 'ASTM A743 CF8M', aliases: ['spec', 'standard'] },
  { key: 'uns_number', header: 'UNS number', type: 'text', max: 10, help: 'Unified Numbering System designation.', example: 'J92900', aliases: ['uns'] },
  { key: 'short_code', header: 'Part number code', type: 'text', max: 12, help: 'Short code used as the material segment of generated part numbers.', example: 'S6', aliases: ['short code'] },
  { key: 'max_temperature_c', header: 'Max temperature (°C)', type: 'number', min: -273, max: 2000, help: 'Highest service temperature in degrees Celsius.', example: 425, aliases: ['max temperature', 'max temp c'] },
  { key: 'max_pressure_bar', header: 'Max pressure (bar)', type: 'number', min: 0, max: 5000, help: 'Highest working pressure in bar.', example: 40, aliases: ['max pressure'] },
  { key: 'lead_content_pct', header: 'Lead content (%)', type: 'number', min: 0, max: 100, help: 'Lead content by weight, for the NSF 372 weighted average.', example: 0, aliases: ['lead content', 'lead pct', 'lead'] },
  { key: 'is_ferrous', header: 'Ferrous', type: 'boolean', help: 'yes or no. Iron and steel are ferrous.', example: 'yes', aliases: ['is ferrous'] },
  { key: 'domestic_source_available', header: 'Domestic source', type: 'boolean', help: 'yes or no. Whether a domestic source exists (BABA).', example: 'yes', aliases: ['domestic', 'domestic source available'] },
  { key: 'density_kg_m3', header: 'Density (kg/m³)', type: 'number', min: 0, max: 30000, help: 'Density in kilograms per cubic metre.', example: 7750, aliases: ['density', 'density kg m3'] },
  { key: 'notes', header: 'Notes', type: 'text', max: 2000, help: 'Anything else worth recording.', example: '' },
];

const MATERIAL_FIELDS: Record<string, string> = {
  material_code: 'materialCode', common_name: 'commonName', material_group: 'materialGroup', specification: 'specification',
  uns_number: 'unsNumber', short_code: 'shortCode', max_temperature_c: 'maxTemperatureC', max_pressure_bar: 'maxPressureBar',
  lead_content_pct: 'leadContentPct', is_ferrous: 'isFerrous', domestic_source_available: 'domesticSourceAvailable',
  density_kg_m3: 'densityKgM3', notes: 'notes',
};

export type MaterialRecord = Record<string, CellValue> & { material_code: string };

/** Decide, row by row, whether a material is new, changed or the same. */
export function planMaterials(rows: ParsedRow[], existing: MaterialRecord[]): PlannedRow[] {
  const byCode = new Map(existing.map(m => [m.material_code.toUpperCase(), m]));
  markDuplicates(rows, r => (typeof r.values.material_code === 'string' ? r.values.material_code.toUpperCase() : null), 'material code');
  const dataKeys = MATERIAL_COLUMNS.map(c => c.key).filter(k => k !== 'material_code');

  return rows.map(row => {
    const issues = [...row.issues];
    const code = row.values.material_code as string | null;
    const label = [code, row.values.common_name].filter(Boolean).join(' ') || `Row ${row.line}`;
    if (!code) issues.push({ column: 'material_code', message: 'Material code is required' });
    else if (!/^[A-Za-z0-9][A-Za-z0-9_.\-/ ]*$/.test(code)) issues.push({ column: 'material_code', message: 'Material code may hold letters, digits, spaces and _ . - / only' });

    const current = code ? byCode.get(code.toUpperCase()) : undefined;
    if (!current) {
      for (const key of ['common_name', 'material_group']) {
        const alreadyFlagged = issues.some(i => i.column === key);
        if (row.values[key] === null || row.values[key] === undefined) {
          if (!alreadyFlagged) issues.push({ column: key, message: `${MATERIAL_COLUMNS.find(c => c.key === key)!.header} is required for a new material` });
        }
      }
    }
    if (issues.length > 0) return { line: row.line, action: 'error', label, changes: [], issues };
    if (!current) {
      const changes = dataKeys.filter(k => row.values[k] !== null && row.values[k] !== undefined).map(k => ({ column: k, from: null, to: row.values[k] }));
      return { line: row.line, action: 'create', label, changes, issues };
    }
    const changes = diffRow(row.values, current, dataKeys);
    return { line: row.line, action: changes.length > 0 ? 'update' : 'unchanged', label, changes, issues };
  });
}

// --- Prices ------------------------------------------------------------------

const KIND_NAMES: Record<PriceKind, string> = {
  pump_size: 'Pump size', construction: 'Construction', part: 'Part', motor: 'Motor',
  baseplate: 'Baseplate', seal_type: 'Seal', coupling_type: 'Coupling',
};

const PRICE_COLUMNS: ColumnDef[] = [
  { key: 'kind', header: 'Type', type: 'enum', required: true, options: Object.values(KIND_NAMES), help: 'What the price is for.', example: 'Pump size', aliases: ['kind', 'price type'] },
  { key: 'group', header: 'Model or group', type: 'text', max: 100, help: 'The pump model for sizes, constructions and parts. Leave as downloaded for the others.', example: 'OH1-6x4-13', aliases: ['group', 'model', 'model code'] },
  { key: 'item', header: 'Item', type: 'text', required: true, max: 300, help: 'The item as listed under Catalog, Prices. Download the current list to get every item spelled correctly.', example: '6x4-13/300', aliases: ['label', 'description'] },
  { key: 'price', header: 'Price', type: 'number', min: 0, max: 9999999999, help: 'Selling price in the book\'s currency. A row with no price is skipped, so unpriced items can stay in the file.', example: 12500, aliases: ['list price', 'sell price', 'unit price'] },
  { key: 'cost', header: 'Cost', type: 'number', min: 0, max: 9999999999, help: 'Internal cost, for margin. Never shown on customer documents.', example: 7750 },
  { key: 'lead_time_weeks', header: 'Lead time (weeks)', type: 'integer', min: 0, max: 520, help: 'Whole weeks.', example: 8, aliases: ['lead time', 'lead time weeks'] },
  { key: 'ref_id', header: 'Reference', type: 'text', max: 60, help: 'Filled in by the download. It identifies the item exactly, so leave it as it is; clear it only on rows you add by hand.', example: '', aliases: ['ref id', 'id'] },
];

export interface PriceableItem {
  kind: PriceKind;
  ref_id: string;
  label: string;
  group: string;
  price: number | null;
  cost: number | null;
  lead_time_weeks: number | null;
}

/** A row matched to the item it prices; kept beside the plan for the apply step. */
export interface PriceTarget {
  kind: PriceKind;
  ref_id: string;
  price: number;
  cost: number | null;
  lead_time_weeks: number | null;
}

const kindFromName = (name: CellValue): PriceKind | null =>
  (Object.keys(KIND_NAMES) as PriceKind[]).find(k => KIND_NAMES[k] === name) ?? null;
const loose = (v: CellValue | undefined) => normalizeHeader(String(v ?? ''));

/** Match each price row to a priceable item and decide whether it is new, changed or the same. */
export function planPrices(rows: ParsedRow[], items: PriceableItem[]): { plan: PlannedRow[]; targets: Map<number, PriceTarget> } {
  const byRef = new Map(items.map(it => [`${it.kind}|${it.ref_id}`, it]));
  const targets = new Map<number, PriceTarget>();
  const matched = new Map<number, PriceableItem>();

  const prepared = rows.map(row => {
    const issues: RowIssue[] = [...row.issues];
    const kind = kindFromName(row.values.kind ?? null);
    const itemText = row.values.item as string | null;
    const label = [row.values.group, itemText].filter(Boolean).join(' · ') || `Row ${row.line}`;
    let item: PriceableItem | undefined;

    if (!kind) {
      if (!issues.some(i => i.column === 'kind')) issues.push({ column: 'kind', message: `Type is required: ${Object.values(KIND_NAMES).join(', ')}` });
    } else {
      const ref = row.values.ref_id as string | null;
      if (ref) item = byRef.get(`${kind}|${ref}`);
      if (!item) {
        const ofKind = items.filter(it => it.kind === kind);
        let hits = ofKind.filter(it => loose(it.label) === loose(itemText) || loose(it.ref_id) === loose(itemText));
        if (hits.length > 1 && row.values.group) hits = hits.filter(it => loose(it.group) === loose(row.values.group));
        else if (hits.length === 1 && row.values.group && loose(hits[0].group) !== loose(row.values.group) && ['pump_size', 'construction', 'part'].includes(kind)) hits = [];
        if (hits.length === 1) item = hits[0];
        else if (!itemText) issues.push({ column: 'item', message: 'Item is required' });
        else if (hits.length > 1) issues.push({ column: 'item', message: `${hits.length} ${KIND_NAMES[kind].toLowerCase()} items are called "${itemText}". Fill in Model or group to say which.` });
        else issues.push({ column: 'item', message: `No ${KIND_NAMES[kind].toLowerCase()} called "${itemText}"${row.values.group ? ` in ${row.values.group}` : ''}. Download the current list to see the names.` });
      }
    }
    if (item) matched.set(row.line, item);
    return { row, issues, label, item };
  });

  markDuplicates(prepared.map(p => ({ line: p.row.line, issues: p.issues, item: p.item })), r => (r.item ? `${r.item.kind}|${r.item.ref_id}` : null), 'item');

  const plan = prepared.map(({ row, issues, label, item }): PlannedRow => {
    const price = row.values.price as number | null;
    if (issues.length > 0) return { line: row.line, action: 'error', label, changes: [], issues };
    if (price === null || price === undefined) {
      if (row.values.cost !== null && row.values.cost !== undefined) {
        return { line: row.line, action: 'error', label, changes: [], issues: [{ column: 'price', message: 'A cost needs a price beside it' }] };
      }
      return { line: row.line, action: 'skip', label, changes: [], issues, note: 'No price entered' };
    }
    const it = item!;
    const round2 = (n: number) => Math.round(n * 100) / 100;
    const next = {
      price: round2(price),
      cost: row.values.cost === null || row.values.cost === undefined ? it.cost : round2(row.values.cost as number),
      lead_time_weeks: row.values.lead_time_weeks === null || row.values.lead_time_weeks === undefined ? it.lead_time_weeks : (row.values.lead_time_weeks as number),
    };
    targets.set(row.line, { kind: it.kind, ref_id: it.ref_id, ...next });
    if (it.price === null) {
      const changes = (['price', 'cost', 'lead_time_weeks'] as const).filter(k => next[k] !== null).map(k => ({ column: k, from: null, to: next[k] }));
      return { line: row.line, action: 'create', label, changes, issues };
    }
    const changes = diffRow(next, { price: it.price, cost: it.cost, lead_time_weeks: it.lead_time_weeks }, ['price', 'cost', 'lead_time_weeks']);
    return { line: row.line, action: changes.length > 0 ? 'update' : 'unchanged', label, changes, issues };
  });
  return { plan, targets };
}

// --- Kind registry -----------------------------------------------------------

export const KINDS: Record<ImportKind, KindInfo> = {
  materials: {
    key: 'materials',
    label: 'Materials',
    description: 'Material codes, names, groups, limits and lead content.',
    matching: 'Rows are matched on the material code. A code that is not in the catalog adds a material.',
    columns: MATERIAL_COLUMNS,
  },
  prices: {
    key: 'prices',
    label: 'Prices',
    description: 'Prices, costs and lead times for pump sizes, constructions, parts, motors, baseplates, seals and couplings, loaded into one price book.',
    matching: 'Rows are matched on the Reference column when it is filled in, otherwise on type, model and item name. Rows with no price are skipped.',
    columns: PRICE_COLUMNS,
    needs_book: true,
  },
};

export function isImportKind(v: unknown): v is ImportKind {
  return typeof v === 'string' && (IMPORT_KINDS as readonly string[]).includes(v);
}

export function listKinds() {
  return { kinds: IMPORT_KINDS.map(k => KINDS[k]) };
}

// --- Reading files -----------------------------------------------------------

/** Plain text of a spreadsheet cell: formulas give their result, rich text its characters. */
function cellText(v: ExcelJS.CellValue): string | number | boolean | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if ('result' in v) return cellText(v.result as ExcelJS.CellValue);
    if ('richText' in v) return v.richText.map(t => t.text).join('');
    if ('text' in v) return String(v.text);
    if ('error' in v) return null;
  }
  return String(v);
}

/** Read an uploaded file (xlsx or delimited text) into a table of cells. */
export async function readFileTable(data: Buffer, kind: ImportKind): Promise<unknown[][]> {
  if (data.length === 0) throw new ModelPartError(400, 'The file is empty.');
  const isZip = data[0] === 0x50 && data[1] === 0x4b;
  if (isZip) {
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(data as unknown as ArrayBuffer);
    } catch {
      throw new ModelPartError(400, 'The file could not be read as an Excel workbook. Save it as .xlsx or .csv and try again.');
    }
    // The sheet named for the kind, else the first sheet that is not the instructions
    const wanted = normalizeHeader(KINDS[kind].label);
    const sheet = wb.worksheets.find(s => normalizeHeader(s.name) === wanted)
      ?? wb.worksheets.find(s => normalizeHeader(s.name) !== 'instructions');
    if (!sheet) throw new ModelPartError(400, 'The workbook has no sheet with data.');
    const table: unknown[][] = [];
    sheet.eachRow({ includeEmpty: true }, (row, n) => {
      const cells: unknown[] = [];
      row.eachCell({ includeEmpty: true }, (cell, c) => { cells[c - 1] = cellText(cell.value); });
      table[n - 1] = cells;
    });
    return Array.from(table, r => r ?? []);
  }
  if (data[0] === 0xd0 && data[1] === 0xcf) {
    throw new ModelPartError(400, 'Old .xls files are not supported. In Excel choose Save As, Excel Workbook (.xlsx) or CSV.');
  }
  let text = data.toString('utf8');
  // Excel on Windows saves plain CSV in a legacy code page
  if (text.includes('�')) text = data.toString('latin1');
  return parseCsv(text);
}

// --- Current data (for the filled template and for matching) -----------------

const num = (v: Prisma.Decimal | number | null) => (v === null ? null : Number(v));

async function currentMaterials(db: Tx | PrismaClient = prisma): Promise<MaterialRecord[]> {
  const rows = await db.material.findMany({ orderBy: { materialCode: 'asc' } });
  return rows.map(m => ({
    material_code: m.materialCode, common_name: m.commonName, material_group: m.materialGroup, specification: m.specification,
    uns_number: m.unsNumber, short_code: m.shortCode, max_temperature_c: num(m.maxTemperatureC), max_pressure_bar: num(m.maxPressureBar),
    lead_content_pct: num(m.leadContentPct), is_ferrous: m.isFerrous, domestic_source_available: m.domesticSourceAvailable,
    density_kg_m3: num(m.densityKgM3), notes: m.notes,
  }));
}

async function loadImportBook(bookId: unknown) {
  if (typeof bookId !== 'string' || !bookId) throw new ModelPartError(400, 'Choose the price book to import into.');
  const detail = await getPriceBook(bookId);
  return detail;
}

async function currentRows(kind: ImportKind, opts: ImportOptions): Promise<Record<string, CellValue>[]> {
  if (kind === 'materials') return currentMaterials();
  const { items } = await loadImportBook(opts.book_id);
  const order = new Map(PRICE_KINDS.map((k, i) => [k, i]));
  return (items as PriceableItem[])
    .slice()
    .sort((a, b) => order.get(a.kind)! - order.get(b.kind)! || a.group.localeCompare(b.group) || a.label.localeCompare(b.label))
    .map(it => ({ kind: KIND_NAMES[it.kind], group: it.group, item: it.label, price: it.price, cost: it.cost, lead_time_weeks: it.lead_time_weeks, ref_id: it.ref_id }));
}

// --- Templates ---------------------------------------------------------------

export interface ImportOptions {
  book_id?: unknown;
}

/**
 * The file a user fills in: headings only, or with the current data so it can be
 * edited and loaded back. xlsx adds an Instructions sheet; csv is the data alone.
 */
export async function buildTemplate(kind: ImportKind, format: 'xlsx' | 'csv', filled: boolean, opts: ImportOptions = {}) {
  const info = KINDS[kind];
  const data = filled || info.needs_book ? await currentRows(kind, opts) : [];
  const rows = filled ? data : [];
  const name = `${kind}-${filled ? 'current' : 'template'}`;
  const table = [info.columns.map(c => c.header), ...rows.map(r => info.columns.map(c => r[c.key] ?? null))];

  if (format === 'csv') {
    return { filename: `${name}.csv`, contentType: 'text/csv; charset=utf-8', body: Buffer.from(toCsv(table), 'utf8') };
  }

  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet(info.label, { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = info.columns.map(c => ({ header: c.header, key: c.key, width: Math.max(14, Math.min(44, c.header.length + 6)) }));
  for (const r of rows) {
    sheet.addRow(info.columns.map(c => {
      const v = r[c.key] ?? null;
      return typeof v === 'boolean' ? (v ? 'yes' : 'no') : v;
    }));
  }
  const header = sheet.getRow(1);
  header.font = { bold: true };
  info.columns.forEach((c, i) => {
    const cell = header.getCell(i + 1);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: c.required ? 'FFFDE68A' : 'FFE5E7EB' } };
    cell.note = `${c.required ? 'Required. ' : ''}${c.help}${c.options ? ` One of: ${c.options.join(', ')}.` : ''}`;
    // A pick list where the column has fixed choices
    if (c.options && c.options.join(',').length < 250) {
      for (let r = 2; r <= Math.max(rows.length + 1, 500); r++) {
        sheet.getCell(r, i + 1).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${c.options.join(',')}"`] };
      }
    }
  });

  const help = wb.addWorksheet('Instructions');
  help.columns = [{ width: 26 }, { width: 12 }, { width: 70 }, { width: 30 }];
  help.addRow([`Importing ${info.label.toLowerCase()}`]).font = { bold: true, size: 14 };
  help.addRow([info.description]);
  help.addRow([info.matching]);
  help.addRow(['Importing only adds and updates. Nothing is deleted, and a blank cell leaves the current value as it is.']);
  help.addRow(['Fill in the first sheet, save, and load the file under Catalog, Import. You see every change before anything is saved.']);
  help.addRow([]);
  help.addRow(['Column', 'Required', 'What goes in it', 'Example']).font = { bold: true };
  for (const c of info.columns) {
    help.addRow([c.header, c.required ? 'Yes' : '', `${c.help}${c.options ? ` One of: ${c.options.join(', ')}.` : ''}`, c.example ?? '']);
  }
  help.getColumn(3).alignment = { wrapText: true, vertical: 'top' };

  const body = Buffer.from(await wb.xlsx.writeBuffer());
  return { filename: `${name}.xlsx`, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', body };
}

// --- Preview and apply -------------------------------------------------------

export interface ImportResult {
  kind: ImportKind;
  applied: boolean;
  file_problems: string[];
  ignored_columns: string[];
  summary: ReturnType<typeof summarize>;
  rows: PlannedRow[];
}

async function planFile(kind: ImportKind, data: Buffer, opts: ImportOptions) {
  const info = KINDS[kind];
  const table = await readFileTable(data, kind);
  const read = readRows(table, info.columns);
  if (read.fileProblems.length > 0) {
    return { read, plan: [] as PlannedRow[], targets: new Map<number, PriceTarget>(), bookId: null as string | null };
  }
  if (kind === 'materials') {
    return { read, plan: planMaterials(read.rows, await currentMaterials()), targets: new Map<number, PriceTarget>(), bookId: null };
  }
  const { book, items } = await loadImportBook(opts.book_id);
  if (book.is_sample) throw new ModelPartError(409, 'The sample book is generated by formula. Create a price book for your own prices and import into that.');
  const { plan, targets } = planPrices(read.rows, items as PriceableItem[]);
  return { read, plan, targets, bookId: book.id };
}

/** Read the file and report what an import would do. Changes nothing. */
export async function previewImport(kind: ImportKind, data: Buffer, opts: ImportOptions = {}): Promise<ImportResult> {
  const { read, plan } = await planFile(kind, data, opts);
  return { kind, applied: false, file_problems: read.fileProblems, ignored_columns: read.header.unknown, summary: summarize(plan), rows: plan };
}

/**
 * Save the file's new and changed rows in one transaction. Rows with errors stop
 * the import unless skipErrors is set, in which case the good rows are saved.
 */
export async function applyImport(kind: ImportKind, data: Buffer, opts: ImportOptions & { skipErrors?: boolean } = {}): Promise<ImportResult> {
  const { read, plan, targets, bookId } = await planFile(kind, data, opts);
  const summary = summarize(plan);
  const result: ImportResult = { kind, applied: false, file_problems: read.fileProblems, ignored_columns: read.header.unknown, summary, rows: plan };
  if (read.fileProblems.length > 0) return result;
  if (summary.error > 0 && !opts.skipErrors) return result;

  const todo = plan.filter(r => r.action === 'create' || r.action === 'update');
  const rowByLine = new Map(read.rows.map(r => [r.line, r]));
  await prisma.$transaction(async tx => {
    if (kind === 'materials') {
      for (const p of todo) {
        const values = rowByLine.get(p.line)!.values;
        const data: Record<string, unknown> = {};
        for (const [key, field] of Object.entries(MATERIAL_FIELDS)) {
          if (values[key] !== null && values[key] !== undefined) data[field] = values[key];
        }
        if (p.action === 'create') await tx.material.create({ data: data as Prisma.MaterialCreateInput });
        else {
          delete data.materialCode;
          const current = await tx.material.findFirst({ where: { materialCode: { equals: values.material_code as string, mode: 'insensitive' } } });
          if (current) await tx.material.update({ where: { id: current.id }, data });
        }
      }
    } else {
      for (const p of todo) {
        const t = targets.get(p.line)!;
        await tx.priceEntry.upsert({
          where: { priceBookId_kind_refId: { priceBookId: bookId!, kind: t.kind, refId: t.ref_id } },
          update: { price: t.price, cost: t.cost, leadTimeWeeks: t.lead_time_weeks },
          create: { priceBookId: bookId!, kind: t.kind, refId: t.ref_id, price: t.price, cost: t.cost, leadTimeWeeks: t.lead_time_weeks },
        });
      }
    }
  }, { timeout: 60_000 });
  return { ...result, applied: true };
}
