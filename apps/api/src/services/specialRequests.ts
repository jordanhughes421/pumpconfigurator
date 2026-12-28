// Special requests — sales asks for something outside a pump's standard options (a
// special trim, material, test, paint ...). Engineering approves it with a price
// adder, an internal cost adder and a lead time adder, or rejects it. Approved
// requests are lines of the pump's price build-up and add to its lead time, so they
// flow into the quote; a quote cannot be issued while one of its pumps has a request
// waiting. Cost reaches only the people `seesCost` allows.
//
// The pure functions at the top hold the rules; the functions below load and save.

import type { Prisma, SpecialRequest } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { ModelPartError } from './modelParts.js';
import { seesCost } from './auth.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// --- Pure rules --------------------------------------------------------------

export const REQUEST_CATEGORIES = ['trim', 'material', 'test', 'documentation', 'paint', 'other'] as const;
export const REQUEST_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

function text(v: unknown, max: number, name: string, required = false): string | null {
  if (v === undefined || v === null || v === '') {
    if (required) throw new ModelPartError(400, `${name} is required`);
    return null;
  }
  if (typeof v !== 'string' || v.trim().length > max) throw new ModelPartError(400, `${name} must be text of at most ${max} characters`);
  const t = v.trim();
  if (required && !t) throw new ModelPartError(400, `${name} is required`);
  return t || null;
}

/** What sales types when asking. `partial` checks only the fields sent (an edit). */
export function parseRequest(input: Record<string, unknown> | null | undefined, partial = false) {
  const i = input ?? {};
  const out: { category?: string; title?: string; details?: string | null } = {};
  if (!partial || i.category !== undefined) {
    const c = i.category ?? 'other';
    if (!(REQUEST_CATEGORIES as readonly unknown[]).includes(c)) throw new ModelPartError(400, `Kind must be one of: ${REQUEST_CATEGORIES.join(', ')}`);
    out.category = c as string;
  }
  if (!partial || i.title !== undefined) out.title = text(i.title, 200, 'What is asked for', true)!;
  if (!partial || i.details !== undefined) out.details = text(i.details, 4000, 'Details');
  return out;
}

export interface Decision {
  status: 'approved' | 'rejected';
  note: string | null;
  priceAdder: number | null;
  /** undefined = leave the cost as it is (people who do not see cost never send it) */
  costAdder: number | null | undefined;
  leadTimeAdderWeeks: number | null;
}

/**
 * Engineering's answer. An approval needs a price adder (0 when it costs the customer
 * nothing) so the quote never shows a special as "not priced"; a rejection needs a reason.
 */
export function parseDecision(input: Record<string, unknown> | null | undefined): Decision {
  const i = input ?? {};
  if (i.status !== 'approved' && i.status !== 'rejected') throw new ModelPartError(400, 'Choose approve or reject');
  const note = text(i.note, 2000, 'Note');
  const num = (v: unknown, name: string, opts: { integer?: boolean; min?: number; max: number }) => {
    if (v === undefined || v === null || v === '') return null;
    const n = Number(v);
    if (typeof v === 'boolean' || !Number.isFinite(n) || n < (opts.min ?? 0) || n > opts.max || (opts.integer && !Number.isInteger(n))) {
      throw new ModelPartError(400, `${name} must be ${opts.integer ? 'a whole number' : 'a number'} from ${opts.min ?? 0} to ${opts.max}`);
    }
    return opts.integer ? n : Math.round(n * 100) / 100;
  };
  if (i.status === 'rejected') {
    if (!note) throw new ModelPartError(400, 'Say why the request is rejected, so sales can tell the customer');
    return { status: 'rejected', note, priceAdder: null, costAdder: null, leadTimeAdderWeeks: null };
  }
  const priceAdder = num(i.price_adder, 'Price adder', { max: 10_000_000 });
  if (priceAdder === null) throw new ModelPartError(400, 'Enter the price adder, or 0 when the customer pays nothing extra');
  return {
    status: 'approved', note, priceAdder,
    costAdder: i.cost_adder === undefined ? undefined : num(i.cost_adder, 'Cost adder', { max: 10_000_000 }),
    leadTimeAdderWeeks: num(i.lead_time_adder_weeks, 'Lead time adder', { integer: true, max: 104 }),
  };
}

