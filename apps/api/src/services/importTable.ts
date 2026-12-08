// Bulk import: reading a spreadsheet into checked rows.
//
// Everything here is pure (no database, no file system): CSV parsing, matching the
// header row to the columns of an import kind, and turning each cell into a typed
// value or a plain-language error. The kinds themselves are in bulkImport.ts.

export type ColumnType = 'text' | 'number' | 'integer' | 'boolean' | 'enum';

export interface ColumnDef {
  key: string;
  /** Header written to the template; the key and close spellings are accepted too. */
  header: string;
  type: ColumnType;
  /** Required on a new row. A blank cell on an existing row leaves the value as it is. */
  required?: boolean;
  /** Text: longest allowed. Numbers: largest allowed. */
  max?: number;
  min?: number;
  options?: readonly string[];
  /** Shown on the Instructions sheet and on the import screen. */
  help: string;
  example?: string | number;
  /** Other header spellings that mean this column. */
  aliases?: readonly string[];
}

export type CellValue = string | number | boolean | null;

export interface RowIssue {
  column: string | null;
  message: string;
}

export interface ParsedRow {
  /** Row number as the spreadsheet shows it (the header is row 1). */
  line: number;
  values: Record<string, CellValue>;
  issues: RowIssue[];
}

export const MAX_IMPORT_ROWS = 5000;

/**
 * Parse delimited text into a table. Handles quoted cells, doubled quotes, line
 * breaks inside quotes, a byte order mark, and comma, semicolon or tab separators
 * (Excel writes semicolons where the comma is the decimal mark).
 */
export function parseCsv(text: string): string[][] {
  let s = text.replace(/^﻿/, '');
  // Excel's "sep=;" hint line
  const hint = /^sep=(.)\r?\n/.exec(s);
  let delimiter = hint ? hint[1] : '';
  if (hint) s = s.slice(hint[0].length);
  if (!delimiter) delimiter = detectDelimiter(s);

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += c;
    } else if (c === '"' && cell === '') {
      quoted = true;
    } else if (c === delimiter) {
      row.push(cell); cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      rows.push(row); row = [];
    } else cell += c;
  }
  if (cell !== '' || row.length > 0) { row.push(cell); rows.push(row); }
  return rows;
}

function detectDelimiter(s: string): string {
  // Count candidates on the header line, outside quotes
  const firstLine = s.split(/\r?\n/, 1)[0] ?? '';
  let best = ',';
  let bestCount = 0;
  for (const d of [',', ';', '\t']) {
    let count = 0;
    let quoted = false;
    for (const c of firstLine) {
      if (c === '"') quoted = !quoted;
      else if (c === d && !quoted) count++;
    }
    if (count > bestCount) { best = d; bestCount = count; }
  }
  return best;
}

