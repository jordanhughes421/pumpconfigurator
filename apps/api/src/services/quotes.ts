// Quotes — an offer for pumps of one project. While a quote is being worked on its
// lines are priced live from the active price book. Issuing it freezes everything it
// says as a numbered revision (0, 1, 2, ...), so later changes to the pumps or to prices
// never alter what was sent. Two revisions, or a revision and the live quote, can be
// compared line by line.
//
// The pure functions at the top hold the rules; the functions below load and save.

import type { ReadinessMessage } from '@magnum-opus/shared';
import { driveLabel } from './drives.js';
import { currentCompanyId, prisma } from '../lib/prisma.js';
import { ModelPartError } from './modelParts.js';
import { priceConfiguration, quoteMargin } from './pricing.js';
import { pinRevision } from './modelRevisions.js';
import { seesCost } from './auth.js';
import { canDecide, issueBlock } from './specialRequests.js';
import { notReadyMessage, parseOverrideReason, problemsOf, type PumpProblems } from './readiness.js';

const marginPct = (price: number, cost: number) => (price > 0 ? Math.round(((price - cost) / price) * 1000) / 10 : null);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// --- Pure rules --------------------------------------------------------------

export const QUOTE_STATUSES = ['draft', 'issued', 'won', 'lost'] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

/** Q-0001, Q-0002, ...: one more than the highest number in use. */
export function nextQuoteNumber(existing: string[]): string {
  const highest = existing.reduce((max, n) => {
    const m = /^Q-(\d+)$/.exec(n);
    return m ? Math.max(max, Number(m[1])) : max;
  }, 0);
  return `Q-${String(highest + 1).padStart(4, '0')}`;
}

export interface QuoteFields {
  customerName?: string | null;
  customerRef?: string | null;
  status?: QuoteStatus;
  discountPct?: number;
  validityDays?: number;
  leadTime?: string | null;
  notes?: string | null;
}

function text(v: unknown, max: number, name: string): string | null {
  if (v === null) return null;
  if (typeof v !== 'string' || v.trim().length > max) throw new ModelPartError(400, `${name} must be text of at most ${max} characters`);
  return v.trim() || null;
}

/** Validate the editable fields of a quote sent by a client. */
export function parseQuoteFields(input: Record<string, unknown> | null | undefined): QuoteFields {
  const out: QuoteFields = {};
  if (!input) return out;
  if (input.customer_name !== undefined) out.customerName = text(input.customer_name, 200, 'Customer');
  if (input.customer_ref !== undefined) out.customerRef = text(input.customer_ref, 100, 'Customer reference');
  if (input.lead_time !== undefined) out.leadTime = text(input.lead_time, 100, 'Lead time');
  if (input.notes !== undefined) out.notes = text(input.notes, 4000, 'Notes');
  if (input.status !== undefined) {
    if (!(QUOTE_STATUSES as readonly unknown[]).includes(input.status)) throw new ModelPartError(400, `Status must be one of: ${QUOTE_STATUSES.join(', ')}`);
    out.status = input.status as QuoteStatus;
  }
  if (input.discount_pct !== undefined) {
    const v = input.discount_pct;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100) throw new ModelPartError(400, 'Discount must be a number from 0 to 100');
    out.discountPct = Math.round(v * 100) / 100;
  }
  if (input.validity_days !== undefined) {
    const v = input.validity_days;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 365) throw new ModelPartError(400, 'Validity must be a whole number of days from 1 to 365');
    out.validityDays = v;
  }
  return out;
}

/**
 * Why a quote can no longer be edited, or null. Once the customer has ordered, the quote is
 * the record of what was sold: it stays as it is, whoever placed the order.
 */
export function orderLock(q: { status: string; accepted: boolean; hasOrderPack: boolean }): string | null {
  if (q.accepted || q.hasOrderPack) return 'The customer has ordered this quote, so it can no longer be changed. Copy the job to quote something different.';
  if (q.status === 'won') return 'This quote is won, so it can no longer be changed. Set it back to issued first.';
  return null;
}

/** Whether an update may be made to a quote as it stands: an ordered quote may still be marked lost (cancelled) or won again. */
export function updateProblem(q: { status: string; accepted: boolean; hasOrderPack: boolean }, fields: QuoteFields): string | null {
  const lock = orderLock(q);
  if (!lock) return null;
  const { status, ...rest } = fields;
  if (Object.values(rest).some(v => v !== undefined)) return lock;
  const ordered = q.accepted || q.hasOrderPack;
  if (status !== undefined && ordered && status !== 'won' && status !== 'lost') return lock;
  return null;
}