/** Only engineering and admins decide; anyone may while sign-in is off. */
export const canDecide = (role: string | null | undefined) => !role || role === 'engineering' || role === 'admin';

/** Why a quote holding these requests cannot be issued, or null when it can. */
export function pendingBlock(requests: { status: string; title: string; pump: string }[]): string | null {
  const pending = requests.filter(r => r.status === 'pending');
  if (pending.length === 0) return null;
  const names = pending.slice(0, 3).map(r => `"${r.title}" on ${r.pump}`).join(', ');
  return `${pending.length === 1 ? 'A special request is' : `${pending.length} special requests are`} still in review: ${names}${pending.length > 3 ? ' and more' : ''}. Issue the quote once ${pending.length === 1 ? 'it is' : 'they are'} approved or rejected.`;
}

/**
 * The pump's lead time with the approved specials: the slowest item plus every
 * lead time adder, since the special work comes on top. Still none while no item
 * has a lead time, so a guess is never printed.
 */
export function withLeadTimeAdders(lead: { lead_time_weeks: number | null; lead_time_item: string | null }, adders: (number | null)[]) {
  const extra = adders.reduce<number>((s, a) => s + (a ?? 0), 0);
  if (lead.lead_time_weeks === null || extra === 0) return lead;
  return { lead_time_weeks: lead.lead_time_weeks + extra, lead_time_item: `${lead.lead_time_item ?? 'Standard items'} plus special requests` };
}

/** The price item of an approved special. */
export function specialPriceItem(r: { title: string; priceAdder: number | null; costAdder: number | null }) {
  return {
    layer: 'special' as const,
    description: `Special: ${r.title}`,
    price: r.priceAdder === null ? null : { price: r.priceAdder, cost: r.costAdder },
  };
}

// --- Data access -------------------------------------------------------------

/** A request as the person looking may see it. */
type RequestPump = {
  tagNumber: string | null; projectId: string; pumpSize: { sizeDesignation: string; model: { modelCode: string } };
  dutyFlowM3h: unknown; dutyHeadM: unknown; project: { name: string };
  quoteLines: { quote: { id: string; number: string; customerName: string | null } }[];
};
export function toApi(r: SpecialRequest & { configuration?: RequestPump }, role: string | null) {
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    id: r.id,
    configuration_id: r.configurationId,
    category: r.category,
    title: r.title,
    details: r.details,
    status: r.status as RequestStatus,
    requested_by: r.requestedBy,
    requested_at: r.createdAt,
    decided_by: r.decidedBy,
    decided_at: r.decidedAt,
    decision_note: r.decisionNote,
    price_adder: n(r.priceAdder),
    ...(seesCost(role) ? { cost_adder: n(r.costAdder) } : {}),
    lead_time_adder_weeks: r.leadTimeAdderWeeks,
    ...(r.configuration ? {
      pump: r.configuration.tagNumber || `${r.configuration.pumpSize.model.modelCode} ${r.configuration.pumpSize.sizeDesignation}`,
      project_id: r.configuration.projectId,
      project_name: r.configuration.project.name,
      duty_flow_m3h: n(r.configuration.dutyFlowM3h),
      duty_head_m: n(r.configuration.dutyHeadM),
      quotes: r.configuration.quoteLines.map(l => ({ id: l.quote.id, number: l.quote.number, customer_name: l.quote.customerName })),
    } : {}),
  };
}

const PUMP = {
  configuration: {
    select: {
      tagNumber: true, projectId: true, dutyFlowM3h: true, dutyHeadM: true, project: { select: { name: true } },
      pumpSize: { select: { sizeDesignation: true, model: { select: { modelCode: true } } } },
      // Quotes still open; a won or lost one waits for nothing
      quoteLines: { where: { quote: { status: { in: ['draft', 'issued'] } } }, select: { quote: { select: { id: true, number: true, customerName: true } } }, orderBy: { quote: { number: 'asc' } } },
    },
  },
} satisfies Prisma.SpecialRequestInclude;

async function loadRequest(id: string) {
  const r = UUID.test(id) ? await prisma.specialRequest.findUnique({ where: { id } }) : null;
  if (!r) throw new ModelPartError(404, 'Special request not found');
  return r;
}