/** Write a table as CSV that Excel opens cleanly (byte order mark, CRLF, quoted where needed). */
export function toCsv(rows: Array<Array<CellValue | undefined>>): string {
  const cell = (v: CellValue | undefined) => {
    if (v === null || v === undefined) return '';
    const t = typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v);
    return /[",\r\n;]/.test(t) || /^\s|\s$/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return '﻿' + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** "Max temperature (°C) *" and "max_temperature_c" both become "max temperature c". */
export function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/\*/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

export interface HeaderMap {
  /** Column key for each spreadsheet column, or null when it is not recognised. */
  keys: Array<string | null>;
  unknown: string[];
  missing: string[];
  duplicated: string[];
}

/** Match the header row to the columns of an import kind. */
export function mapHeaders(headerRow: string[], columns: ColumnDef[]): HeaderMap {
  const lookup = new Map<string, string>();
  for (const c of columns) {
    for (const name of [c.key, c.header, ...(c.aliases ?? [])]) lookup.set(normalizeHeader(name), c.key);
  }
  const keys: Array<string | null> = [];
  const unknown: string[] = [];
  const duplicated: string[] = [];
  const seen = new Set<string>();
  for (const raw of headerRow) {
    const text = String(raw ?? '').trim();
    if (!text) { keys.push(null); continue; }
    const key = lookup.get(normalizeHeader(text)) ?? null;
    if (!key) { unknown.push(text); keys.push(null); continue; }
    if (seen.has(key)) { duplicated.push(text); keys.push(null); continue; }
    seen.add(key);
    keys.push(key);
  }
  const missing = columns.filter(c => c.required && !seen.has(c.key)).map(c => c.header);
  return { keys, unknown, missing, duplicated };
}

const TRUE = new Set(['yes', 'y', 'true', 't', '1', 'x']);
const FALSE = new Set(['no', 'n', 'false', 'f', '0']);

/** Turn one cell into the column's type. Blank is null; the caller decides whether that is allowed. */
export function coerceCell(col: ColumnDef, raw: unknown): { value: CellValue } | { error: string } {
  const text = raw === null || raw === undefined ? '' : String(raw).trim();
  if (text === '') return { value: null };

  switch (col.type) {
    case 'text': {
      if (col.max && text.length > col.max) return { error: `${col.header} is ${text.length} characters; the most allowed is ${col.max}` };
      return { value: text };
    }
    case 'number':
    case 'integer': {
      const n = parseNumber(text);
      if (n === null) return { error: `${col.header} must be a number, not "${text}"` };
      if (col.type === 'integer' && !Number.isInteger(n)) return { error: `${col.header} must be a whole number, not ${text}` };
      if (col.min !== undefined && n < col.min) return { error: `${col.header} must be ${col.min} or more` };
      if (col.max !== undefined && n > col.max) return { error: `${col.header} must be ${col.max} or less` };
      return { value: n };
    }
    case 'boolean': {
      const t = text.toLowerCase();
      if (TRUE.has(t)) return { value: true };
      if (FALSE.has(t)) return { value: false };
      return { error: `${col.header} must be yes or no, not "${text}"` };
    }
    case 'enum': {
      const wanted = normalizeHeader(text);
      const hit = (col.options ?? []).find(o => normalizeHeader(o) === wanted);
      if (hit === undefined) return { error: `${col.header} "${text}" is not one of: ${(col.options ?? []).join(', ')}` };
      return { value: hit };
    }
  }
}

/** "1,234.50", "$ 1234.5" and "1234,5" are all numbers; "12 mm" is not. */
export function parseNumber(text: string): number | null {
  let t = text.replace(/[\s ]/g, '').replace(/^[$€£]/, '');
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
  else if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d+,\d+$/.test(t)) t = t.replace(',', '.');
  if (!/^-?(\d+\.?\d*|\.\d+)(e-?\d+)?$/i.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export interface ReadResult {
  rows: ParsedRow[];
  header: HeaderMap;
  /** Problems with the file as a whole; when any is set the rows are not usable. */
  fileProblems: string[];
}

/**
 * Read a table (first row is the header) into typed rows. Blank rows are skipped.
 * Cell errors are kept on the row, so one bad cell never hides the other rows.
 */
export function readRows(table: unknown[][], columns: ColumnDef[]): ReadResult {
  const empty: HeaderMap = { keys: [], unknown: [], missing: [], duplicated: [] };
  const isBlank = (r: unknown[] | undefined) => !r || r.every(c => c === null || c === undefined || String(c).trim() === '');
  const headerIndex = table.findIndex(r => !isBlank(r));
  if (headerIndex < 0) return { rows: [], header: empty, fileProblems: ['The file is empty.'] };

  const header = mapHeaders(table[headerIndex].map(c => String(c ?? '')), columns);
  const fileProblems: string[] = [];
  if (header.keys.every(k => k === null)) {
    fileProblems.push(`None of the column headings were recognised. The first row must hold headings such as: ${columns.slice(0, 4).map(c => c.header).join(', ')}.`);
  } else if (header.missing.length > 0) {
    fileProblems.push(`Missing column${header.missing.length > 1 ? 's' : ''}: ${header.missing.join(', ')}.`);
  }
  if (header.duplicated.length > 0) fileProblems.push(`Column appears twice: ${header.duplicated.join(', ')}.`);

  const byKey = new Map(columns.map(c => [c.key, c]));
  const rows: ParsedRow[] = [];
  for (let i = headerIndex + 1; i < table.length; i++) {
    const raw = table[i];
    if (isBlank(raw)) continue;
    const values: Record<string, CellValue> = {};
    const issues: RowIssue[] = [];
    header.keys.forEach((key, c) => {
      if (!key) return;
      const col = byKey.get(key)!;
      const r = coerceCell(col, raw[c]);
      if ('error' in r) { issues.push({ column: key, message: r.error }); values[key] = null; } else values[key] = r.value;
    });
    rows.push({ line: i + 1, values, issues });
    if (rows.length > MAX_IMPORT_ROWS) {
      fileProblems.push(`The file has more than ${MAX_IMPORT_ROWS} rows. Split it into smaller files.`);
      break;
    }
  }
  if (rows.length === 0 && fileProblems.length === 0) fileProblems.push('The file has headings but no rows.');
  return { rows, header, fileProblems };
}

export type RowAction = 'create' | 'update' | 'unchanged' | 'skip' | 'error';

export interface FieldChange {
  column: string;
  from: CellValue;
  to: CellValue;
}

export interface PlannedRow {
  line: number;
  action: RowAction;
  /** What the row is, in the user's words, e.g. "CI_A48_CL30 Gray Cast Iron". */
  label: string;
  changes: FieldChange[];
  issues: RowIssue[];
  /** Why a row is skipped (not an error), e.g. "No price entered". */
  note?: string;
}

/** Same value for import purposes: numbers compared with a small tolerance, text trimmed. */
export function sameValue(a: CellValue, b: CellValue): boolean {
  if (a === null || b === null) return a === b;
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-9;
  return String(a).trim() === String(b).trim();
}

/**
 * Compare the cells a row filled in with the current record. A blank cell means
 * "leave as it is", so it is never a change.
 */
export function diffRow(values: Record<string, CellValue>, current: Record<string, CellValue>, keys: string[]): FieldChange[] {
  const changes: FieldChange[] = [];
  for (const key of keys) {
    const to = values[key];
    if (to === null || to === undefined) continue;
    const from = current[key] ?? null;
    if (!sameValue(from, to)) changes.push({ column: key, from, to });
  }
  return changes;
}

/** Flag rows that repeat an earlier row's identity; the first one wins. */
export function markDuplicates<T extends { line: number; issues: RowIssue[] }>(
  rows: T[], identity: (row: T) => string | null, what: string,
): void {
  const first = new Map<string, number>();
  for (const row of rows) {
    const id = identity(row);
    if (id === null) continue;
    const seen = first.get(id);
    if (seen !== undefined) row.issues.push({ column: null, message: `Same ${what} as row ${seen}. Keep one of them.` });
    else first.set(id, row.line);
  }
}

export function summarize(rows: PlannedRow[]) {
  const count = (a: RowAction) => rows.filter(r => r.action === a).length;
  return { total: rows.length, create: count('create'), update: count('update'), unchanged: count('unchanged'), skip: count('skip'), error: count('error') };
}
