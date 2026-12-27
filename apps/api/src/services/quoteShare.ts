// The customer link of a quote. Whoever has the address can read the latest issued
// revision, print it, and accept it, without an account. The page is built from the
// frozen snapshot of that revision, so the customer sees exactly what was issued and
// never the draft, the price build-up, cost or margin.
//
// The pure functions at the top hold the rules; the functions below load and save.

import { randomBytes } from 'node:crypto';
import { currentCompanyId, prisma } from '../lib/prisma.js';
import { ModelPartError } from './modelParts.js';
import { recordError, sendNotice } from './errorMonitor.js';
import { createOrderPack } from './orderPacks.js';
import type { QuoteSnapshot } from './quotes.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{32}$/;

// --- Pure rules --------------------------------------------------------------

export const newToken = () => randomBytes(24).toString('base64url');
export const isToken = (v: unknown): v is string => typeof v === 'string' && TOKEN.test(v);

/** The last day an issued revision can be accepted. */
export function validUntil(issuedAt: Date, validityDays: number): Date {
  return new Date(issuedAt.getTime() + validityDays * 86400000);
}

export interface PublicLine {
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
  drive: string | null;
  construction: string | null;
  seal_type: string | null;
  quantity: number;
  lead_time_weeks: number | null;
  /** Only on a link that shows prices */
  unit_price?: number;
  extended?: number;
  complete?: boolean;
}

/**
 * What a customer may read of an issued snapshot: what the printed quotation says.
 * Built field by field, so anything added to the snapshot later stays internal until
 * it is listed here. The price build-up per item, internal ids, the name of the price
 * book and the item that sets the lead time are left out; without prices, so are all
 * amounts.
 */
export function publicSnapshot(snap: QuoteSnapshot, showPrices: boolean) {
  const lines: PublicLine[] = snap.lines.map(l => ({
    tag: l.tag,
    service: l.service,
    model_code: l.model_code,
    size: l.size,
    hi_type_code: l.hi_type_code,
    duty_flow_m3h: l.duty_flow_m3h,
    duty_head_m: l.duty_head_m,
    impeller_trim_mm: l.impeller_trim_mm,
    speed_rpm: l.speed_rpm,
    motor: l.motor,
    motor_power_kw: l.motor_power_kw,
    drive: l.drive ?? null,
    construction: l.construction,
    seal_type: l.seal_type,
    quantity: l.quantity,
    lead_time_weeks: l.lead_time_weeks ?? null,
    ...(showPrices ? { unit_price: l.unit_price, extended: l.extended, complete: l.complete } : {}),
  }));
  return {
    quote: {
      number: snap.quote.number,
      customer_name: snap.quote.customer_name,
      customer_ref: snap.quote.customer_ref,
      validity_days: snap.quote.validity_days,
      lead_time: snap.quote.lead_time,
      notes: snap.quote.notes,
    },
    project_name: snap.project.name,
    lines,
    ...(showPrices
      ? { currency: snap.price_book?.currency ?? null, is_sample: snap.price_book?.is_sample ?? false, priced: snap.price_book !== null, totals: snap.totals }
      : {}),
  };
}

export type OfferState = 'open' | 'accepted' | 'expired' | 'closed' | 'technical' | 'incomplete';

/**
 * Where an offer stands for the customer, and whether it can be accepted now.
 * Only a complete, priced offer that is still valid can be accepted, once.
 */
export function offerState(o: {
  status: string; accepted: boolean; showPrices: boolean; complete: boolean; validUntil: Date; now?: Date;
}): { state: OfferState; can_accept: boolean; reason: string | null } {
  const no = (state: OfferState, reason: string) => ({ state, can_accept: false, reason });
  if (o.accepted) return no('accepted', 'This quotation has been accepted.');
  if (o.status === 'won') return no('closed', 'An order has already been placed against this quotation.');
  if (o.status === 'lost') return no('closed', 'This quotation is closed. Ask your contact for a new one.');
  if (!o.showPrices) return no('technical', 'This is a technical offer without prices. Ask your contact for the quotation to place an order.');
  if (!o.complete) return no('incomplete', 'Some items on this quotation have no price yet, so it cannot be accepted online. Ask your contact for an updated quotation.');
  if ((o.now ?? new Date()).getTime() > o.validUntil.getTime()) return no('expired', 'This quotation is past its validity date. Ask your contact to renew it.');
  return { state: 'open', can_accept: true, reason: null };
}

export interface Acceptance { name: string; email: string | null; po: string | null; note: string | null }

/** Check what the customer typed when accepting. Only the name is required. */
export function parseAcceptance(input: Record<string, unknown> | null | undefined): Acceptance {
  const i = input ?? {};
  const opt = (v: unknown, max: number, name: string): string | null => {
    if (v === undefined || v === null || v === '') return null;
    if (typeof v !== 'string' || v.trim().length > max) throw new ModelPartError(400, `${name} must be text of at most ${max} characters`);
    return v.trim() || null;
  };
  const name = opt(i.name, 100, 'Your name');
  if (!name) throw new ModelPartError(400, 'Enter your name to accept the quotation');
  const email = opt(i.email, 200, 'Email');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ModelPartError(400, 'Enter a valid email address, or leave it empty');
  return { name, email, po: opt(i.po_number, 50, 'Purchase order number'), note: opt(i.note, 1000, 'Note') };
}

