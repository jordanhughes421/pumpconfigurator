// Miscellaneous BOM items — hardware, gaskets, O-rings, plugs and other things that
// are not one of the pump type's part types. A model carries defaults that appear on
// every pump of that model; a configured pump can add its own lines and leave single
// defaults off.
//
// The pure functions at the top hold the rules; the functions below load and save.

import { PrismaClient } from '@prisma/client';
import { ModelPartError } from './modelParts.js';

const prisma = new PrismaClient();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// --- Pure rules --------------------------------------------------------------

export interface MiscItemData {
  partNumber?: string | null;
  description?: string;
  material?: string | null;
  quantity?: number;
  unit?: string;
  unitPrice?: number | null;
  unitCost?: number | null;
  notes?: string | null;
  sortOrder?: number;
}

function text(v: unknown, label: string, max: number): { error: string } | { value: string | null } {
  if (v === null || v === '') return { value: null };
  if (typeof v !== 'string' || v.trim().length > max) return { error: `${label} must be text of at most ${max} characters` };
  return { value: v.trim() || null };
}

/**
 * Check the fields of a miscellaneous item. Only fields present in the input are
 * returned, so the same function serves create (requireAll) and partial update.
 */
export function parseMiscItem(input: any, requireAll: boolean): { error: string } | { data: MiscItemData } {
  if (!input || typeof input !== 'object') return { error: 'A miscellaneous item must be an object' };
  const data: MiscItemData = {};

  if (input.description !== undefined || requireAll) {
    if (typeof input.description !== 'string' || !input.description.trim() || input.description.trim().length > 200) {
      return { error: 'description is required, at most 200 characters' };
    }
    data.description = input.description.trim();
  }
  for (const [key, field, max] of [['part_number', 'partNumber', 100], ['material', 'material', 100], ['notes', 'notes', 2000]] as const) {
    if (input[key] === undefined) continue;
    const r = text(input[key], key, max);
    if ('error' in r) return r;
    data[field] = r.value;
  }
  if (input.quantity !== undefined) {
    const q = Number(input.quantity);
    if (input.quantity === null || input.quantity === '' || !Number.isFinite(q) || q <= 0 || q > 99999999) {
      return { error: 'quantity must be a number greater than zero' };
    }
    data.quantity = Math.round(q * 100) / 100;
  }
  if (input.unit !== undefined) {
    if (typeof input.unit !== 'string' || !input.unit.trim() || input.unit.trim().length > 10) {
      return { error: 'unit must be text of 1 to 10 characters' };
    }
    data.unit = input.unit.trim();
  }
  if (input.unit_price !== undefined) {
    if (input.unit_price === null || input.unit_price === '') data.unitPrice = null;
    else {
      const p = Number(input.unit_price);
      if (!Number.isFinite(p) || p < 0 || p > 9999999999) return { error: 'unit_price must be zero or more' };
      data.unitPrice = Math.round(p * 100) / 100;
    }
  }
  if (input.unit_cost !== undefined) {
    if (input.unit_cost === null || input.unit_cost === '') data.unitCost = null;
    else {
      const c = Number(input.unit_cost);
      if (!Number.isFinite(c) || c < 0 || c > 9999999999) return { error: 'unit_cost must be zero or more' };
      data.unitCost = Math.round(c * 100) / 100;
    }
  }
  if (input.sort_order !== undefined) {
    if (!Number.isInteger(input.sort_order)) return { error: 'sort_order must be a whole number' };
    data.sortOrder = input.sort_order;
  }
  return { data };
}

export interface MiscRow {
  id: string;
  part_number: string | null;
  description: string;
  material: string | null;
  quantity: number;
  unit: string;
  unit_price: number | null;
  /** Internal cost; only present for people who may see cost */
  unit_cost?: number | null;
  notes: string | null;
}

export interface MiscLine extends MiscRow {
  /** model = a default of the pump model; pump = added on this configured pump. */
  source: 'model' | 'pump';
}

/**
 * The miscellaneous lines of a pump's BOM: the model's defaults that the pump has
 * not left off, then the pump's own lines. Also returns the defaults left off.
 */
export function mergeMiscItems(
  modelItems: MiscRow[],
  pumpItems: MiscRow[],
  excludedIds: string[]
): { lines: MiscLine[]; excluded: MiscLine[] } {
  const off = new Set(excludedIds);
  const defaults = modelItems.map((m): MiscLine => ({ ...m, source: 'model' }));
  return {
    lines: [...defaults.filter(m => !off.has(m.id)), ...pumpItems.map((p): MiscLine => ({ ...p, source: 'pump' }))],
    excluded: defaults.filter(m => off.has(m.id)),
  };
}

/** Keep only well-formed ids that name a default of the model. */
export function cleanExcludedIds(input: unknown, modelItemIds: string[]): { error: string } | { ids: string[] } {
  if (!Array.isArray(input) || input.some(v => typeof v !== 'string')) return { error: 'ids must be a list of item ids' };
  const known = new Set(modelItemIds);
  return { ids: [...new Set(input as string[])].filter(id => known.has(id)) };
}

// --- Data access -------------------------------------------------------------

type Owner = { modelId: string } | { configurationId: string };