export async function listForPump(configurationId: string, role: string | null) {
  if (!UUID.test(configurationId)) throw new ModelPartError(400, 'Invalid configuration ID');
  const rows = await prisma.specialRequest.findMany({ where: { configurationId }, orderBy: { createdAt: 'asc' } });
  return { requests: rows.map(r => toApi(r, role)) };
}

/** Every request, or those of one status: the engineering queue. */
export async function listRequests(status: unknown, role: string | null) {
  if (status !== undefined && !(REQUEST_STATUSES as readonly unknown[]).includes(status)) throw new ModelPartError(400, `Status must be one of: ${REQUEST_STATUSES.join(', ')}`);
  const rows = await prisma.specialRequest.findMany({
    where: status ? { status: status as string } : {},
    include: PUMP,
    orderBy: { createdAt: status === 'pending' ? 'asc' : 'desc' },
    take: 300,
  });
  const pending = await prisma.specialRequest.count({ where: { status: 'pending' } });
  return { pending, requests: rows.map(r => toApi(r, role)) };
}

export async function createRequest(configurationId: string, input: Record<string, unknown> | null | undefined, requestedBy: string | null) {
  if (!UUID.test(configurationId)) throw new ModelPartError(400, 'Invalid configuration ID');
  const config = await prisma.pumpConfigurationRecord.findUnique({ where: { id: configurationId }, select: { id: true } });
  if (!config) throw new ModelPartError(404, 'Configuration not found');
  const data = parseRequest(input);
  await prisma.specialRequest.create({ data: { configurationId, category: data.category!, title: data.title!, details: data.details ?? null, requestedBy } });
}

/** Sales can change or withdraw a request while it waits; after a decision it is a record. */
export async function updateRequest(id: string, input: Record<string, unknown> | null | undefined) {
  const r = await loadRequest(id);
  if (r.status !== 'pending') throw new ModelPartError(409, 'This request has been decided. Make a new request for a change.');
  await prisma.specialRequest.update({ where: { id: r.id }, data: parseRequest(input, true) });
  return r.configurationId;
}

export async function deleteRequest(id: string) {
  const r = await loadRequest(id);
  if (r.status !== 'pending') throw new ModelPartError(409, 'This request has been decided and is kept as a record.');
  await prisma.specialRequest.delete({ where: { id: r.id } });
  return r.configurationId;
}

/** Engineering approves or rejects. A decided request can be decided again, e.g. to change an adder. */
export async function decideRequest(id: string, input: Record<string, unknown> | null | undefined, decidedBy: string | null, role: string | null = null) {
  const r = await loadRequest(id);
  const d = parseDecision(input);
  // Cost is internal: only people who see cost may set it; a rejection clears it
  if (!seesCost(role) && d.status === 'approved') d.costAdder = undefined;
  await prisma.specialRequest.update({
    where: { id: r.id },
    data: {
      status: d.status, decisionNote: d.note, priceAdder: d.priceAdder, ...(d.costAdder !== undefined ? { costAdder: d.costAdder } : {}), leadTimeAdderWeeks: d.leadTimeAdderWeeks,
      decidedBy, decidedAt: new Date(),
    },
  });
  return r.configurationId;
}

/** The approved specials of a pump, for its price build-up. */
export async function approvedSpecials(configurationId: string) {
  const rows = await prisma.specialRequest.findMany({ where: { configurationId, status: 'approved' }, orderBy: { createdAt: 'asc' } });
  return rows.map(r => ({ title: r.title, priceAdder: r.priceAdder === null ? null : Number(r.priceAdder), costAdder: r.costAdder === null ? null : Number(r.costAdder), leadTimeAdderWeeks: r.leadTimeAdderWeeks }));
}

/** Why the quote holding these pumps cannot be issued yet, or null. */
export async function issueBlock(configurationIds: string[]) {
  if (configurationIds.length === 0) return null;
  const rows = await prisma.specialRequest.findMany({ where: { configurationId: { in: configurationIds }, status: 'pending' }, include: PUMP, orderBy: { createdAt: 'asc' } });
  return pendingBlock(rows.map(r => ({ status: r.status, title: r.title, pump: r.configuration.tagNumber || `${r.configuration.pumpSize.model.modelCode} ${r.configuration.pumpSize.sizeDesignation}` })));
}