// --- Data access -------------------------------------------------------------

async function quoteOf(id: string) {
  const quote = UUID.test(id) ? await prisma.quote.findUnique({ where: { id }, include: { share: true, _count: { select: { revisions: true } } } }) : null;
  if (!quote) throw new ModelPartError(404, 'Quote not found');
  return quote;
}

/** Turn the customer link on, or change whether it shows prices. The address stays the same once made. */
export async function setShare(quoteId: string, input: Record<string, unknown> | null | undefined, createdBy: string | null) {
  const quote = await quoteOf(quoteId);
  if (quote._count.revisions === 0) throw new ModelPartError(409, 'Issue the quote first. The customer link shows the latest issued revision.');
  const show = input?.show_prices;
  if (show !== undefined && typeof show !== 'boolean') throw new ModelPartError(400, 'show_prices must be true or false');
  if (quote.share) {
    if (show !== undefined) await prisma.quoteShare.update({ where: { id: quote.share.id }, data: { showPrices: show } });
    return;
  }
  await prisma.quoteShare.create({ data: { quoteId: quote.id, token: newToken(), showPrices: show ?? true, createdBy } });
}

/** Turn the link off. The address stops working at once; a new link gets a new address. */
export async function removeShare(quoteId: string) {
  const quote = await quoteOf(quoteId);
  await prisma.quoteShare.deleteMany({ where: { quoteId: quote.id } });
}

export const LINK_NOT_ACTIVE = 'This link is not active. Ask your contact for a new one.';

async function loadShared(token: unknown) {
  // One answer for a wrong, mistyped or switched-off address
  const share = isToken(token)
    ? await prisma.quoteShare.findUnique({ where: { token }, include: { quote: { include: { revisions: { orderBy: { revision: 'asc' } } } } } })
    : null;
  const quote = share?.quote;
  // The accepted revision stays on show; otherwise the latest issued one
  const rev = quote && (quote.revisions.find(r => quote.acceptedAt !== null && r.revision === quote.acceptedRevision) ?? quote.revisions[quote.revisions.length - 1]);
  if (!share || !quote || !rev) throw new ModelPartError(404, LINK_NOT_ACTIVE);
  const snap = rev.snapshot as unknown as QuoteSnapshot;
  const until = validUntil(rev.issuedAt, snap.quote.validity_days);
  const state = offerState({
    status: quote.status, accepted: quote.acceptedAt !== null, showPrices: share.showPrices,
    complete: snap.totals.complete, validUntil: until,
  });
  return { share, quote, rev, snap, until, state };
}

/** The quotation as the customer sees it. `count` is false when someone inside the company looks. */
export async function getSharedQuote(token: unknown, count = true) {
  const { share, quote, rev, snap, until, state } = await loadShared(token);
  if (count) {
    await prisma.quoteShare.update({ where: { id: share.id }, data: { viewCount: { increment: 1 }, lastViewedAt: new Date() } });
  }
  const company = await prisma.companySettings.findUnique({ where: { id: currentCompanyId() } });
  return {
    company: { name: company?.name ?? null, contact_line: company?.contactLine ?? null, logo_data_url: company?.logoDataUrl ?? null },
    revision: rev.revision,
    issued_at: rev.issuedAt,
    valid_until: until,
    show_prices: share.showPrices,
    ...state,
    accepted: quote.acceptedAt ? { at: quote.acceptedAt, by: quote.acceptedBy, po: quote.acceptedPo } : null,
    ...publicSnapshot(snap, share.showPrices),
  };
}

/** The customer accepts the offer on show. The quote becomes won and the seller is told. */
export async function acceptSharedQuote(token: unknown, input: Record<string, unknown> | null | undefined) {
  const { quote, rev, snap, state } = await loadShared(token);
  if (!state.can_accept) throw new ModelPartError(409, state.reason ?? 'This quotation cannot be accepted.');
  const a = parseAcceptance(input);
  // Two people accepting at the same moment: only the first is recorded
  const done = await prisma.quote.updateMany({
    where: { id: quote.id, acceptedAt: null },
    data: { acceptedAt: new Date(), acceptedBy: a.name, acceptedEmail: a.email, acceptedPo: a.po, acceptedNote: a.note, acceptedRevision: rev.revision, status: 'won' },
  });
  if (done.count === 0) throw new ModelPartError(409, 'This quotation has been accepted.');
  // Engineering's order pack is made at once; a failure there must not undo the customer's order
  try {
    await createOrderPack(quote.id, null, null, 'link');
  } catch (err) {
    void recordError({ source: 'api', message: `Order pack for quote ${quote.number} could not be made: ${(err as Error).message}`, stack: (err as Error).stack ?? null, location: 'acceptSharedQuote' });
  }
  void sendNotice(
    `Quote ${quote.number} revision ${rev.revision} was accepted online by ${a.name}`
    + `${snap.quote.customer_name ? ` (${snap.quote.customer_name})` : ''}${a.po ? `, purchase order ${a.po}` : ''}.`,
    `/quotes/${quote.id}`,
  );
}
