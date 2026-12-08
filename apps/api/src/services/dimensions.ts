// Dimensions and data sheet formats of a pump model.
//
// Dimensions: each pump type has a starting list (dimensionTemplate in the shared
// package). A model stores a value for the rows it knows and can add rows of its own.
// Lengths are stored in millimetres; a few rows are text, such as a flange rating.
//
// Data sheet formats: the list of formats a model offers. Null means the defaults
// of the pump type.
//
// The pure functions at the top hold the rules; the functions below load and save.

import { PrismaClient } from '@prisma/client';
import {
  DATA_SHEET_FORMATS, availableFormats, defaultFormats, dimensionTemplate, formatsForType, parseFormats,
  type DimensionKind, type DimensionTemplateRow,
} from '@magnum-opus/shared';
import { ModelPartError } from './modelParts.js';

const prisma = new PrismaClient();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// --- Pure rules --------------------------------------------------------------

export interface StoredDimension { key: string; label: string; kind: string; valueMm: number | null; valueText: string | null; sortOrder: number }

export interface DimensionRow {
  key: string;
  label: string;
  kind: DimensionKind;
  value_mm: number | null;
  value_text: string | null;
  /** True for a row of the pump type's starting list; false for a row the model added */
  standard: boolean;
}

/** The pump type's rows in their order with the model's values filled in, then the model's own rows. */
export function mergeDimensions(template: DimensionTemplateRow[], stored: StoredDimension[]): DimensionRow[] {
  const byKey = new Map(stored.map(s => [s.key, s]));
  const standard = template.map((t): DimensionRow => {
    const s = byKey.get(t.key);
    return { key: t.key, label: t.label, kind: t.kind, value_mm: s?.valueMm ?? null, value_text: s?.valueText ?? null, standard: true };
  });
  const known = new Set(template.map(t => t.key));
  const own = stored
    .filter(s => !known.has(s.key))
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((s): DimensionRow => ({ key: s.key, label: s.label, kind: s.kind === 'text' ? 'text' : 'length', value_mm: s.valueMm, value_text: s.valueText, standard: false }));
  return [...standard, ...own];
}

/** Rows that have a value, which is what a data sheet prints. */
export const filledDimensions = (rows: DimensionRow[]) => rows.filter(r => (r.kind === 'text' ? !!r.value_text : r.value_mm !== null));

/** Check a value for a row of the given kind. Null or empty clears it. */
export function parseDimensionValue(kind: DimensionKind, value: unknown): { error: string } | { valueMm: number | null; valueText: string | null } {
  if (value === null || value === undefined || value === '') return { valueMm: null, valueText: null };
  if (kind === 'text') {
    if (typeof value !== 'string' || value.trim().length > 100) return { error: 'Enter text of at most 100 characters' };
    return { valueMm: null, valueText: value.trim() || null };
  }
  const n = Number(value);
  if (typeof value === 'boolean' || !Number.isFinite(n) || n <= 0 || n > 99999) return { error: 'A dimension must be a length greater than zero' };
  return { valueMm: Math.round(n * 100) / 100, valueText: null };
}

/** Check the label and kind of a row a model adds. */
export function parseCustomDimension(input: any): { error: string } | { label: string; kind: DimensionKind } {
  if (!input || typeof input.label !== 'string' || !input.label.trim() || input.label.trim().length > 120) return { error: 'Give the dimension a name of at most 120 characters' };
  if (input.kind !== undefined && input.kind !== 'length' && input.kind !== 'text') return { error: 'kind must be length or text' };
  return { label: input.label.trim(), kind: input.kind === 'text' ? 'text' : 'length' };
}

/** A key for a model's own row, unique among the keys in use. */
export function customKey(label: string, taken: string[]): string {
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'row';
  let key = `custom_${slug}`;
  for (let n = 2; taken.includes(key); n++) key = `custom_${slug}_${n}`;
  return key;
}

// --- Data access -------------------------------------------------------------

async function modelOf(modelId: string) {
  const model = UUID.test(modelId) ? await prisma.pumpModel.findUnique({ where: { id: modelId }, include: { family: true, dimensions: true } }) : null;
  if (!model) throw new ModelPartError(404, `Pump model not found: ${modelId}`);
  return model;
}

