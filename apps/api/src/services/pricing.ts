// Pricing — dated price books and the price build-up of a configured pump.
//
// Prices are optional everywhere. A pump is priced as a base price per pump size plus
// adders (construction, single parts, motor, variable speed drive, baseplate, seal, coupling, miscellaneous
// items). A line with no price is listed as not priced and the total is marked
// incomplete, so quoting works before a full price list exists.
//
// The pure functions at the top hold the rules; the functions below load and save.

import { approvedSpecials, specialPriceItem, withLeadTimeAdders } from './specialRequests.js';
import { prisma } from '../lib/prisma.js';
import { SEAL_TYPES } from '@magnum-opus/shared';
import { ModelPartError } from './modelParts.js';
import { presetState } from './constructions.js';
import { getPumpMiscItems, listMiscItems } from './miscItems.js';
import type { MotorOption } from '@prisma/client';
import { driveLabel } from './drives.js';
import { partAppliesToLubrication } from './bom.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const PRICE_KINDS = ['pump_size', 'construction', 'part', 'motor', 'drive', 'baseplate', 'seal_type', 'coupling_type'] as const;
export type PriceKind = (typeof PRICE_KINDS)[number];
export const BOOK_STATUSES = ['draft', 'active', 'archived'] as const;

// The coupling choices offered on the Materials tab (apps/web MaterialsTab.tsx)
export const COUPLING_TYPE_KEYS = ['flexible_jaw', 'flexible_disc', 'flexible_grid', 'flexible_gear', 'rigid_flange', 'rigid_sleeve', 'magnetic', 'spacer'] as const;

/** Kinds whose refId is a row id; the others are option keys such as cartridge_single. */
const ID_KINDS: PriceKind[] = ['pump_size', 'construction', 'part', 'motor', 'drive', 'baseplate'];

// --- Pure rules --------------------------------------------------------------

export interface PriceEntryInput {
  kind: PriceKind;
  ref_id: string;
  price: number;
  cost: number | null;
  lead_time_weeks: number | null;
}

