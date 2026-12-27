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
import { prisma } from '../lib/prisma.js';
import ExcelJS from 'exceljs';
import { MATERIAL_GROUPS } from '@magnum-opus/shared';
import { ModelPartError } from './modelParts.js';
import { PRICE_KINDS, getPriceBook, type PriceKind } from './pricing.js';
import {
  type CellValue, type ColumnDef, type ParsedRow, type PlannedRow, type RowIssue,
  diffRow, markDuplicates, normalizeHeader, parseCsv, readRows, summarize, toCsv,
} from './importTable.js';
import { knownTypeCodes } from './pumpTypes.js';
import { MODEL_KEYS, PUMP_COLUMNS, SIZE_KEYS, planPumps, type ExistingCatalog } from './importPumps.js';
import {
  PARTS_LIST_COLUMNS, PART_NUMBER_COLUMNS, WETTED_AREA_COLUMNS, planPartNumbers, planPartsList, planWettedAreas,
  type ExistingModelPart, type ExistingPart, type ExistingWettedArea,
} from './importParts.js';

import { DRIVE_COLUMNS, MOTOR_COLUMNS, planDrivers, type DriverRecord } from './importDrivers.js';

type Tx = Prisma.TransactionClient;

export const IMPORT_KINDS = ['pumps', 'materials', 'motors', 'drives', 'parts_list', 'part_numbers', 'wetted_areas', 'prices'] as const;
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
  pump_size: 'Pump size', construction: 'Construction', part: 'Part', motor: 'Motor', drive: 'Drive',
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
  pumps: {
    key: 'pumps',
    label: 'Pumps',
    description: 'Families, models and sizes, one row per size, with rated values and the flow range selection uses. Values are metric.',
    matching: 'Rows are matched on model and size. A new model or family name adds it. Curves are added afterwards under Catalog, Pumps.',
    columns: PUMP_COLUMNS,
  },
  materials: {
    key: 'materials',
    label: 'Materials',
    description: 'Material codes, names, groups, limits and lead content.',
    matching: 'Rows are matched on the material code. A code that is not in the catalog adds a material.',
    columns: MATERIAL_COLUMNS,
  },
  motors: {
    key: 'motors',
    label: 'Motors',
    description: 'The motor catalog: power, speed, voltage, enclosure, frame, efficiency class and full load current.',
    matching: 'Rows are matched on the model number. A number that is not in the catalog adds a motor, offered on every pump model. Power can be given in kW or hp.',
    columns: MOTOR_COLUMNS,
  },
  drives: {
    key: 'drives',
    label: 'Drives',
    description: 'Variable speed drives: output current, voltage, enclosure, bypass and harmonic mitigation.',
    matching: 'Rows are matched on the model number. A number that is not in the catalog adds a drive.',
    columns: DRIVE_COLUMNS,
  },
  parts_list: {
    key: 'parts_list',
    label: 'Parts lists',
    description: 'For each model: which parts it uses, the quantity per pump, the spare class, and the origin and cost BABA needs.',
    matching: 'Rows are matched on model and part name. The parts list of a model is first built in Model setup; the import then updates it.',
    columns: PARTS_LIST_COLUMNS,
  },
  part_numbers: {
    key: 'part_numbers',
    label: 'Part numbers',
    description: 'Your own part numbers, pattern numbers and revisions for the numbered parts of each model.',
    matching: 'Rows are matched on model, part name and material. Part numbers are first generated in Model setup; the import then fills in your numbers. A part shared between models is updated once, for all of them.',
    columns: PART_NUMBER_COLUMNS,
  },
  wetted_areas: {
    key: 'wetted_areas',
    label: 'Wetted areas',
    description: 'The surface of each wetted part per pump size, for the NSF 372 lead average.',
    matching: 'Rows are matched on model, size and part name. A row with no size applies to every size of the model. The parts list of a model is first built in Model setup.',
    columns: WETTED_AREA_COLUMNS,
  },
  prices: {
    key: 'prices',
    label: 'Prices',
    description: 'Prices, costs and lead times for pump sizes, constructions, parts, motors, drives, baseplates, seals and couplings, loaded into one price book.',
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
    // The sheet named for the kind, else the first sheet that is not one the template adds
    const wanted = normalizeHeader(KINDS[kind].label);
    const sheet = wb.worksheets.find(s => normalizeHeader(s.name) === wanted)
      ?? wb.worksheets.find(s => !HELPER_SHEETS.includes(normalizeHeader(s.name)));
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

const MOTOR_FIELDS: Record<string, string> = {
  model_number: 'modelNumber', manufacturer: 'manufacturer', power_kw: 'powerKw', power_hp: 'powerHp', speed_rpm: 'speedRpm', poles: 'poles',
  voltage: 'voltage', phase: 'phase', frequency_hz: 'frequencyHz', enclosure: 'enclosure', frame: 'frame', efficiency_class: 'efficiencyClass',
  full_load_efficiency: 'fullLoadEfficiency', full_load_amps: 'fullLoadAmps', service_factor: 'serviceFactor', is_inverter_duty: 'isInverterDuty',
  weight_kg: 'weightKg', hazardous_class: 'hazardousClass', ul_listed: 'ulListed', fm_approved: 'fmApproved', domestic_manufactured: 'domesticManufactured',
};
const DRIVE_FIELDS: Record<string, string> = {
  model_number: 'modelNumber', manufacturer: 'manufacturer', power_kw: 'powerKw', output_current_a: 'outputCurrentA', voltage: 'voltage',
  phase_in: 'phaseIn', enclosure: 'enclosure', has_bypass: 'hasBypass', harmonic_mitigation: 'harmonicMitigation', efficiency_pct: 'efficiencyPct',
  weight_kg: 'weightKg', ul_listed: 'ulListed', domestic_manufactured: 'domesticManufactured', notes: 'notes',
};

/** A catalog row as import values: Decimal columns become numbers. */
function driverRecord(row: Record<string, unknown>, map: Record<string, string>): DriverRecord {
  const out: Record<string, CellValue> = {};
  for (const [key, field] of Object.entries(map)) {
    const v = row[field];
    out[key] = v === null || v === undefined ? null : typeof v === 'object' ? Number(v) : (v as CellValue);
  }
  return out as DriverRecord;
}

// Motors without a model number cannot be matched, so the import leaves them alone
async function currentMotors(db: Tx | PrismaClient = prisma): Promise<DriverRecord[]> {
  const rows = await db.motorOption.findMany({ where: { modelNumber: { not: null } }, orderBy: [{ powerKw: 'asc' }, { modelNumber: 'asc' }] });
  return rows.map(m => driverRecord(m, MOTOR_FIELDS));
}

async function currentDrives(db: Tx | PrismaClient = prisma): Promise<DriverRecord[]> {
  const rows = await db.driveOption.findMany({ orderBy: [{ outputCurrentA: 'asc' }, { modelNumber: 'asc' }] });
  return rows.map(d => driverRecord(d, DRIVE_FIELDS));
}

/** Motors and drives share one shape: match on the model number, create or update the filled-in cells. */
function driverHandler(what: 'motor' | 'drive'): KindHandler {
  const current = what === 'motor' ? currentMotors : currentDrives;
  const fields = what === 'motor' ? MOTOR_FIELDS : DRIVE_FIELDS;
  return {
    current: () => current(),
    async plan(rows) {
      const { plan, values } = planDrivers(what, rows, await current());
      const actionOf = new Map(plan.map(p => [p.line, p.action]));
      return {
        plan,
        async save(tx, lines) {
          for (const line of lines) {
            const row = values.get(line)!;
            const data: Record<string, unknown> = {};
            for (const [key, field] of Object.entries(fields)) {
              if (row[key] !== null && row[key] !== undefined) data[field] = row[key];
            }
            const number = row.model_number as string;
            if (what === 'motor') {
              if (actionOf.get(line) === 'create') await tx.motorOption.create({ data: data as Prisma.MotorOptionCreateInput });
              else {
                delete data.modelNumber;
                const found = await tx.motorOption.findFirst({ where: { modelNumber: { equals: number, mode: 'insensitive' } } });
                if (found) await tx.motorOption.update({ where: { id: found.id }, data });
              }
            } else if (actionOf.get(line) === 'create') await tx.driveOption.create({ data: data as Prisma.DriveOptionCreateInput });
            else {
              delete data.modelNumber;
              const found = await tx.driveOption.findFirst({ where: { modelNumber: { equals: number, mode: 'insensitive' } } });
              if (found) await tx.driveOption.update({ where: { id: found.id }, data });
            }
          }
        },
      };
    },
  };
}

async function loadImportBook(bookId: unknown) {
  if (typeof bookId !== 'string' || !bookId) throw new ModelPartError(400, 'Choose the price book to import into.');
  const detail = await getPriceBook(bookId);
  return detail;
}

const MODEL_FIELDS: Record<(typeof MODEL_KEYS)[number], string> = {
  max_impeller_mm: 'maxImpellerMm', min_impeller_mm: 'minImpellerMm', rated_speed_rpm: 'ratedSpeedRpm', frame_size: 'frameSize',
  suction_size_mm: 'suctionSizeMm', discharge_size_mm: 'dischargeSizeMm', max_stages: 'maxStages', max_power_kw: 'maxPowerKw',
  max_temperature_c: 'maxTemperatureC', max_pressure_bar: 'maxPressureBar', weight_kg: 'weightKg',
  doe_class: 'doeClass', doe_basic_model: 'doeBasicModel', pei_cl: 'peiCl', pei_vl: 'peiVl',
  manufactured_in_us: 'manufacturedInUs',
};
const SIZE_FIELDS: Record<(typeof SIZE_KEYS)[number], string> = {
  impeller_diameter_mm: 'impellerDiameterMm', speed_rpm: 'speedRpm', num_stages: 'numStages', rated_flow_m3h: 'ratedFlowM3h',
  rated_head_m: 'ratedHeadM', rated_efficiency: 'ratedEfficiency', rated_power_kw: 'ratedPowerKw', rated_npshr_m: 'ratedNpshrM',
  min_flow_m3h: 'minFlowM3h', max_flow_m3h: 'maxFlowM3h',
  size_doe_basic_model: 'doeBasicModel', size_pei_cl: 'peiCl', size_pei_vl: 'peiVl',
};
const toFields = (set: Record<string, CellValue>, map: Record<string, string>) =>
  Object.fromEntries(Object.entries(set).filter(([k]) => map[k]).map(([k, v]) => [map[k], v]));
const fromRecord = (rec: Record<string, unknown>, map: Record<string, string>): Record<string, CellValue> =>
  Object.fromEntries(Object.entries(map).map(([k, f]) => {
    const v = rec[f];
    return [k, v === null || v === undefined ? null : typeof v === 'object' ? Number(v) : (v as CellValue)];
  }));

async function currentCatalog(): Promise<{ catalog: ExistingCatalog; rows: Record<string, CellValue>[] }> {
  const families = await prisma.pumpFamily.findMany({
    orderBy: [{ hiTypeCode: 'asc' }, { name: 'asc' }],
    include: { models: { orderBy: { modelCode: 'asc' }, include: { sizes: { orderBy: { impellerDiameterMm: 'asc' } } } } },
  });
  const catalog: ExistingCatalog = { families: [], models: [], sizes: [], pump_types: await knownTypeCodes() };
  const rows: Record<string, CellValue>[] = [];
  for (const f of families) {
    catalog.families.push({ id: f.id, name: f.name, hi_type_code: f.hiTypeCode });
    for (const m of f.models) {
      const modelValues = fromRecord(m, MODEL_FIELDS);
      catalog.models.push({ id: m.id, family_id: f.id, model_code: m.modelCode, values: modelValues });
      for (const z of m.sizes) {
        const sizeValues = fromRecord(z, SIZE_FIELDS);
        catalog.sizes.push({ id: z.id, model_id: m.id, size_designation: z.sizeDesignation, values: sizeValues });
        rows.push({
          family: f.name, hi_type_code: f.hiTypeCode, model_code: m.modelCode, size_designation: z.sizeDesignation,
          ...sizeValues, ...modelValues, flow_regime: f.flowRegime, orientation: f.orientation, staging: f.staging,
        });
      }
    }
  }
  return { catalog, rows };
}

async function currentModelParts(withCost: boolean): Promise<ExistingModelPart[]> {
  const parts = await prisma.modelPart.findMany({
    include: { model: true, componentDef: true },
    orderBy: [{ model: { modelCode: 'asc' } }, { componentDef: { displayOrder: 'asc' } }],
  });
  return parts.map(p => ({
    id: p.id, model_code: p.model.modelCode, component_key: p.componentDef.componentKey, component_name: p.componentDef.displayName,
    values: {
      usage: p.usage, quantity: p.quantity, spare_class: p.spareClass, notes: p.notes, is_domestic: p.isDomestic,
      component_cost: withCost ? num(p.componentCost) : null,
    },
  }));
}

/** Every wetted part a model uses, once per size, with or without an area. */
async function currentWettedAreas(): Promise<ExistingWettedArea[]> {
  const models = await prisma.pumpModel.findMany({
    orderBy: { modelCode: 'asc' },
    include: {
      sizes: { orderBy: { impellerDiameterMm: 'asc' }, include: { wettedAreas: true } },
      parts: {
        where: { usage: { not: 'not_used' }, componentDef: { isWetted: true } },
        include: { componentDef: true },
        orderBy: { componentDef: { displayOrder: 'asc' } },
      },
    },
  });
  return models.flatMap(m => m.sizes.flatMap(s => {
    const areas = new Map(s.wettedAreas.map(a => [a.componentKey, Number(a.wettedAreaCm2)]));
    return m.parts.map(p => ({
      id: p.id, model_code: m.modelCode, component_key: p.componentDef.componentKey, component_name: p.componentDef.displayName,
      size_id: s.id, size_designation: s.sizeDesignation, values: { wetted_area_cm2: areas.get(p.componentDef.componentKey) ?? null },
    }));
  }));
}

async function currentParts(): Promise<ExistingPart[]> {
  const parts = await prisma.part.findMany({
    where: { variant: '' },
    include: { material: true, sharedPart: true, modelPart: { include: { model: true, componentDef: true } } },
    orderBy: [{ modelPart: { model: { modelCode: 'asc' } } }, { modelPart: { componentDef: { displayOrder: 'asc' } } }, { material: { materialCode: 'asc' } }],
  });
  return parts.map(p => {
    // A part that uses another model's part shows, and edits, that part's numbers
    const src = p.sharedPart ?? p;
    return {
      id: p.id, target_id: src.id, model_code: p.modelPart.model.modelCode, material_code: p.material.materialCode,
      component_key: p.modelPart.componentDef.componentKey, component_name: p.modelPart.componentDef.displayName,
      values: { generated_number: src.generatedNumber, external_number: src.externalNumber, pattern_number: src.patternNumber, revision: src.revision, notes: src.notes },
    };
  });
}

// --- Kind handlers: current data, planning and saving ------------------------

export interface ImportOptions {
  book_id?: unknown;
  /** False when the person may not see or load internal cost. */
  sees_cost?: boolean;
}

interface Planned {
  plan: PlannedRow[];
  /** Save the rows whose line numbers are given (the new and changed rows). */
  save: (tx: Tx, lines: number[]) => Promise<void>;
}

interface KindHandler {
  current: (opts: ImportOptions) => Promise<Record<string, CellValue>[]>;
  plan: (rows: ParsedRow[], opts: ImportOptions) => Promise<Planned>;
}

const PART_NUMBER_FIELDS: Record<string, string> = { external_number: 'externalNumber', pattern_number: 'patternNumber', revision: 'revision', notes: 'notes' };

const HANDLERS: Record<ImportKind, KindHandler> = {
  motors: driverHandler('motor'),
  drives: driverHandler('drive'),

  materials: {
    current: () => currentMaterials(),
    async plan(rows) {
      const plan = planMaterials(rows, await currentMaterials());
      const byLine = new Map(rows.map(r => [r.line, r]));
      const actionOf = new Map(plan.map(p => [p.line, p.action]));
      return {
        plan,
        async save(tx, lines) {
          for (const line of lines) {
            const values = byLine.get(line)!.values;
            const data: Record<string, unknown> = {};
            for (const [key, field] of Object.entries(MATERIAL_FIELDS)) {
              if (values[key] !== null && values[key] !== undefined) data[field] = values[key];
            }
            if (actionOf.get(line) === 'create') await tx.material.create({ data: data as Prisma.MaterialCreateInput });
            else {
              delete data.materialCode;
              const current = await tx.material.findFirst({ where: { materialCode: { equals: values.material_code as string, mode: 'insensitive' } } });
              if (current) await tx.material.update({ where: { id: current.id }, data });
            }
          }
        },
      };
    },
  },

  prices: {
    async current(opts) {
      const { items } = await loadImportBook(opts.book_id);
      const order = new Map(PRICE_KINDS.map((k, i) => [k, i]));
      return (items as PriceableItem[])
        .slice()
        .sort((a, b) => order.get(a.kind)! - order.get(b.kind)! || a.group.localeCompare(b.group) || a.label.localeCompare(b.label))
        .map(it => ({ kind: KIND_NAMES[it.kind], group: it.group, item: it.label, price: it.price, cost: it.cost, lead_time_weeks: it.lead_time_weeks, ref_id: it.ref_id }));
    },
    async plan(rows, opts) {
      const { book, items } = await loadImportBook(opts.book_id);
      if (book.is_sample) throw new ModelPartError(409, 'The sample book is generated by formula. Create a price book for your own prices and import into that.');
      const { plan, targets } = planPrices(rows, items as PriceableItem[]);
      return {
        plan,
        async save(tx, lines) {
          for (const line of lines) {
            const t = targets.get(line)!;
            await tx.priceEntry.upsert({
              where: { priceBookId_kind_refId: { priceBookId: book.id, kind: t.kind, refId: t.ref_id } },
              update: { price: t.price, cost: t.cost, leadTimeWeeks: t.lead_time_weeks },
              create: { priceBookId: book.id, kind: t.kind, refId: t.ref_id, price: t.price, cost: t.cost, leadTimeWeeks: t.lead_time_weeks },
            });
          }
        },
      };
    },
  },

  pumps: {
    current: async () => (await currentCatalog()).rows,
    async plan(rows) {
      const { plan, ops } = planPumps(rows, (await currentCatalog()).catalog);
      return {
        plan,
        async save(tx, lines) {
          // Families and models created by an earlier row are reused by later rows
          const familyIds = new Map<string, string>();
          const modelIds = new Map<string, string>();
          for (const line of lines) {
            const op = ops.get(line)!;
            const familyKey = `${op.family.hi_type_code}|${op.family.name.toLowerCase()}`;
            let familyId = op.family.id ?? familyIds.get(familyKey);
            if (!familyId) {
              const f = await tx.pumpFamily.create({
                data: { name: op.family.name, hiTypeCode: op.family.hi_type_code, flowRegime: op.family.flow_regime, orientation: op.family.orientation, staging: op.family.staging },
              });
              familyId = f.id;
              familyIds.set(familyKey, familyId);
            }
            const modelKey = op.model.model_code.toLowerCase();
            let modelId = op.model.id ?? modelIds.get(modelKey);
            if (!modelId) {
              const m = await tx.pumpModel.create({
                data: { familyId, modelCode: op.model.model_code, ...toFields(op.model.set, MODEL_FIELDS) } as Prisma.PumpModelUncheckedCreateInput,
              });
              modelId = m.id;
              modelIds.set(modelKey, modelId);
            } else if (op.model.id && Object.keys(op.model.set).length > 0) {
              await tx.pumpModel.update({ where: { id: modelId }, data: toFields(op.model.set, MODEL_FIELDS) });
            }
            if (!op.size.id) {
              await tx.pumpSize.create({
                data: { modelId, sizeDesignation: op.size.size_designation, ...toFields(op.size.set, SIZE_FIELDS) } as Prisma.PumpSizeUncheckedCreateInput,
              });
            } else if (Object.keys(op.size.set).length > 0) {
              await tx.pumpSize.update({ where: { id: op.size.id }, data: toFields(op.size.set, SIZE_FIELDS) });
            }
          }
        },
      };
    },
  },

  parts_list: {
    async current(opts) {
      return (await currentModelParts(opts.sees_cost !== false)).map(p => ({ model_code: p.model_code, component: p.component_name, ...p.values, spare_class: p.values.spare_class ?? 'none' }));
    },
    async plan(rows, opts) {
      const seesCost = opts.sees_cost !== false;
      const { plan, ops } = planPartsList(rows, await currentModelParts(seesCost), { seesCost });
      return {
        plan,
        async save(tx, lines) {
          for (const line of lines) {
            const { id, set } = ops.get(line)!;
            const data: Record<string, unknown> = {};
            if ('usage' in set) data.usage = set.usage;
            if ('quantity' in set) data.quantity = set.quantity;
            if ('spare_class' in set) data.spareClass = set.spare_class === 'none' ? null : set.spare_class;
            if ('is_domestic' in set) data.isDomestic = set.is_domestic;
            if ('component_cost' in set) data.componentCost = set.component_cost;
            if ('notes' in set) data.notes = set.notes;
            await tx.modelPart.update({ where: { id }, data });
          }
        },
      };
    },
  },

  wetted_areas: {
    async current() {
      return (await currentWettedAreas()).map(a => ({ model_code: a.model_code, size_designation: a.size_designation, component: a.component_name, ...a.values }));
    },
    async plan(rows) {
      const { plan, ops } = planWettedAreas(rows, await currentWettedAreas());
      return {
        plan,
        async save(tx, lines) {
          for (const { size_id: sizeId, component_key: componentKey, wetted_area_cm2: wettedAreaCm2 } of lines.flatMap(line => ops.get(line)!)) {
            await tx.componentWettedArea.upsert({
              where: { sizeId_componentKey: { sizeId, componentKey } },
              update: { wettedAreaCm2, source: 'import' },
              create: { sizeId, componentKey, wettedAreaCm2, source: 'import' },
            });
          }
        },
      };
    },
  },

  part_numbers: {
    async current() {
      return (await currentParts()).map(p => ({ model_code: p.model_code, component: p.component_name, material_code: p.material_code, ...p.values }));
    },
    async plan(rows) {
      const { plan, ops } = planPartNumbers(rows, await currentParts());
      return {
        plan,
        async save(tx, lines) {
          for (const line of lines) {
            const { id, set } = ops.get(line)!;
            await tx.part.update({ where: { id }, data: toFields(set, PART_NUMBER_FIELDS) });
          }
        },
      };
    },
  },
};

// --- Templates ---------------------------------------------------------------

/** Sheets the template adds beside the data. They are never read as data. */
const HELPER_SHEETS = ['instructions', 'example', 'lists'];

/**
 * Choices offered as a pick list in the template, per column key. Fixed choices
 * come from the column; catalog references (models, materials) are looked up.
 */
export type TemplateLists = Record<string, readonly string[]>;

export function columnChoices(columns: ColumnDef[], catalog: TemplateLists = {}): TemplateLists {
  const lists: TemplateLists = {};
  for (const c of columns) {
    const options = catalog[c.key] ?? c.options ?? (c.type === 'boolean' ? ['yes', 'no'] : undefined);
    if (options && options.length > 0) lists[c.key] = [...new Set(options)];
  }
  return lists;
}

const asCell = (v: CellValue | undefined) => (typeof v === 'boolean' ? (v ? 'yes' : 'no') : v ?? null);
function excelColumn(n: number): string {
  let s = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/**
 * The Excel workbook a user fills in. First sheet: the headings (required ones in
 * yellow, a note on each), the rows given, and checks on every cell: a pick list
 * where the column has choices, a number range where it is numeric, a length for
 * text. Then an Example sheet with one filled-in row, the Instructions, and a
 * hidden Lists sheet that the pick lists read from. Only the first sheet is read
 * back on import.
 */
export async function writeTemplateWorkbook(info: KindInfo, rows: Array<Record<string, CellValue>>, lists: TemplateLists): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet(info.label, { views: [{ state: 'frozen', ySplit: 1 }] });
  const example = wb.addWorksheet('Example', { views: [{ state: 'frozen', ySplit: 1 }] });
  const help = wb.addWorksheet('Instructions');
  const listSheet = wb.addWorksheet('Lists', { state: 'hidden' });

  const widths = () => info.columns.map(c => ({ header: c.header, key: c.key, width: Math.max(14, Math.min(44, c.header.length + 6)) }));
  sheet.columns = widths();
  example.columns = widths();
  for (const r of rows) sheet.addRow(info.columns.map(c => asCell(r[c.key])));
  example.addRow(info.columns.map(c => c.example ?? null));

  // Each pick list is a column of the Lists sheet, so long lists (every material) work
  const listRange = new Map<string, string>();
  Object.entries(lists).forEach(([key, options], i) => {
    const col = excelColumn(i + 1);
    listSheet.getCell(`${col}1`).value = info.columns.find(c => c.key === key)?.header ?? key;
    options.forEach((o, n) => { listSheet.getCell(`${col}${n + 2}`).value = o; });
    listRange.set(key, `Lists!$${col}$2:$${col}$${options.length + 1}`);
  });

  for (const s of [sheet, example]) {
    const header = s.getRow(1);
    header.font = { bold: true };
    info.columns.forEach((c, i) => {
      const cell = header.getCell(i + 1);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: c.required ? 'FFFDE68A' : 'FFE5E7EB' } };
      cell.note = `${c.required ? 'Required. ' : ''}${c.help}`;
    });
  }

  const lastRow = Math.max(rows.length + 1, 500);
  info.columns.forEach((c, i) => {
    const range = listRange.get(c.key);
    const base = { allowBlank: true, showErrorMessage: true, errorStyle: 'stop', errorTitle: c.header } as const;
    let rule: ExcelJS.DataValidation | null = null;
    if (range) {
      rule = { ...base, type: 'list', formulae: [range], error: `Pick ${c.header.toLowerCase()} from the list.` };
    } else if (c.type === 'number' || c.type === 'integer') {
      const lo = c.min ?? -1e15;
      const hi = c.max ?? 1e15;
      const what = c.type === 'integer' ? 'a whole number' : 'a number';
      rule = { ...base, type: c.type === 'integer' ? 'whole' : 'decimal', operator: 'between', formulae: [lo, hi],
        error: `${c.header} must be ${what}${c.min !== undefined || c.max !== undefined ? ` from ${lo} to ${hi}` : ''}.` };
    } else if (c.type === 'text' && c.max) {
      rule = { ...base, type: 'textLength', operator: 'lessThanOrEqual', formulae: [c.max], error: `${c.header} holds at most ${c.max} characters.` };
    }
    // One rule per column range; setting each cell makes ExcelJS write overlapping ranges Excel rejects
    const col = excelColumn(i + 1);
    if (rule) (sheet as unknown as { dataValidations: { add(range: string, rule: ExcelJS.DataValidation): void } }).dataValidations.add(`${col}2:${col}${lastRow}`, rule);
  });

  help.columns = [{ width: 26 }, { width: 12 }, { width: 70 }, { width: 30 }];
  help.addRow([`Importing ${info.label.toLowerCase()}`]).font = { bold: true, size: 14 };
  help.addRow([info.description]);
  help.addRow([info.matching]);
  help.addRow([]);
  help.addRow([`1. Fill in the "${info.label}" sheet, one row per item. Yellow headings are required on a new row.`]);
  help.addRow(['2. Cells with fixed choices have a pick list. The "Example" sheet shows one filled-in row; it is not imported.']);
  help.addRow(['3. Save the file and load it under Catalog, Import. You see every change before anything is saved.']);
  help.addRow(['Importing only adds and updates. Nothing is deleted, and a blank cell leaves the current value as it is. Keep the headings as they are.']);
  help.addRow([]);
  help.addRow(['Column', 'Required', 'What goes in it', 'Example']).font = { bold: true };
  for (const c of info.columns) {
    const choices = lists[c.key];
    const note = !choices ? '' : choices.length <= 40 ? ` One of: ${choices.join(', ')}.` : ' Pick from the list in the cell.';
    help.addRow([c.header, c.required ? 'Yes' : '', `${c.help}${note}`, c.example ?? '']);
  }
  help.getColumn(3).alignment = { wrapText: true, vertical: 'top' };

  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Catalog records a column must name exactly, offered as pick lists. */