/** The lead time as the quote prints it: the wording typed on it, else the slowest pump's weeks; null when it prints "to be confirmed". */
export function printedLeadTime(s: Pick<QuoteSnapshot, 'quote' | 'lines'>): string | null {
  if (s.quote.lead_time) return s.quote.lead_time;
  if (s.lines.length === 0 || s.lines.some(l => l.lead_time_weeks == null)) return null;
  const weeks = Math.max(...s.lines.map(l => l.lead_time_weeks as number));
  return `${weeks} ${weeks === 1 ? 'week' : 'weeks'} after order`;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Totals of a quote. Only priced lines count; `complete` is false while any pump has
 * an item with no price, so an incomplete total is never mistaken for the offer.
 */
/** Largest discount a role may issue without approval, in percent; null = no limit. */
export interface DiscountLimits { sales: number | null; engineering: number | null }

/** Check the limits typed in Settings. Only roles present in the input are returned. */
export function parseDiscountLimits(input: Record<string, unknown> | null | undefined): Partial<DiscountLimits> {
  const out: Partial<DiscountLimits> = {};
  for (const role of ['sales', 'engineering'] as const) {
    const v = input?.[role];
    if (v === undefined) continue;
    if (v === null || v === '') { out[role] = null; continue; }
    const n = Number(v);
    if (typeof v === 'boolean' || !Number.isFinite(n) || n < 0 || n > 100) throw new ModelPartError(400, 'A discount limit must be a number from 0 to 100, or empty for no limit');
    out[role] = Math.round(n * 100) / 100;
  }
  return out;
}

/**
 * Whether a quote's discount may be issued by a person of this role.
 * An admin, and anyone while sign-in is off (role null), has no limit. A discount
 * over the role's limit is blocked until an admin has approved at least that much.
 */
export function discountCheck(discountPct: number, role: string | null, limits: DiscountLimits, approvedPct: number | null) {
  const limit = role === 'sales' ? limits.sales : role === 'engineering' ? limits.engineering : null;
  const over = limit !== null && discountPct > limit;
  const approved = approvedPct !== null && discountPct <= approvedPct;
  // The lowest limit anyone has: above it, an admin's approval is useful to somebody
  const lowest = [limits.sales, limits.engineering].filter((l): l is number => l !== null).sort((a, b) => a - b)[0] ?? null;
  return { limit, over, approved, blocked: over && !approved, approvable: lowest !== null && discountPct > lowest && !approved };
}

export function quoteTotals(lines: { extended: number; complete: boolean }[], discountPct: number) {
  const subtotal = round2(lines.reduce((s, l) => s + l.extended, 0));
  const discount = round2(subtotal * (discountPct / 100));
  return {
    subtotal,
    discount_pct: discountPct,
    discount,
    total: round2(subtotal - discount),
    complete: lines.length > 0 && lines.every(l => l.complete),
  };
}

export interface SnapshotLine {
  configuration_id: string;
  tag: string | null;
  service: string | null;
  model_code: string;
  size: string;
  hi_type_code: string;
  duty_flow_m3h: number;
  duty_head_m: number;
  impeller_trim_mm: number | null;
  speed_rpm: number | null;
  motor: string | null;
  motor_power_kw: number | null;
  /** The variable speed drive; absent on revisions issued before drives existed */
  drive?: string | null;
  construction: string | null;
  hydraulic_code: string | null;
  seal_type: string | null;
  quantity: number;
  unit_price: number;
  extended: number;
  complete: boolean;
  unpriced: number;
  price_lines: { layer: string; description: string; quantity: number; unit_price: number | null; extended: number | null }[];
  /** Weeks for the slowest item of the pump and which item that is; absent on revisions issued before lead times */
  lead_time_weeks?: number | null;
  lead_time_item?: string | null;
  model_id?: string;
  /** On an issued revision: the revision of the model's engineering data it was built on */
  model_revision?: number;
  /** On an issued revision: the warnings the pump carried when it was issued. Internal; absent when it was not checked or issued before warnings were kept */
  warnings?: ReadinessMessage[];
}

export interface QuoteSnapshot {
  quote: {
    number: string;
    customer_name: string | null;
    customer_ref: string | null;
    validity_days: number;
    lead_time: string | null;
    notes: string | null;
  };
  project: { id: string; name: string };
  price_book: { name: string; currency: string; is_sample: boolean } | null;
  lines: SnapshotLine[];
  totals: ReturnType<typeof quoteTotals>;
}

export interface SnapshotChange {
  /** "Quote", or the tag or model of the pump the change is on */
  where: string;
  what: string;
  before: string | number | null;
  after: string | number | null;
  /** Physical quantity of a number, so the screen can show it in the chosen units */
  quantity?: 'flow' | 'head' | 'length' | 'power' | 'money';
}

const LINE_FIELDS: [keyof SnapshotLine, string, SnapshotChange['quantity']?][] = [
  ['tag', 'Tag'],
  ['quantity', 'Quantity'],
  ['model_code', 'Model'],
  ['size', 'Size'],
  ['duty_flow_m3h', 'Duty flow', 'flow'],
  ['duty_head_m', 'Duty head', 'head'],
  ['impeller_trim_mm', 'Impeller diameter', 'length'],
  ['speed_rpm', 'Speed'],
  ['hydraulic_code', 'Impeller and volute'],
  ['construction', 'Construction'],
  ['motor', 'Motor'],
  ['drive', 'Variable speed drive'],
  ['seal_type', 'Seal'],
  ['service', 'Service'],
  ['unit_price', 'Unit price', 'money'],
  ['lead_time_weeks', 'Lead time, weeks'],
];

const lineName = (l: SnapshotLine) => l.tag || `${l.model_code} ${l.size}`;

/** A key per price item: layer and description, numbered from the second item of the same name. */
function priceItemKeys(items: SnapshotLine['price_lines']): [string, SnapshotLine['price_lines'][number]][] {
  const seen = new Map<string, number>();
  return items.map(p => {
    const base = `${p.layer}|${p.description}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return [n === 1 ? base : `${base}|${n}`, p];
  });
}

/** Exactly what differs between two states of a quote, in reading order. */
export function compareSnapshots(before: QuoteSnapshot, after: QuoteSnapshot): SnapshotChange[] {
  const changes: SnapshotChange[] = [];
  const quoteFields: [keyof QuoteSnapshot['quote'], string][] = [
    ['customer_name', 'Customer'], ['customer_ref', 'Customer reference'], ['validity_days', 'Validity, days'], ['lead_time', 'Lead time'], ['notes', 'Notes'],
  ];
  for (const [key, what] of quoteFields) {
    if (before.quote[key] !== after.quote[key]) changes.push({ where: 'Quote', what, before: before.quote[key], after: after.quote[key] });
  }
  if ((before.price_book?.name ?? null) !== (after.price_book?.name ?? null)) {
    changes.push({ where: 'Quote', what: 'Price book', before: before.price_book?.name ?? null, after: after.price_book?.name ?? null });
  }

  const old = new Map(before.lines.map(l => [l.configuration_id, l]));
  const seen = new Set<string>();
  for (const line of after.lines) {
    seen.add(line.configuration_id);
    const was = old.get(line.configuration_id);
    if (!was) {
      changes.push({ where: lineName(line), what: 'Pump added', before: null, after: `${line.quantity} x ${line.model_code} ${line.size}` });
      continue;
    }
    for (const [key, what, quantity] of LINE_FIELDS) {
      // A revision issued before a field existed says nothing about it
      if (was[key] === undefined || line[key] === undefined) continue;
      if (was[key] !== line[key]) changes.push({ where: lineName(line), what, before: was[key] as string | number | null, after: line[key] as string | number | null, quantity });
    }
    // Price items that came, went or changed, so a changed unit price can be traced.
    // Two items may share a description (two gaskets), so the nth of a name is matched with the nth.
    const wasItems = new Map(priceItemKeys(was.price_lines).map(([k, p]) => [k, p]));
    const nowKeys = new Set<string>();
    for (const [k, p] of priceItemKeys(line.price_lines)) {
      nowKeys.add(k);
      const w = wasItems.get(k);
      if (!w) changes.push({ where: lineName(line), what: `Price item added: ${p.description}`, before: null, after: p.extended, quantity: 'money' });
      else if (w.extended !== p.extended) changes.push({ where: lineName(line), what: `Price of ${p.description}`, before: w.extended, after: p.extended, quantity: 'money' });
    }
    for (const [k, w] of wasItems) {
      if (!nowKeys.has(k)) changes.push({ where: lineName(line), what: `Price item removed: ${w.description}`, before: w.extended, after: null, quantity: 'money' });
    }
  }
  for (const line of before.lines) {
    if (!seen.has(line.configuration_id)) {
      changes.push({ where: lineName(line), what: 'Pump removed', before: `${line.quantity} x ${line.model_code} ${line.size}`, after: null });
    }
  }

  if (before.totals.discount_pct !== after.totals.discount_pct) {
    changes.push({ where: 'Quote', what: 'Discount, %', before: before.totals.discount_pct, after: after.totals.discount_pct });
  }
  if (before.totals.total !== after.totals.total) {
    changes.push({ where: 'Quote', what: 'Total', before: before.totals.total, after: after.totals.total, quantity: 'money' });
  }
  return changes;
}

// --- Data access -------------------------------------------------------------

const LINE_INCLUDE = {
  configuration: {
    include: {
      pumpSize: { include: { model: { include: { family: true } } } },
      motor: true,
      drive: true,
      construction: true,
      hydraulic: true,
    },
  },
} as const;

async function loadQuote(id: string) {
  const quote = UUID.test(id)
    ? await prisma.quote.findUnique({
        where: { id },
        include: {
          project: true,
          lines: { include: LINE_INCLUDE, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] },
          revisions: { orderBy: { revision: 'asc' } },
          share: true,
          orderPack: { select: { id: true, number: true, createdAt: true } },
        },
      })
    : null;
  if (!quote) throw new ModelPartError(404, 'Quote not found');
  return quote;
}

/** The quote as it stands now, priced from the active price book. */
async function liveSnapshot(quote: Awaited<ReturnType<typeof loadQuote>>, costs?: Map<string, number | null>): Promise<QuoteSnapshot> {
  let book: QuoteSnapshot['price_book'] = null;
  const lines: SnapshotLine[] = [];
  for (const line of quote.lines) {
    const c = line.configuration;
    const price = await priceConfiguration(c.id);
    // Internal cost stays out of the snapshot, which sales can open; it is handed back separately
    costs?.set(c.id, price.total_cost);
    if (price.book) book = { name: price.book.name, currency: price.book.currency, is_sample: price.book.is_sample };
    const m = c.motor;
    lines.push({
      configuration_id: c.id,
      model_id: c.pumpSize.modelId,
      tag: c.tagNumber,
      service: c.service,
      model_code: c.pumpSize.model.modelCode,
      size: c.pumpSize.sizeDesignation,
      hi_type_code: c.pumpSize.model.family.hiTypeCode,
      duty_flow_m3h: Number(c.dutyFlowM3h),
      duty_head_m: Number(c.dutyHeadM),
      impeller_trim_mm: c.impellerTrimMm === null ? null : Number(c.impellerTrimMm),
      speed_rpm: c.speedRpm ?? c.pumpSize.speedRpm ?? null,
      motor: m ? [[m.manufacturer, m.modelNumber].filter(Boolean).join(' '), m.enclosure, `frame ${m.frame}`].filter(Boolean).join(', ') : null,
      motor_power_kw: m ? Number(m.powerKw) : null,
      drive: c.drive ? driveLabel(c.drive) : null,
      construction: c.construction ? `${c.construction.code} · ${c.construction.name}` : null,
      hydraulic_code: c.hydraulic?.code ?? null,
      seal_type: c.sealType,
      quantity: line.quantity,
      unit_price: price.total,
      extended: round2(price.total * line.quantity),
      complete: price.complete,
      unpriced: price.unpriced,
      price_lines: price.lines.map(l => ({
        layer: l.layer, description: l.description, quantity: l.quantity,
        unit_price: l.unit_price ?? null, extended: l.extended ?? null,
      })),
      lead_time_weeks: price.lead_time_weeks,
      lead_time_item: price.lead_time_item,
    });
  }
  return {
    quote: {
      number: quote.number,
      customer_name: quote.customerName,
      customer_ref: quote.customerRef,
      validity_days: quote.validityDays,
      lead_time: quote.leadTime,
      notes: quote.notes,
    },
    project: { id: quote.project.id, name: quote.project.name },
    price_book: book,
    lines,
    totals: quoteTotals(lines, Number(quote.discountPct)),
  };
}

function summary(q: { id: string; number: string; projectId: string; customerName: string | null; status: string; updatedAt: Date; revisions: { revision: number; issuedAt: Date }[]; _count?: { lines: number } }) {
  const last = q.revisions[q.revisions.length - 1];
  return {
    id: q.id,
    number: q.number,
    project_id: q.projectId,
    customer_name: q.customerName,
    status: q.status,
    updated_at: q.updatedAt,
    revision: last ? last.revision : null,
    issued_at: last ? last.issuedAt : null,
    lines: q._count?.lines,
  };
}

export async function listQuotes(projectId?: unknown) {
  if (projectId !== undefined && (typeof projectId !== 'string' || !UUID.test(projectId))) throw new ModelPartError(400, 'Invalid project ID');
  const rows = await prisma.quote.findMany({
    where: projectId ? { projectId: projectId as string } : {},
    include: { revisions: { select: { revision: true, issuedAt: true }, orderBy: { revision: 'asc' } }, _count: { select: { lines: true } }, project: { select: { name: true } }, lines: { select: { configurationId: true } } },
    orderBy: { number: 'desc' },
  });
  return { quotes: rows.map(r => ({ ...summary(r), project_name: r.project.name, configuration_ids: r.lines.map(l => l.configurationId) })) };
}

/** A new draft quote holding every configured pump of the project, one of each. */
export async function createQuote(projectId: unknown, input?: Record<string, unknown>): Promise<string> {
  if (typeof projectId !== 'string' || !UUID.test(projectId)) throw new ModelPartError(400, 'project_id must be a valid id');
  const project = await prisma.project.findUnique({ where: { id: projectId }, include: { configurations: { orderBy: { createdAt: 'asc' } } } });
  if (!project) throw new ModelPartError(404, 'Project not found');
  const fields = parseQuoteFields(input);
  // configuration_ids limits the new quote to those pumps (the "Add to quote" button); without it, every pump of the project
  const only = input?.configuration_ids;
  if (only !== undefined && (!Array.isArray(only) || only.some(id => typeof id !== 'string' || !project.configurations.some(c => c.id === id)))) {
    throw new ModelPartError(400, 'configuration_ids must list pumps of this project');
  }
  const pumps = Array.isArray(only) ? project.configurations.filter(c => only.includes(c.id)) : project.configurations;
  // Two quotes created at the same moment could take the same number; the second retries
  for (let attempt = 0; ; attempt++) {
    const numbers = await prisma.quote.findMany({ select: { number: true } });
    try {
      const quote = await prisma.quote.create({
        data: {
          projectId,
          number: nextQuoteNumber(numbers.map(n => n.number)),
          ...fields,
          lines: { create: pumps.map((c, i) => ({ configurationId: c.id, quantity: 1, sortOrder: i })) },
        },
      });
      return quote.id;
    } catch (err) {
      if (attempt >= 3 || (err as { code?: string }).code !== 'P2002') throw err;
    }
  }
}

export async function getDiscountLimits(): Promise<DiscountLimits> {
  const row = await prisma.companySettings.findUnique({ where: { id: currentCompanyId() } });
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return { sales: n(row?.maxDiscountSalesPct), engineering: n(row?.maxDiscountEngineeringPct) };
}

export async function setDiscountLimits(input: Record<string, unknown> | null | undefined): Promise<DiscountLimits> {
  const parsed = parseDiscountLimits(input);
  const data = {
    ...(parsed.sales !== undefined ? { maxDiscountSalesPct: parsed.sales } : {}),
    ...(parsed.engineering !== undefined ? { maxDiscountEngineeringPct: parsed.engineering } : {}),
  };
  const id = currentCompanyId();
  await prisma.companySettings.upsert({ where: { id }, create: { id, ...data }, update: data });
  return getDiscountLimits();
}

/** An admin approves the quote's discount as it stands. A later, larger discount needs approval again. */
export async function approveDiscount(id: string, approver: string) {
  const quote = await loadQuote(id);
  refuseWhenOrdered(quote);
  await prisma.quote.update({ where: { id: quote.id }, data: { discountApprovedPct: quote.discountPct, discountApprovedBy: approver, discountApprovedAt: new Date() } });
}

/** Cost and margin of a priced quote state, for the people who may see them. */
function marginOf(live: QuoteSnapshot, costs: Map<string, number | null>, discountPct: number) {
  const m = quoteMargin(live.lines.map(l => ({ quantity: l.quantity, unit_price: l.unit_price, unit_cost: costs.get(l.configuration_id) ?? null })), discountPct);
  const { line_margin_pct, ...rest } = m;
  return { ...rest, lines: Object.fromEntries(live.lines.map((l, i) => [l.configuration_id, { unit_cost: costs.get(l.configuration_id) ?? null, margin_pct: line_margin_pct[i] }])) };
}

/** `role` is the role of the person looking, null while sign-in is off. */
export async function getQuote(id: string, role: string | null = null) {
  const quote = await loadQuote(id);
  const limits = await getDiscountLimits();
  const approvedPct = quote.discountApprovedPct === null ? null : Number(quote.discountApprovedPct);
  const costs = new Map<string, number | null>();
  const live = await liveSnapshot(quote, costs);
  const last = quote.revisions[quote.revisions.length - 1];
  const changes = last ? compareSnapshots(last.snapshot as unknown as QuoteSnapshot, live) : [];
  const inQuote = new Set(quote.lines.map(l => l.configurationId));
  const others = await prisma.pumpConfigurationRecord.findMany({
    where: { projectId: quote.projectId, id: { notIn: [...inQuote] } },
    include: { pumpSize: { include: { model: true } } },
    orderBy: { createdAt: 'asc' },
  });
  return {
    quote: { ...summary(quote), customer_ref: quote.customerRef, discount_pct: Number(quote.discountPct), validity_days: quote.validityDays, lead_time: quote.leadTime, notes: quote.notes },
    /** Internal cost and margin after discount; null for people who may not see cost */
    margin: seesCost(role) ? marginOf(live, costs, Number(quote.discountPct)) : null,
    /** Where the discount stands against the limit of the person looking */
    discount: {
      ...discountCheck(Number(quote.discountPct), role, limits, approvedPct),
      approved_pct: approvedPct, approved_by: quote.discountApprovedBy, approved_at: quote.discountApprovedAt,
    },
    live,
    line_ids: Object.fromEntries(quote.lines.map(l => [l.configurationId, l.id])),
    revisions: quote.revisions.map(r => ({
      /** How many warnings the pumps carried when it was issued */
      warnings: (r.snapshot as unknown as QuoteSnapshot).lines.reduce((n, l) => n + (l.warnings?.length ?? 0), 0),
      revision: r.revision,
      issued_at: r.issuedAt,
      issued_by: r.issuedBy,
      margin_pct: seesCost(role) && r.totalCost !== null ? marginPct((r.snapshot as unknown as QuoteSnapshot).totals.total, Number(r.totalCost)) : null,
      note: r.note,
      /** Set when engineering issued it although a pump failed its checks */
      override_reason: r.overrideReason,
      total: (r.snapshot as unknown as QuoteSnapshot).totals.total,
      currency: (r.snapshot as unknown as QuoteSnapshot).price_book?.currency ?? null,
    })),
    /** The customer link, when it is on; the address is /q/<token> on the web app */
    customer_link: quote.share && {
      token: quote.share.token, show_prices: quote.share.showPrices, created_by: quote.share.createdBy, created_at: quote.share.createdAt,
      views: quote.share.viewCount, last_viewed_at: quote.share.lastViewedAt,
    },
    /** The customer's acceptance through the link */
    acceptance: quote.acceptedAt && {
      at: quote.acceptedAt, by: quote.acceptedBy, email: quote.acceptedEmail, po: quote.acceptedPo, note: quote.acceptedNote, revision: quote.acceptedRevision,
    },
    /** Why the quote cannot be issued while special requests wait for engineering, or null */
    special_requests_waiting: await issueBlock(quote.lines.map(l => l.configurationId)),
    /** The order pack engineering builds from, once the quote is won and the pack is made */
    order_pack: quote.orderPack && { id: quote.orderPack.id, number: quote.orderPack.number, created_at: quote.orderPack.createdAt },
    /** Why the quote can no longer be edited, once it is won or ordered */
    locked: orderLock(lockState(quote)),
    /** What has changed since the last issued revision; empty when nothing was issued yet */
    changes_since_issue: changes,
    /** Pumps of the project that are not on the quote */
    available: others.map(c => ({ configuration_id: c.id, tag: c.tagNumber, model_code: c.pumpSize.model.modelCode, size: c.pumpSize.sizeDesignation })),
  };
}

const lockState = (q: { status: string; acceptedAt: Date | null; orderPack: unknown }) => ({ status: q.status, accepted: q.acceptedAt !== null, hasOrderPack: !!q.orderPack });

function refuseWhenOrdered(quote: Awaited<ReturnType<typeof loadQuote>>) {
  const lock = orderLock(lockState(quote));
  if (lock) throw new ModelPartError(409, lock);
}

/** Numbers of the quotes that name this pump in an issued revision, even when it was taken off the quote since. */
export async function issuedQuotesOf(configurationId: string): Promise<string[]> {
  if (!UUID.test(configurationId)) return [];
  const rows = await prisma.quoteRevision.findMany({
    where: { snapshot: { path: ['lines'], array_contains: [{ configuration_id: configurationId }] } },
    select: { quote: { select: { number: true } } },
  });
  return [...new Set(rows.map(x => x.quote.number))].sort();
}

/** What stops each pump of the quote from being offered. Kept apart from getQuote because every pump is checked in full. */
export async function quoteReadiness(id: string, role: string | null): Promise<{ ready: boolean; message: string | null; can_override: boolean; pumps: PumpProblems[] }> {
  const quote = await loadQuote(id);
  const pumps = await problemsOf(quote.lines.map(l => l.configurationId));
  const message = notReadyMessage(pumps);
  return { ready: message === null, message, can_override: canDecide(role), pumps };
}

export async function updateQuote(id: string, input: Record<string, unknown>) {
  const quote = await loadQuote(id);
  const data = parseQuoteFields(input);
  const problem = updateProblem(lockState(quote), data);
  if (problem) throw new ModelPartError(409, problem);
  if (Object.keys(data).length > 0) await prisma.quote.update({ where: { id: quote.id }, data });
}

/** Add a pump of the project to the quote, or change its quantity. */
export async function setQuoteLine(id: string, configurationId: unknown, quantity: unknown) {
  const quote = await loadQuote(id);
  refuseWhenOrdered(quote);
  if (typeof configurationId !== 'string' || !UUID.test(configurationId)) throw new ModelPartError(400, 'configuration_id must be a valid id');
  const qty = quantity === undefined ? 1 : quantity;
  if (typeof qty !== 'number' || !Number.isInteger(qty) || qty < 1 || qty > 9999) throw new ModelPartError(400, 'Quantity must be a whole number from 1 to 9999');
  const config = await prisma.pumpConfigurationRecord.findUnique({ where: { id: configurationId } });
  if (!config || config.projectId !== quote.projectId) throw new ModelPartError(400, 'That pump is not in the project of this quote');
  await prisma.quoteLine.upsert({
    where: { quoteId_configurationId: { quoteId: quote.id, configurationId } },
    create: { quoteId: quote.id, configurationId, quantity: qty, sortOrder: quote.lines.length },
    update: { quantity: qty },
  });
  await prisma.quote.update({ where: { id: quote.id }, data: { updatedAt: new Date() } });
}

export async function removeQuoteLine(id: string, configurationId: string) {
  const quote = await loadQuote(id);
  refuseWhenOrdered(quote);
  if (!UUID.test(configurationId)) throw new ModelPartError(400, 'Invalid configuration ID');
  await prisma.quoteLine.deleteMany({ where: { quoteId: quote.id, configurationId } });
}

/**
 * Freeze the quote as it stands as the next revision. Refused while a pump on it fails its
 * checks (services/readiness.ts), unless engineering gives a reason, which is kept with the revision.
 */
export async function issueRevision(id: string, note: unknown, issuedBy: string | null = null, role: string | null = null, opts: { pin?: boolean; check?: boolean; override?: unknown } = {}) {
  const quote = await loadQuote(id);
  const check = discountCheck(Number(quote.discountPct), role, await getDiscountLimits(), quote.discountApprovedPct === null ? null : Number(quote.discountApprovedPct));
  if (check.blocked) throw new ModelPartError(403, `A discount of ${Number(quote.discountPct)} % is over your limit of ${check.limit} %. Ask an admin to approve it, then issue the quote.`);
  if (quote.lines.length === 0) throw new ModelPartError(409, 'Add at least one pump before issuing the quote');
  const waiting = await issueBlock(quote.lines.map(l => l.configurationId));
  if (waiting) throw new ModelPartError(409, waiting);
  if (quote.status === 'won' || quote.status === 'lost') throw new ModelPartError(409, `A quote that is ${quote.status} cannot be issued again. Set it back to issued first.`);
  const reason = parseOverrideReason(opts.override);
  const checked = opts.check === false ? [] : await problemsOf(quote.lines.map(l => l.configurationId));
  // What is kept of a pump that fails its checks; its warnings go on its line of the revision
  const failing = checked.filter(p => p.blocks.length > 0).map(({ warnings: _, ...p }) => p);
  if (failing.length > 0) {
    if (!reason) throw new ModelPartError(409, notReadyMessage(failing)!);
    if (!canDecide(role)) throw new ModelPartError(403, 'Only engineering or an admin can issue a pump that fails its checks');
  }
  const costs = new Map<string, number | null>();
  const live = await liveSnapshot(quote, costs);
  const last = quote.revisions[quote.revisions.length - 1];
  if (last && compareSnapshots(last.snapshot as unknown as QuoteSnapshot, live).length === 0) {
    throw new ModelPartError(409, `Nothing has changed since revision ${last.revision}`);
  }
  const revision = last ? last.revision + 1 : 0;
  for (const p of checked) {
    const line = live.lines.find(l => l.configuration_id === p.configuration_id);
    if (line) line.warnings = p.warnings;
  }
  // Pin the model data each pump was built on, recording it first if it has unrecorded changes
  const pinned = new Map<string, number>();
  // The demo quote does not pin: a tour must not write to the history of real models
  for (const line of opts.pin === false ? [] : live.lines) {
    if (!line.model_id) continue;
    if (!pinned.has(line.model_id)) pinned.set(line.model_id, await pinRevision(line.model_id, `Issued on quote ${quote.number} revision ${revision}`));
    line.model_revision = pinned.get(line.model_id);
  }
  await prisma.$transaction([
    prisma.quoteRevision.create({
      data: { quoteId: quote.id, revision, note: text(note ?? null, 300, 'Note'), issuedBy, totalCost: marginOf(live, costs, Number(quote.discountPct)).cost, snapshot: live as unknown as object,
        ...(failing.length > 0 ? { overrideReason: reason, overrideBlocks: failing as unknown as object[] } : {}) },
    }),
    prisma.quote.update({ where: { id: quote.id }, data: { status: 'issued' } }),
  ]);
  return revision;
}

async function snapshotOf(quote: Awaited<ReturnType<typeof loadQuote>>, which: unknown): Promise<{ label: string; snapshot: QuoteSnapshot; issued_at: Date | null; note: string | null }> {
  if (which === 'live') return { label: 'Current', snapshot: await liveSnapshot(quote), issued_at: null, note: null };
  const n = Number(which);
  const rev = Number.isInteger(n) ? quote.revisions.find(r => r.revision === n) : undefined;
  if (!rev) throw new ModelPartError(404, `Revision ${String(which)} not found`);
  return { label: `Revision ${rev.revision}`, snapshot: rev.snapshot as unknown as QuoteSnapshot, issued_at: rev.issuedAt, note: rev.note };
}

/** One issued revision exactly as it was issued. */
export async function getRevision(id: string, revision: string) {
  const quote = await loadQuote(id);
  const r = await snapshotOf(quote, revision);
  return { quote: summary(quote), revision: Number(revision), issued_at: r.issued_at, note: r.note, snapshot: r.snapshot };
}

/** What changed from one revision to another; either side can be "live". */
export async function compareRevisions(id: string, from: unknown, to: unknown) {
  const quote = await loadQuote(id);
  const a = await snapshotOf(quote, from);
  const b = await snapshotOf(quote, to);
  return {
    quote: summary(quote),
    from: { label: a.label, issued_at: a.issued_at, total: a.snapshot.totals.total },
    to: { label: b.label, issued_at: b.issued_at, total: b.snapshot.totals.total },
    currency: b.snapshot.price_book?.currency ?? a.snapshot.price_book?.currency ?? null,
    changes: compareSnapshots(a.snapshot, b.snapshot),
  };
}

/** The quote's pumps as they stand now, priced live; for screens that compare against an issued revision. */
export async function liveQuoteSnapshot(id: string): Promise<QuoteSnapshot> {
  return liveSnapshot(await loadQuote(id));
}

/** Only a quote that was never issued can be deleted; an issued one is a record. */
export async function deleteQuote(id: string) {
  const quote = await loadQuote(id);
  if (quote.revisions.length > 0) throw new ModelPartError(409, 'This quote has been issued and is kept as a record. Mark it lost instead.');
  await prisma.quote.delete({ where: { id: quote.id } });
  return quote.projectId;
}