function toRow(i: {
  id: string; partNumber: string | null; description: string; material: string | null;
  quantity: unknown; unit: string; unitPrice: unknown; unitCost?: unknown; notes: string | null;
}, showCost = false): MiscRow {
  return {
    id: i.id,
    part_number: i.partNumber,
    description: i.description,
    material: i.material,
    quantity: Number(i.quantity),
    unit: i.unit,
    unit_price: i.unitPrice === null || i.unitPrice === undefined ? null : Number(i.unitPrice),
    ...(showCost ? { unit_cost: i.unitCost === null || i.unitCost === undefined ? null : Number(i.unitCost) } : {}),
    notes: i.notes,
  };
}

/** Only people who may see cost may set it; from anyone else the field is ignored. */
function withoutCostInput(input: unknown, mayCost: boolean): unknown {
  if (mayCost || !input || typeof input !== 'object') return input;
  const { unit_cost: _cost, ...rest } = input as Record<string, unknown>;
  return rest;
}

async function assertOwner(owner: Owner) {
  const id = 'modelId' in owner ? owner.modelId : owner.configurationId;
  const what = 'modelId' in owner ? 'Pump model' : 'Configuration';
  if (!UUID.test(id)) throw new ModelPartError(400, `Invalid ${what.toLowerCase()} ID`);
  const found = 'modelId' in owner
    ? await prisma.pumpModel.findUnique({ where: { id }, select: { id: true } })
    : await prisma.pumpConfigurationRecord.findUnique({ where: { id }, select: { id: true } });
  if (!found) throw new ModelPartError(404, `${what} not found`);
}

export async function listMiscItems(owner: Owner, showCost = false): Promise<MiscRow[]> {
  const rows = await prisma.miscItem.findMany({ where: owner, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
  return rows.map(r => toRow(r, showCost));
}

export async function createMiscItem(owner: Owner, input: unknown, mayCost = false) {
  await assertOwner(owner);
  const parsed = parseMiscItem(withoutCostInput(input, mayCost), true);
  if ('error' in parsed) throw new ModelPartError(400, parsed.error);
  const last = await prisma.miscItem.findFirst({ where: owner, orderBy: { sortOrder: 'desc' }, select: { sortOrder: true } });
  await prisma.miscItem.create({
    data: {
      ...owner,
      description: parsed.data.description!,
      ...parsed.data,
      sortOrder: parsed.data.sortOrder ?? (last ? last.sortOrder + 1 : 0),
    },
  });
}

async function loadOwned(owner: Owner, itemId: string) {
  const item = UUID.test(itemId) ? await prisma.miscItem.findUnique({ where: { id: itemId } }) : null;
  const owned = item && ('modelId' in owner ? item.modelId === owner.modelId : item.configurationId === owner.configurationId);
  if (!owned) throw new ModelPartError(404, 'Miscellaneous item not found');
}

export async function updateMiscItem(owner: Owner, itemId: string, input: unknown, mayCost = false) {
  await loadOwned(owner, itemId);
  const parsed = parseMiscItem(withoutCostInput(input, mayCost), false);
  if ('error' in parsed) throw new ModelPartError(400, parsed.error);
  await prisma.miscItem.update({ where: { id: itemId }, data: parsed.data });
}

export async function deleteMiscItem(owner: Owner, itemId: string) {
  await loadOwned(owner, itemId);
  await prisma.miscItem.delete({ where: { id: itemId } });
}

/** The miscellaneous lines of a configured pump, and the model defaults it leaves off. */
export async function getPumpMiscItems(configurationId: string, showCost = false) {
  if (!UUID.test(configurationId)) throw new ModelPartError(400, 'Invalid configuration ID');
  const config = await prisma.pumpConfigurationRecord.findUnique({
    where: { id: configurationId },
    select: { excludedMiscItemIds: true, pumpSize: { select: { modelId: true } } },
  });
  if (!config) throw new ModelPartError(404, 'Configuration not found');
  const [modelItems, pumpItems] = await Promise.all([
    listMiscItems({ modelId: config.pumpSize.modelId }, showCost),
    listMiscItems({ configurationId }, showCost),
  ]);
  const excluded = Array.isArray(config.excludedMiscItemIds) ? (config.excludedMiscItemIds as string[]) : [];
  return mergeMiscItems(modelItems, pumpItems, excluded);
}

/** Set which model defaults this pump leaves off its BOM. */
export async function setExcludedMiscItems(configurationId: string, ids: unknown) {
  if (!UUID.test(configurationId)) throw new ModelPartError(400, 'Invalid configuration ID');
  const config = await prisma.pumpConfigurationRecord.findUnique({
    where: { id: configurationId },
    select: { pumpSize: { select: { modelId: true } } },
  });
  if (!config) throw new ModelPartError(404, 'Configuration not found');
  const modelItems = await prisma.miscItem.findMany({ where: { modelId: config.pumpSize.modelId }, select: { id: true } });
  const cleaned = cleanExcludedIds(ids, modelItems.map(m => m.id));
  if ('error' in cleaned) throw new ModelPartError(400, cleaned.error);
  await prisma.pumpConfigurationRecord.update({ where: { id: configurationId }, data: { excludedMiscItemIds: cleaned.ids } });
}