async function catalogLists(kind: ImportKind): Promise<TemplateLists> {
  const lists: TemplateLists = {};
  if (kind === 'parts_list' || kind === 'part_numbers' || kind === 'wetted_areas') {
    lists.model_code = (await prisma.pumpModel.findMany({ select: { modelCode: true }, orderBy: { modelCode: 'asc' } })).map(m => m.modelCode);
  }
  // Standard and custom pump types that have a parts list
  if (kind === 'pumps') lists.hi_type_code = (await knownTypeCodes()).sort();
  if (kind === 'part_numbers') {
    lists.material_code = (await prisma.material.findMany({ select: { materialCode: true }, orderBy: { materialCode: 'asc' } })).map(m => m.materialCode);
  }
  return lists;
}

/**
 * The file a user fills in: headings only, or with the current data so it can be
 * edited and loaded back. xlsx adds pick lists, an example and instructions; csv
 * is the data alone.
 */
export async function buildTemplate(kind: ImportKind, format: 'xlsx' | 'csv', filled: boolean, opts: ImportOptions = {}) {
  const info = KINDS[kind];
  // A blank price template still checks that the book exists
  const data = filled || info.needs_book ? await HANDLERS[kind].current(opts) : [];
  const rows = filled ? data : [];
  const name = `${kind}-${filled ? 'current' : 'template'}`;

  if (format === 'csv') {
    const table = [info.columns.map(c => c.header), ...rows.map(r => info.columns.map(c => r[c.key] ?? null))];
    return { filename: `${name}.csv`, contentType: 'text/csv; charset=utf-8', body: Buffer.from(toCsv(table), 'utf8') };
  }
  const body = await writeTemplateWorkbook(info, rows, columnChoices(info.columns, await catalogLists(kind)));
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
  const table = await readFileTable(data, kind);
  const read = readRows(table, KINDS[kind].columns);
  if (read.fileProblems.length > 0) return { read, planned: { plan: [], save: async () => undefined } as Planned };
  return { read, planned: await HANDLERS[kind].plan(read.rows, opts) };
}