const stored = (rows: { key: string; label: string; kind: string; valueMm: unknown; valueText: string | null; sortOrder: number }[]): StoredDimension[] =>
  rows.map(r => ({ key: r.key, label: r.label, kind: r.kind, valueMm: r.valueMm === null ? null : Number(r.valueMm), valueText: r.valueText, sortOrder: r.sortOrder }));

/** A model's dimensions and the data sheet formats it offers. */
export async function getDataSheetSetup(modelId: string) {
  const model = await modelOf(modelId);
  const type = model.family.hiTypeCode;
  const fits = formatsForType(type);
  const offered = availableFormats(model.dataSheetFormats, type);
  return {
    hi_type_code: type,
    dimensions: mergeDimensions(dimensionTemplate(type), stored(model.dimensions)),
    formats: DATA_SHEET_FORMATS.filter(f => fits.includes(f.code)).map(f => ({
      ...f, offered: offered.includes(f.code), always: f.code === 'house', default_offered: defaultFormats(type).includes(f.code),
    })),
    formats_customized: Array.isArray(model.dataSheetFormats),
  };
}

/** Set or clear the value of one row. Clearing a row of the starting list keeps the row; a model's own row is renamed with `label`. */
export async function setDimension(modelId: string, key: string, input: { value?: unknown; label?: unknown }) {
  const model = await modelOf(modelId);
  const template = dimensionTemplate(model.family.hiTypeCode).find(t => t.key === key);
  const existing = model.dimensions.find(d => d.key === key);
  if (!template && !existing) throw new ModelPartError(404, 'That dimension is not on this model');
  const kind: DimensionKind = template ? template.kind : existing!.kind === 'text' ? 'text' : 'length';
  let label = template ? template.label : existing!.label;
  if (!template && input.label !== undefined) {
    const parsed = parseCustomDimension({ label: input.label, kind });
    if ('error' in parsed) throw new ModelPartError(400, parsed.error);
    label = parsed.label;
  }
  const value = input.value === undefined
    ? { valueMm: existing?.valueMm === null || existing?.valueMm === undefined ? null : Number(existing.valueMm), valueText: existing?.valueText ?? null }
    : parseDimensionValue(kind, input.value);
  if ('error' in value) throw new ModelPartError(400, value.error);
  if (template && value.valueMm === null && value.valueText === null) {
    await prisma.modelDimension.deleteMany({ where: { modelId, key } });
  } else {
    const data = { label, kind, valueMm: value.valueMm, valueText: value.valueText };
    await prisma.modelDimension.upsert({ where: { modelId_key: { modelId, key } }, update: data, create: { modelId, key, ...data } });
  }
}

/** Add a row of the model's own. */
export async function addDimension(modelId: string, input: any) {
  const model = await modelOf(modelId);
  const parsed = parseCustomDimension(input);
  if ('error' in parsed) throw new ModelPartError(400, parsed.error);
  const value = parseDimensionValue(parsed.kind, input?.value);
  if ('error' in value) throw new ModelPartError(400, value.error);
  const taken = [...dimensionTemplate(model.family.hiTypeCode).map(t => t.key), ...model.dimensions.map(d => d.key)];
  await prisma.modelDimension.create({
    data: {
      modelId, key: customKey(parsed.label, taken), label: parsed.label, kind: parsed.kind, ...value,
      sortOrder: Math.max(0, ...model.dimensions.map(d => d.sortOrder)) + 1,
    },
  });
}

/** Remove a model's own row, or clear a row of the starting list. */
export async function removeDimension(modelId: string, key: string) {
  await modelOf(modelId);
  await prisma.modelDimension.deleteMany({ where: { modelId, key } });
}

/** Choose the data sheet formats a model offers. Null goes back to the defaults of the pump type. */
export async function setDataSheetFormats(modelId: string, input: unknown) {
  const model = await modelOf(modelId);
  if (input === null) {
    await prisma.$executeRaw`UPDATE pump_model SET data_sheet_formats = NULL WHERE id = ${modelId}`;
    return;
  }
  const parsed = parseFormats(input, model.family.hiTypeCode);
  if ('error' in parsed) throw new ModelPartError(400, parsed.error);
  await prisma.pumpModel.update({ where: { id: modelId }, data: { dataSheetFormats: parsed.formats } });
}