/** Check a list of price entries typed or imported by the user. */
export function parsePriceEntries(input: unknown): { error: string } | { entries: PriceEntryInput[] } {
  if (!Array.isArray(input) || input.length === 0) return { error: 'entries must be a non-empty list' };
  if (input.length > 5000) return { error: 'At most 5000 entries per request' };
  const seen = new Set<string>();
  const entries: PriceEntryInput[] = [];
  for (const [i, row] of input.entries()) {
    const at = `Entry ${i + 1}`;
    if (!row || typeof row !== 'object') return { error: `${at} must be an object` };
    if (!PRICE_KINDS.includes(row.kind)) return { error: `${at}: kind must be one of ${PRICE_KINDS.join(', ')}` };
    const ref = typeof row.ref_id === 'string' ? row.ref_id.trim() : '';
    if (!ref || ref.length > 60) return { error: `${at}: ref_id is required` };
    if (ID_KINDS.includes(row.kind) && !UUID.test(ref)) return { error: `${at}: ref_id must be an id for kind ${row.kind}` };
    const price = Number(row.price);
    if (row.price === null || row.price === '' || !Number.isFinite(price) || price < 0 || price > 9999999999) {
      return { error: `${at}: price must be zero or more` };
    }
    let cost: number | null = null;
    if (row.cost !== undefined && row.cost !== null && row.cost !== '') {
      cost = Number(row.cost);
      if (!Number.isFinite(cost) || cost < 0 || cost > 9999999999) return { error: `${at}: cost must be zero or more` };
    }
    let lead: number | null = null;
    if (row.lead_time_weeks !== undefined && row.lead_time_weeks !== null && row.lead_time_weeks !== '') {
      lead = Number(row.lead_time_weeks);
      if (!Number.isInteger(lead) || lead < 0 || lead > 520) return { error: `${at}: lead_time_weeks must be a whole number of weeks` };
    }
    const key = `${row.kind}|${ref}`;
    if (seen.has(key)) return { error: `${at}: ${row.kind} ${ref} is listed twice` };
    seen.add(key);
    entries.push({ kind: row.kind, ref_id: ref, price: round2(price), cost: cost === null ? null : round2(cost), lead_time_weeks: lead });
  }
  return { entries };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export type PriceLayer = 'base' | 'construction' | 'materials' | 'driver' | 'mounting' | 'sealing' | 'coupling' | 'miscellaneous' | 'special';

export interface PriceLine {
  layer: PriceLayer;
  description: string;
  quantity: number;
  unit_price: number | null;
  extended: number | null;
  unit_cost: number | null;
  /** Weeks to get this item, when the price book says */
  lead_time_weeks: number | null;
  /** True when the line is part of the pump but has no price yet. */
  unpriced: boolean;
}

export interface PriceItem {
  layer: PriceLayer;
  description: string;
  quantity?: number;
  /** null = this item is on the pump but the book has no price for it. */
  price: { price: number; cost: number | null; lead_time_weeks?: number | null } | null;
  /** Adders are left off when they have no price; other items are listed as not priced. */
  optional_adder?: boolean;
}

/**
 * Turn the priceable items of a pump into price lines and totals. The total covers
 * only the priced lines; `complete` is false while any required line has no price.
 */
export function buildPrice(items: PriceItem[]): {
  lines: PriceLine[];
  total: number;
  total_cost: number | null;
  margin_pct: number | null;
  complete: boolean;
  unpriced: number;
  lead_time_weeks: number | null;
  lead_time_item: string | null;
} {
  const lines: PriceLine[] = [];
  for (const it of items) {
    if (!it.price && it.optional_adder) continue;
    const quantity = it.quantity ?? 1;
    lines.push({
      layer: it.layer,
      description: it.description,
      quantity,
      unit_price: it.price?.price ?? null,
      extended: it.price ? round2(it.price.price * quantity) : null,
      unit_cost: it.price?.cost ?? null,
      lead_time_weeks: it.price?.lead_time_weeks ?? null,
      unpriced: !it.price,
    });
  }
  const priced = lines.filter(l => !l.unpriced);
  const total = round2(priced.reduce((s, l) => s + (l.extended ?? 0), 0));
  // Cost and margin are only meaningful when every priced line also has a cost
  const allCosted = priced.length > 0 && priced.every(l => l.unit_cost !== null);
  const total_cost = allCosted ? round2(priced.reduce((s, l) => s + (l.unit_cost ?? 0) * l.quantity, 0)) : null;
  const unpriced = lines.length - priced.length;
  return {
    lines,
    total,
    total_cost,
    margin_pct: total_cost !== null && total > 0 ? Math.round(((total - total_cost) / total) * 1000) / 10 : null,
    complete: lines.length > 0 && unpriced === 0,
    unpriced,
    ...longestLeadTime(lines),
  };
}

/**
 * The lead time of a pump is that of its slowest item, since the items are bought
 * or made side by side. Null while no item has a lead time; the first of equals is named.
 */
export function longestLeadTime(lines: { description: string; lead_time_weeks?: number | null }[]): { lead_time_weeks: number | null; lead_time_item: string | null } {
  let weeks: number | null = null;
  let item: string | null = null;
  for (const l of lines) {
    if (l.lead_time_weeks === null || l.lead_time_weeks === undefined) continue;
    if (weeks === null || l.lead_time_weeks > weeks) { weeks = l.lead_time_weeks; item = l.description; }
  }
  return { lead_time_weeks: weeks, lead_time_item: item };
}

/** Formulas behind the sample price book. Plausible in proportion; not market prices. */
export const sampleFormulas = {
  pumpSize(s: { impellerDiameterMm: number; ratedPowerKw: number | null; numStages: number; hiTypeCode: string }): number {
    const family = s.hiTypeCode.startsWith('BB') ? 1.8 : s.hiTypeCode.startsWith('VS') ? 1.5 : 1;
    const base = 2000 + 12 * s.impellerDiameterMm + 60 * (s.ratedPowerKw ?? 0);
    return Math.round((base * family * (1 + 0.35 * (Math.max(1, s.numStages) - 1))) / 10) * 10;
  },
  motor(m: { powerKw: number }): number {
    return Math.round((400 + 95 * m.powerKw) / 10) * 10;
  },
  /** A drive costs more with a bypass and its sealed enclosure. */
  drive(d: { powerKw: number; hasBypass: boolean }): number {
    return Math.round(((700 + 120 * d.powerKw) * (d.hasBypass ? 1.6 : 1)) / 10) * 10;
  },
  baseplate(b: { material: string }): number {
    return /stainless|ss/i.test(b.material) ? 1450 : 650;
  },
  sealType(key: string): number {
    if (key === 'packed') return 250;
    if (key === 'dynamic_expeller') return 600;
    if (key === 'single_mechanical') return 900;
    if (key === 'cartridge_single') return 1600;
    return 2800; // dual, tandem and cartridge dual
  },
  /** A construction costs more the dearer its materials are (cost tier 1 to 4). */
  construction(costTiers: number[]): number {
    return costTiers.reduce((s, t) => s + Math.max(0, t - 1) * 150, 0);
  },
  cost(price: number): number {
    return round2(price * 0.62);
  },
  /** Weeks, rising with the price of the item. The same rule fills the sample book in the lead time migration. */
  leadTimeWeeks(kind: PriceKind, price: number): number | null {
    if (kind === 'pump_size') return price >= 15000 ? 14 : price >= 8000 ? 10 : 8;
    if (kind === 'motor') return price >= 8000 ? 10 : 6;
    if (kind === 'drive') return price >= 8000 ? 8 : 4;
    if (kind === 'baseplate') return 4;
    if (kind === 'seal_type') return price >= 1600 ? 6 : 3;
    if (kind === 'coupling_type') return 2;
    if (kind === 'construction') return price >= 900 ? 12 : price > 0 ? 10 : null;
    return null;
  },
};

/** A price build-up without internal cost and margin, for people who may not see them. */
export function withoutCost<T extends { lines: { unit_cost: number | null }[]; total_cost: number | null; margin_pct: number | null }>(price: T): T {
  return { ...price, lines: price.lines.map(l => ({ ...l, unit_cost: null })), total_cost: null, margin_pct: null };
}

/**
 * Cost and margin of a whole quote, after the discount. Null cost and margin while
 * any pump has a priced line without a cost, since a partial margin would mislead.
 */
export function quoteMargin(lines: { quantity: number; unit_price: number; unit_cost: number | null }[], discountPct: number) {
  const subtotal = round2(lines.reduce((s, l) => s + l.unit_price * l.quantity, 0));
  // Same arithmetic as the quote total (quoteTotals), so the margin's net never differs from it by a cent
  const net = round2(subtotal - round2(subtotal * (discountPct / 100)));
  const complete = lines.length > 0 && lines.every(l => l.unit_cost !== null);
  const cost = complete ? round2(lines.reduce((s, l) => s + (l.unit_cost ?? 0) * l.quantity, 0)) : null;
  const pct = (price: number, c: number | null) => (c === null || price <= 0 ? null : Math.round(((price - c) / price) * 1000) / 10);
  return {
    net,
    cost,
    margin: cost === null ? null : round2(net - cost),
    margin_pct: pct(net, cost),
    /** Margin of each line at list price, before the quote discount */
    line_margin_pct: lines.map(l => pct(l.unit_price, l.unit_cost)),
    complete,
  };
}

// --- Data access: books ------------------------------------------------------

async function loadBook(bookId: string) {
  const book = UUID.test(bookId) ? await prisma.priceBook.findUnique({ where: { id: bookId } }) : null;
  if (!book) throw new ModelPartError(404, 'Price book not found');
  return book;
}

function describeBook(b: {
  id: string; name: string; currency: string; status: string; isSample: boolean; effectiveFrom: Date | null; notes: string | null;
}, entries?: number) {
  return {
    id: b.id,
    name: b.name,
    currency: b.currency,
    status: b.status,
    is_sample: b.isSample,
    effective_from: b.effectiveFrom ? b.effectiveFrom.toISOString().slice(0, 10) : null,
    notes: b.notes,
    ...(entries === undefined ? {} : { entries }),
  };
}

export async function listPriceBooks() {
  const books = await prisma.priceBook.findMany({ include: { _count: { select: { entries: true } } }, orderBy: { createdAt: 'asc' } });
  return { books: books.map(b => describeBook(b, b._count.entries)) };
}

function bookFields(input: any, requireName: boolean) {
  const data: { name?: string; currency?: string; notes?: string | null; effectiveFrom?: Date | null } = {};
  if (input?.name !== undefined || requireName) {
    if (typeof input?.name !== 'string' || !input.name.trim() || input.name.trim().length > 100) {
      throw new ModelPartError(400, 'name is required, at most 100 characters');
    }
    data.name = input.name.trim();
  }
  if (input?.currency !== undefined) {
    if (typeof input.currency !== 'string' || !/^[A-Za-z]{3}$/.test(input.currency)) throw new ModelPartError(400, 'currency must be a three-letter code');
    data.currency = input.currency.toUpperCase();
  }
  if (input?.notes !== undefined) {
    if (input.notes !== null && (typeof input.notes !== 'string' || input.notes.length > 2000)) throw new ModelPartError(400, 'notes must be text of at most 2000 characters');
    data.notes = input.notes?.trim() || null;
  }
  if (input?.effective_from !== undefined) {
    if (input.effective_from === null || input.effective_from === '') data.effectiveFrom = null;
    else {
      const d = new Date(`${input.effective_from}T00:00:00Z`);
      if (typeof input.effective_from !== 'string' || Number.isNaN(d.getTime())) throw new ModelPartError(400, 'effective_from must be a date (YYYY-MM-DD)');
      data.effectiveFrom = d;
    }
  }
  return data;
}

export async function createPriceBook(input: unknown) {
  const book = await prisma.priceBook.create({ data: { name: '', ...bookFields(input, true) } });
  return book.id;
}

export async function updatePriceBook(bookId: string, input: any) {
  const book = await loadBook(bookId);
  const data: Record<string, unknown> = bookFields(input, false);
  if (input?.status !== undefined) {
    if (!BOOK_STATUSES.includes(input.status)) throw new ModelPartError(400, `status must be one of: ${BOOK_STATUSES.join(', ')}`);
    data.status = input.status;
  }
  await prisma.$transaction(async tx => {
    // Only one book is in effect: activating one archives the one before it
    if (data.status === 'active' && book.status !== 'active') {
      await tx.priceBook.updateMany({ where: { status: 'active', NOT: { id: bookId } }, data: { status: 'archived' } });
    }
    await tx.priceBook.update({ where: { id: bookId }, data });
  });
}

export async function deletePriceBook(bookId: string) {
  const book = await loadBook(bookId);
  if (book.status === 'active') throw new ModelPartError(409, 'The active price book cannot be deleted. Activate another book or archive this one first.');
  await prisma.priceBook.delete({ where: { id: bookId } });
}

// --- Data access: entries ----------------------------------------------------

/** Everything a price can be set for, with the label a person recognises. */
async function priceableItems() {
  const [sizes, constructions, parts, motors, baseplates, drives] = await Promise.all([
    prisma.pumpSize.findMany({ include: { model: { include: { family: true } } } }),
    prisma.modelConstruction.findMany({ include: { model: true } }),
    // Only owning parts are priced; models sharing a part use its price
    prisma.part.findMany({ where: { variant: '', sharedPartId: null }, include: { material: true, modelPart: { include: { model: true, componentDef: true } } } }),
    prisma.motorOption.findMany({ orderBy: { powerKw: 'asc' } }),
    prisma.baseplateOption.findMany(),
    prisma.driveOption.findMany({ orderBy: [{ outputCurrentA: 'asc' }, { modelNumber: 'asc' }] }),
  ]);
  const items: Array<{ kind: PriceKind; ref_id: string; label: string; group: string }> = [];
  for (const s of sizes) items.push({ kind: 'pump_size', ref_id: s.id, label: s.sizeDesignation, group: s.model.modelCode });
  for (const c of constructions) items.push({ kind: 'construction', ref_id: c.id, label: `${c.code} · ${c.name}`, group: c.model.modelCode });
  for (const p of parts) {
    items.push({
      kind: 'part', ref_id: p.id, group: p.modelPart.model.modelCode,
      label: `${p.modelPart.componentDef.displayName}, ${p.material.materialCode} (${p.externalNumber ?? p.generatedNumber})`,
    });
  }
  for (const m of motors) {
    items.push({ kind: 'motor', ref_id: m.id, group: 'Motors', label: [[m.manufacturer, m.modelNumber].filter(Boolean).join(' '), `${m.poles} pole`, m.enclosure, `frame ${m.frame}`].filter(Boolean).join(', ') });
  }
  for (const d of drives) items.push({ kind: 'drive', ref_id: d.id, group: 'Drives', label: driveLabel(d) });
  for (const b of baseplates) items.push({ kind: 'baseplate', ref_id: b.id, group: 'Baseplates', label: `${b.type}, ${b.material}` });
  for (const k of SEAL_TYPES) items.push({ kind: 'seal_type', ref_id: k, group: 'Seals', label: k });
  for (const k of COUPLING_TYPE_KEYS) items.push({ kind: 'coupling_type', ref_id: k, group: 'Couplings', label: k });
  return { items, sizes, constructions, motors, baseplates, drives };
}

/** A book with every priceable item, priced or not, and how much of each kind is covered. */
export async function getPriceBook(bookId: string, showCost = true) {
  const book = await loadBook(bookId);
  const [entries, { items }] = await Promise.all([
    prisma.priceEntry.findMany({ where: { priceBookId: bookId } }),
    priceableItems(),
  ]);
  const byKey = new Map(entries.map(e => [`${e.kind}|${e.refId}`, e]));
  const rows = items.map(it => {
    const e = byKey.get(`${it.kind}|${it.ref_id}`);
    return {
      ...it,
      price: e ? Number(e.price) : null,
      cost: !showCost || e?.cost == null ? null : Number(e.cost),
      lead_time_weeks: e?.leadTimeWeeks ?? null,
    };
  });
  const coverage = PRICE_KINDS.map(kind => {
    const ofKind = rows.filter(r => r.kind === kind);
    return { kind, total: ofKind.length, priced: ofKind.filter(r => r.price !== null).length };
  });
  return { book: describeBook(book, entries.length), items: rows, coverage, costs_hidden: !showCost };
}

/** Set or replace prices in a book. */
export async function upsertPriceEntries(bookId: string, input: unknown) {
  await loadBook(bookId);
  const parsed = parsePriceEntries(input);
  if ('error' in parsed) throw new ModelPartError(400, parsed.error);
  await prisma.$transaction(parsed.entries.map(e => prisma.priceEntry.upsert({
    where: { priceBookId_kind_refId: { priceBookId: bookId, kind: e.kind, refId: e.ref_id } },
    update: { price: e.price, cost: e.cost, leadTimeWeeks: e.lead_time_weeks },
    create: { priceBookId: bookId, kind: e.kind, refId: e.ref_id, price: e.price, cost: e.cost, leadTimeWeeks: e.lead_time_weeks },
  })));
}

/** Remove one price, so the item shows as not priced again. */
export async function deletePriceEntry(bookId: string, kind: unknown, refId: unknown) {
  await loadBook(bookId);
  if (typeof kind !== 'string' || typeof refId !== 'string') throw new ModelPartError(400, 'kind and ref_id are required');
  await prisma.priceEntry.deleteMany({ where: { priceBookId: bookId, kind, refId } });
}

export const SAMPLE_BOOK_NAME = 'Sample prices';

/**
 * Create or refresh the sample price book from catalog data. It becomes the active
 * book only when no real book is active, so it never displaces real prices.
 */
export async function generateSamplePriceBook() {
  const { items, sizes, constructions, motors, baseplates, drives } = await priceableItems();
  const sizeById = new Map(sizes.map(s => [s.id, s]));
  const motorById = new Map(motors.map(m => [m.id, m]));
  const baseplateById = new Map(baseplates.map(b => [b.id, b]));
  const driveById = new Map(drives.map(d => [d.id, d]));
  const tiers = await prisma.modelConstructionMaterial.findMany({
    where: { constructionId: { in: constructions.map(c => c.id) } },
    select: { constructionId: true, materialId: true, modelPart: { select: { componentDefId: true } } },
  });
  // Cost tier (1 cheapest to 4) is recorded per part type and material
  const options = await prisma.componentMaterialOption.findMany({
    where: { materialId: { in: [...new Set(tiers.map(t => t.materialId))] } },
    select: { componentDefId: true, materialId: true, costTier: true },
  });
  const tierOf = new Map(options.map(o => [`${o.componentDefId}|${o.materialId}`, o.costTier]));

  const priced: Array<{ kind: PriceKind; refId: string; price: number }> = [];
  for (const it of items) {
    let price: number | null = null;
    if (it.kind === 'pump_size') {
      const s = sizeById.get(it.ref_id)!;
      price = sampleFormulas.pumpSize({
        impellerDiameterMm: Number(s.impellerDiameterMm),
        ratedPowerKw: s.ratedPowerKw === null ? null : Number(s.ratedPowerKw),
        numStages: s.numStages,
        hiTypeCode: s.model.family.hiTypeCode,
      });
    } else if (it.kind === 'motor') price = sampleFormulas.motor({ powerKw: Number(motorById.get(it.ref_id)!.powerKw) });
    else if (it.kind === 'drive') {
      const d = driveById.get(it.ref_id)!;
      price = sampleFormulas.drive({ powerKw: Number(d.powerKw), hasBypass: d.hasBypass });
    } else if (it.kind === 'baseplate') price = sampleFormulas.baseplate({ material: baseplateById.get(it.ref_id)!.material });
    else if (it.kind === 'seal_type') price = sampleFormulas.sealType(it.ref_id);
    else if (it.kind === 'coupling_type') price = 350;
    else if (it.kind === 'construction') {
      price = sampleFormulas.construction(tiers.filter(t => t.constructionId === it.ref_id).map(t => tierOf.get(`${t.modelPart.componentDefId}|${t.materialId}`) ?? 1));
    }
    // Single parts get no sample adder: the construction adder covers materials
    if (price !== null) priced.push({ kind: it.kind, refId: it.ref_id, price });
  }

  const existing = await prisma.priceBook.findFirst({ where: { isSample: true } });
  const realActive = await prisma.priceBook.findFirst({ where: { status: 'active', isSample: false } });
  const book = existing ?? await prisma.priceBook.create({
    data: {
      name: SAMPLE_BOOK_NAME,
      isSample: true,
      status: realActive ? 'draft' : 'active',
      notes: 'Generated by formula from catalog data for demonstration. These are not market prices.',
    },
  });
  await prisma.$transaction([
    prisma.priceEntry.deleteMany({ where: { priceBookId: book.id } }),
    prisma.priceEntry.createMany({
      data: priced.map(p => ({ priceBookId: book.id, kind: p.kind, refId: p.refId, price: p.price, cost: sampleFormulas.cost(p.price), leadTimeWeeks: sampleFormulas.leadTimeWeeks(p.kind, p.price) })),
    }),
  ]);
  return book.id;
}

// --- Data access: pricing a configured pump ----------------------------------

type FindPrice = (kind: PriceKind, refId: string | null | undefined) => PriceItem['price'];

/** Look up prices in one book. */
async function priceFinder(bookId: string): Promise<FindPrice> {
  const byKey = new Map((await prisma.priceEntry.findMany({ where: { priceBookId: bookId } })).map(e => [`${e.kind}|${e.refId}`, e]));
  return (kind, refId) => {
    const e = refId ? byKey.get(`${kind}|${refId}`) : undefined;
    return e ? { price: Number(e.price), cost: e.cost === null ? null : Number(e.cost), lead_time_weeks: e.leadTimeWeeks } : null;
  };
}

const baseItem = (find: FindPrice, size: { id: string; sizeDesignation: string; model: { modelCode: string } }): PriceItem => ({
  layer: 'base',
  description: `${size.model.modelCode} ${size.sizeDesignation}, standard construction`,
  price: find('pump_size', size.id),
});

const motorItem = (find: FindPrice, m: Pick<MotorOption, 'id' | 'manufacturer' | 'modelNumber'>): PriceItem => ({
  layer: 'driver', description: `Motor ${[m.manufacturer, m.modelNumber].filter(Boolean).join(' ')}`.trim(), price: find('motor', m.id),
});

/** Miscellaneous items carry their own unit price and cost. */
const miscPriceItem = (m: { description: string; quantity: number; unit_price: number | null; unit_cost?: number | null }): PriceItem => ({
  layer: 'miscellaneous',
  description: m.description,
  quantity: m.quantity,
  price: m.unit_price === null ? null : { price: m.unit_price, cost: m.unit_cost ?? null },
});

/** Adders for parts whose material has a price of its own. */
async function partAdders(
  find: FindPrice, pump: { modelId: string; numStages: number; lubricationType: string | null },
  selections: { componentKey: string; materialId: string; materialName: string }[],
): Promise<PriceItem[]> {
  if (selections.length === 0) return [];
  const items: PriceItem[] = [];
  const parts = await prisma.part.findMany({
    where: { variant: '', modelPart: { modelId: pump.modelId }, materialId: { in: selections.map(s => s.materialId) } },
    include: { modelPart: { include: { componentDef: true } } },
  });
  for (const s of selections) {
    const part = parts.find(p => p.materialId === s.materialId && p.modelPart.componentDef.componentKey === s.componentKey);
    if (!part) continue;
    // A selection can outlive its part (lubrication changed, part set to not used): price only what the BOM lists
    const def = part.modelPart.componentDef;
    if (part.modelPart.usage === 'not_used') continue;
    if (!partAppliesToLubrication({ lubrication_types: (def.lubricationTypes as string[] | null) ?? null, lubrication_added: def.lubricationAdded }, pump.lubricationType)) continue;
    items.push({
      layer: 'materials',
      description: `${def.displayName} in ${s.materialName}`,
      quantity: part.modelPart.quantity * (def.isPerStage ? Math.max(1, pump.numStages) : 1),
      price: find('part', part.sharedPartId ?? part.id),
      optional_adder: true,
    });
  }
  return items;
}

export interface UnconfiguredPump {
  size: { id: string; sizeDesignation: string; numStages: number; modelId: string; model: { modelCode: string } };
  materials: { componentKey: string; materialId: string; materialName: string }[];
  motor: Pick<MotorOption, 'id' | 'manufacturer' | 'modelNumber'> | null;
}

/**
 * Prices of pumps nobody has configured yet, from the active book: what each would show
 * right after it is selected (default materials, the model's own miscellaneous items) and
 * its motor. A null price means a line of it has none. Cost is never returned.
 */
export async function priceUnconfigured(pumps: UnconfiguredPump[]) {
  const book = await prisma.priceBook.findFirst({ where: { status: 'active' } });
  if (!book) return { book: null, prices: pumps.map(() => ({ pump: null, motor: null })) };
  const find = await priceFinder(book.id);
  const prices: { pump: number | null; motor: number | null }[] = [];
  for (const p of pumps) {
    const pump = buildPrice([
      baseItem(find, p.size),
      ...await partAdders(find, { modelId: p.size.modelId, numStages: p.size.numStages, lubricationType: null }, p.materials),
      ...(await listMiscItems({ modelId: p.size.modelId })).map(miscPriceItem),
    ]);
    const motor = p.motor ? buildPrice([motorItem(find, p.motor)]) : null;
    prices.push({ pump: pump.complete ? pump.total : null, motor: motor?.complete ? motor.total : null });
  }
  return { book: { name: book.name, currency: book.currency, is_sample: book.isSample }, prices };
}

/** The price build-up of a configured pump from a book (the active one by default). */
export async function priceConfiguration(configurationId: string, bookId?: string) {
  if (!UUID.test(configurationId)) throw new ModelPartError(400, 'Invalid configuration ID');
  const config = await prisma.pumpConfigurationRecord.findUnique({
    where: { id: configurationId },
    include: {
      pumpSize: { include: { model: true } },
      motor: true,
      drive: true,
      baseplate: true,
      materialSelections: { include: { material: true } },
      construction: { include: { materials: { include: { modelPart: { include: { componentDef: true } } } } } },
    },
  });
  if (!config) throw new ModelPartError(404, 'Configuration not found');

  const book = bookId ? await loadBook(bookId) : await prisma.priceBook.findFirst({ where: { status: 'active' } });
  const misc = await getPumpMiscItems(configurationId, true);
  if (!book) {
    return { book: null, ...buildPrice([]), message: 'No price book is active yet. Create one under Catalog, Prices.' };
  }

  const find = await priceFinder(book.id);

  const items: PriceItem[] = [baseItem(find, config.pumpSize)];

  // Construction adder, then single-part adders for parts changed away from it
  const c = config.construction;
  const presetKeys = new Map((c?.materials ?? []).map(m => [m.modelPart.componentDef.componentKey, m.materialId]));
  if (c) {
    const state = presetState(
      [...presetKeys].map(([component_key, material_id]) => ({ component_key, material_id })),
      config.materialSelections.map(s => ({ component_key: s.componentKey, material_id: s.materialId })),
    );
    items.push({
      layer: 'construction',
      description: `Construction ${c.code} · ${c.name}${state.state === 'modified' ? ' (with changes)' : ''}`,
      price: find('construction', c.id),
      optional_adder: true,
    });
  }
  const offPreset = config.materialSelections.filter(s => presetKeys.get(s.componentKey) !== s.materialId);
  items.push(...await partAdders(
    find, { modelId: config.pumpSize.modelId, numStages: config.numStages, lubricationType: config.lubricationType },
    offPreset.map(o => ({ componentKey: o.componentKey, materialId: o.materialId, materialName: o.material.commonName })),
  ));

  if (config.motor) items.push(motorItem(find, config.motor));
  if (config.drive) {
    items.push({ layer: 'driver', description: `Variable speed drive ${driveLabel(config.drive)}`, price: find('drive', config.drive.id) });
  }
  if (config.baseplate) {
    items.push({ layer: 'mounting', description: `Baseplate ${config.baseplate.type}, ${config.baseplate.material}`, price: find('baseplate', config.baseplate.id) });
  }
  if (config.sealType) items.push({ layer: 'sealing', description: `Seal: ${config.sealType}`, price: find('seal_type', config.sealType) });
  if (config.couplingType) items.push({ layer: 'coupling', description: `Coupling: ${config.couplingType}`, price: find('coupling_type', config.couplingType) });

  items.push(...misc.lines.map(miscPriceItem));

  // Approved special requests: engineering's price and cost adders, and weeks on top
  const specials = await approvedSpecials(configurationId);
  for (const sp of specials) items.push(specialPriceItem(sp));
  const built = buildPrice(items);
  return { book: describeBook(book), ...built, ...withLeadTimeAdders(built, specials.map(sp => sp.leadTimeAdderWeeks)) };
}