/** Read the file and report what an import would do. Changes nothing. */
export async function previewImport(kind: ImportKind, data: Buffer, opts: ImportOptions = {}): Promise<ImportResult> {
  const { read, planned } = await planFile(kind, data, opts);
  return { kind, applied: false, file_problems: read.fileProblems, ignored_columns: read.header.unknown, summary: summarize(planned.plan), rows: planned.plan };
}

/**
 * Save the file's new and changed rows in one transaction. Rows with errors stop
 * the import unless skipErrors is set, in which case the good rows are saved.
 */
export async function applyImport(kind: ImportKind, data: Buffer, opts: ImportOptions & { skipErrors?: boolean } = {}): Promise<ImportResult> {
  const { read, planned } = await planFile(kind, data, opts);
  const summary = summarize(planned.plan);
  const result: ImportResult = { kind, applied: false, file_problems: read.fileProblems, ignored_columns: read.header.unknown, summary, rows: planned.plan };
  if (read.fileProblems.length > 0) return result;
  if (summary.error > 0 && !opts.skipErrors) return result;

  const lines = planned.plan.filter(r => r.action === 'create' || r.action === 'update').map(r => r.line);
  await prisma.$transaction(tx => planned.save(tx, lines), { timeout: 120_000, maxWait: 10_000 });
  return { ...result, applied: true };
}
