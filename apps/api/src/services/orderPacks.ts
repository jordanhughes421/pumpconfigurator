// Order packs — when a customer orders, engineering gets one pack per quote with
// everything needed to build each pump: the specification as ordered, liquid and
// rated point, materials, the BOM with part numbers and drawings, the tests and
// documents the order calls for, and the customer's purchase order. The pack is
// frozen when it is made: later edits to the pumps never change it, and the pack
// screen lists what has changed since, so nothing is changed silently.
//
// The pure functions at the top hold the rules; the functions below load and save.

import { prisma } from '../lib/prisma.js';
import { evaluateCurveSet, correctForViscosity, isDoubleSuctionType } from '@magnum-opus/shared';
import { ModelPartError } from './modelParts.js';
import { getBom } from './bom.js';
import { getScaledCurveSet } from './curveEngine.js';
import { compareSnapshots, liveQuoteSnapshot, printedLeadTime, type QuoteSnapshot, type SnapshotChange, type SnapshotLine } from './quotes.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// --- Pure rules --------------------------------------------------------------

/** O-0007 for quote Q-0007; any other quote number gets O- in front. */
export function orderNumber(quoteNumber: string): string {
  const m = /^Q-(.+)$/.exec(quoteNumber);
  return `O-${m ? m[1] : quoteNumber}`.slice(0, 20);
}

export interface Requirement {
  key: string;
  kind: 'test' | 'document';
  text: string;
  /** Why the order calls for it */
  because: string;
}

/**
 * The tests and documents an order calls for, from the project's certifications,
 * its material test report level and the pump's NPSH margin. A starting list for
 * engineering: the purchase order may ask for more.
 */
export function testRequirements(input: {
  certifications: string[];
  cmtr_level?: string | null;
  npsha_m?: number | null;
  npshr_m?: number | null;
}): Requirement[] {
  const c = new Set(input.certifications);
  const out: Requirement[] = [];
  const fire = ['NFPA20', 'UL448', 'FM'].filter(x => c.has(x));
  out.push({ key: 'hydrostatic', kind: 'test', text: 'Hydrostatic test of the pressure-containing parts at 1.5 times the maximum allowable working pressure', because: 'Every pump' });
  if (c.has('API610')) {
    out.push({ key: 'performance', kind: 'test', text: 'Performance test with API 610 acceptance tolerances (ANSI/HI 14.6 grade 1B)', because: 'API 610' });
    out.push({ key: 'mechanical_run', kind: 'test', text: 'Mechanical run test with bearing temperatures and vibration recorded', because: 'API 610' });
  } else if (fire.length > 0) {
    out.push({ key: 'performance', kind: 'test', text: 'Factory performance test of the listed fire pump at churn, rated and 150 % of rated flow', because: fire.join(', ') });
  } else {
    out.push({ key: 'performance', kind: 'test', text: 'Performance test to ANSI/HI 14.6 grade 2B', because: 'Standard shop test' });
  }
  const { npsha_m: a, npshr_m: r } = input;
  if (a !== null && a !== undefined && r !== null && r !== undefined && r > 0 && a / r < 1.3) {
    out.push({ key: 'npsh', kind: 'test', text: 'NPSH test (3 % head drop) at the rated flow', because: `NPSH margin is ${(a / r).toFixed(2)}, below 1.3` });
  }
  const cmtr = c.has('CMTR_32') || input.cmtr_level === '3.2' ? '3.2' : c.has('CMTR_31') || input.cmtr_level === '3.1' ? '3.1' : null;
  if (cmtr) out.push({ key: 'cmtr', kind: 'document', text: `Material test reports to EN 10204 ${cmtr} for the pressure-containing parts`, because: `Material reports ${cmtr}` });
  if (c.has('PMI')) out.push({ key: 'pmi', kind: 'test', text: 'Positive material identification of alloy pressure-containing and wetted parts', because: 'PMI' });
  const docs: [string, string][] = [
    ['NSF61', 'NSF/ANSI 61 certificate for the wetted assembly'],
    ['NSF372', 'NSF/ANSI 372 lead content declaration'],
    ['BABA', 'Build America, Buy America certification letter'],
    ['ATEX', 'ATEX declaration of conformity and equipment marking'],
    ['CE_PED', 'Pressure Equipment Directive declaration of conformity'],
    ['CRN', 'Canadian Registration Number on the nameplate'],
    ['WRAS', 'WRAS approval certificate'],
  ];
  for (const [code, text] of docs) if (c.has(code)) out.push({ key: code.toLowerCase(), kind: 'document', text, because: code });
  if (fire.length > 0) out.push({ key: 'listing', kind: 'document', text: `Listing or approval documents and nameplate for ${fire.join(', ')}`, because: fire.join(', ') });
  return out;
}

export interface PackBomLine {
  line: number;
  description: string;
  quantity: number;
  material: string | null;
  part_number: string | null;
  pattern_number: string | null;
  revision: string | null;
  spare_class: string | null;
  documents: { kind: string; title: string | null; number: string | null; revision: string | null; url: string | null }[];
}

export interface PackPump {
  configuration_id: string;
  tag: string | null;
  service: string | null;
  quantity: number;
  model_code: string;
  size: string;
  hi_type_code: string;
  model_revision: number | null;
  num_stages: number;
  duty_flow_m3h: number;
  duty_head_m: number;
  impeller_trim_mm: number | null;
  speed_rpm: number | null;
  hydraulic_code: string | null;
  construction: string | null;
  /** At the duty flow on the pump's trimmed curve; null without curves */
  rated: { efficiency_pct: number; power_kw: number; npshr_m: number } | null;
  liquid: {
    name: string | null; sg: number; temp_c: number | null; viscosity_cst: number | null;
    vapor_pressure_bar: number | null; suction_pressure_bar: number | null; npsha_m: number;
  };
  driver: { motor: string | null; motor_power_kw: number | null; drive: string | null };
  options: { item: string; description: string }[];
  bom: PackBomLine[];
  misc: { description: string; quantity: number; unit: string; part_number: string | null; material: string | null }[];
  open_items: string[];
  requirements: Requirement[];
  /** Approved special requests engineering must build to; absent on packs made before them. No price. */
  specials?: { category: string; title: string; details: string | null; note: string | null; lead_time_adder_weeks: number | null }[];
  /** The data sheet format to print with the pack; null = chosen from the certifications */
  data_sheet_format: string | null;
}

export interface OrderPackSnapshot {
  quote: { id: string; number: string; revision: number; customer_name: string | null; customer_ref: string | null; lead_time: string | null; notes: string | null };
  project: { id: string; name: string; certifications: string[] };
  order: { po: string | null; by: string | null; email: string | null; note: string | null; at: string | null };
  pumps: PackPump[];
  /** Where the pumps, when the pack was made, differed from the revision the customer ordered */
  differences: SnapshotChange[];
}

/** Changes that are about price only; engineering builds the pump, not the price. */
const commercial = (c: SnapshotChange) => /^(Unit price|Price|Total|Discount|Price book|Lead time)/.test(c.what) || c.what.startsWith('Price item');

/** How the pumps on the quote differ from the revision that was ordered, leaving prices out. */
export function technicalDifferences(ordered: QuoteSnapshot, now: QuoteSnapshot): SnapshotChange[] {
  return compareSnapshots(ordered, now).filter(c => !commercial(c));
}

const PUMP_FIELDS: [keyof PackPump, string][] = [
  ['quantity', 'Quantity'], ['model_code', 'Model'], ['size', 'Size'], ['num_stages', 'Stages'],
  ['duty_flow_m3h', 'Duty flow'], ['duty_head_m', 'Duty head'], ['impeller_trim_mm', 'Impeller diameter'], ['speed_rpm', 'Speed'],
  ['hydraulic_code', 'Impeller and volute'], ['construction', 'Construction'], ['data_sheet_format', 'Data sheet format'],
];

const pumpName = (p: PackPump) => p.tag || `${p.model_code} ${p.size}`;
// Key order is not kept when the pack is stored (jsonb), so compare with sorted keys
const stable = (v: unknown): unknown => (Array.isArray(v) ? v.map(stable) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, stable((v as Record<string, unknown>)[k])])) : v);
const same = (a: unknown, b: unknown) => JSON.stringify(stable(a)) === JSON.stringify(stable(b));

/**
 * What differs between the frozen pack and the pumps as they are now, in plain words.
 * The pack is not changed by this; the screen shows the list so nothing changes silently.
 */
export function changesSincePack(frozen: PackPump[], now: PackPump[]): { where: string; what: string; before: string | null; after: string | null }[] {
  const out: { where: string; what: string; before: string | null; after: string | null }[] = [];
  const str = (v: unknown) => (v === null || v === undefined ? null : String(v));
  const current = new Map(now.map(p => [p.configuration_id, p]));
  for (const was of frozen) {
    const is = current.get(was.configuration_id);
    const where = pumpName(was);
    if (!is) { out.push({ where, what: 'Pump removed from the quote or deleted', before: `${was.model_code} ${was.size}`, after: null }); continue; }
    for (const [key, what] of PUMP_FIELDS) if (!same(was[key], is[key])) out.push({ where, what, before: str(was[key]), after: str(is[key]) });
    if (!same(was.driver, is.driver)) out.push({ where, what: 'Motor or drive', before: [was.driver.motor, was.driver.drive].filter(Boolean).join(', ') || null, after: [is.driver.motor, is.driver.drive].filter(Boolean).join(', ') || null });
    if (!same(was.liquid, is.liquid)) out.push({ where, what: 'Liquid or suction conditions', before: null, after: null });
    if (!same(was.options, is.options)) out.push({ where, what: 'Seal, coupling, baseplate or lubrication', before: was.options.map(o => o.description).join('; ') || null, after: is.options.map(o => o.description).join('; ') || null });
    const bomKey = (l: PackBomLine) => `${l.line}|${l.description}`;
    const nowLines = new Map(is.bom.map(l => [bomKey(l), l]));
    for (const l of was.bom) {
      const n = nowLines.get(bomKey(l));
      if (!n) { out.push({ where, what: `BOM line removed: ${l.description}`, before: l.part_number ?? l.material, after: null }); continue; }
      nowLines.delete(bomKey(l));
      if (l.material !== n.material) out.push({ where, what: `Material of ${l.description}`, before: l.material, after: n.material });
      if (l.part_number !== n.part_number || l.revision !== n.revision) out.push({ where, what: `Part number of ${l.description}`, before: [l.part_number, l.revision && `rev ${l.revision}`].filter(Boolean).join(' ') || null, after: [n.part_number, n.revision && `rev ${n.revision}`].filter(Boolean).join(' ') || null });
      if (l.quantity !== n.quantity) out.push({ where, what: `Quantity of ${l.description}`, before: str(l.quantity), after: str(n.quantity) });
      if (!same(l.documents, n.documents)) out.push({ where, what: `Drawings of ${l.description}`, before: null, after: null });
    }
    for (const n of nowLines.values()) out.push({ where, what: `BOM line added: ${n.description}`, before: null, after: n.part_number ?? n.material });
    if (was.specials && !same(was.specials, is.specials ?? [])) out.push({ where, what: 'Special requests', before: was.specials.map(x => x.title).join('; ') || null, after: (is.specials ?? []).map(x => x.title).join('; ') || null });
    if (!same(was.misc, is.misc)) out.push({ where, what: 'Miscellaneous items', before: null, after: null });
  }
  return out;
}

// --- Data access -------------------------------------------------------------

/** One pump of the order as it is now, in the shape the pack keeps. */
async function packPump(line: SnapshotLine, project: { certifications: string[]; cmtrLevel: string }): Promise<PackPump> {
  const c = await prisma.pumpConfigurationRecord.findUnique({ where: { id: line.configuration_id } });
  if (!c) throw new ModelPartError(409, `Pump ${line.tag ?? line.model_code} on the quote no longer exists`);
  const bom = await getBom(c.id);
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const flow = Number(c.dutyFlowM3h);
  const water = await getScaledCurveSet(c.pumpSizeId, c.speedRpm ?? undefined, num(c.impellerTrimMm) ?? undefined, c.hydraulicId);
  // On a viscous liquid the rated point is read from the HI 9.6.7 corrected curves,
  // as the selection, the configurator and the data sheet do.
  const viscosity = num(c.fluidViscosityCst);
  const corrected = water && viscosity && viscosity > 0
    ? correctForViscosity(water, { viscosityCst: viscosity, stages: c.numStages || 1, doubleSuction: isDoubleSuctionType(bom.configuration.hi_type_code) })
    : null;
  const curves = corrected ? corrected.curves : water;
  const at = curves ? evaluateCurveSet(curves, flow) : null;
  const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
  const rated = at && Number.isFinite(at.efficiency) && Number.isFinite(at.power)
    ? { efficiency_pct: round(at.efficiency, 1), power_kw: round(at.power * Number(c.fluidSg), 2), npshr_m: round(at.npshr, 2) }
    : null;
  const npsha = Number(c.npshaM);
  return {
    configuration_id: c.id,
    tag: c.tagNumber,
    service: c.service,
    quantity: line.quantity,
    model_code: bom.configuration.model_code,
    size: bom.configuration.size,
    hi_type_code: bom.configuration.hi_type_code,
    model_revision: line.model_revision ?? null,
    num_stages: c.numStages,
    duty_flow_m3h: flow,
    duty_head_m: Number(c.dutyHeadM),
    impeller_trim_mm: num(c.impellerTrimMm),
    speed_rpm: line.speed_rpm,
    hydraulic_code: bom.configuration.hydraulic_code,
    construction: bom.configuration.construction,
    rated,
    liquid: {
      name: c.fluidName, sg: Number(c.fluidSg), temp_c: num(c.fluidTempC), viscosity_cst: num(c.fluidViscosityCst),
      vapor_pressure_bar: num(c.vaporPressureBar), suction_pressure_bar: num(c.suctionPressureBar), npsha_m: npsha,
    },
    driver: { motor: line.motor, motor_power_kw: line.motor_power_kw, drive: line.drive ?? null },
    options: [
      ...bom.accessories.filter(a => a.item !== 'Motor' && a.item !== 'Variable speed drive').map(a => ({ item: a.item, description: a.description })),
      ...(c.lubricationType ? [{ item: 'Lubrication', description: c.lubricationType }] : []),
    ],
    bom: bom.lines.map(l => ({
      line: l.line,
      description: l.description,
      quantity: l.quantity,
      material: l.material_code ? `${l.material_code}${l.material_name ? ` · ${l.material_name}` : ''}` : null,
      part_number: l.part_number,
      pattern_number: l.pattern_number,
      revision: l.revision,
      spare_class: l.spare_class,
      documents: (l.documents ?? []).map(d => ({ kind: d.kind, title: d.title, number: d.number, revision: d.revision, url: d.url })),
    })),
    // Bought-out items without unit price or cost: the pack is for building, not pricing
    misc: bom.misc.map(m => ({ description: m.description, quantity: Number(m.quantity), unit: m.unit, part_number: m.part_number, material: m.material })),
    open_items: bom.open_items,
    requirements: testRequirements({ certifications: project.certifications, cmtr_level: project.cmtrLevel, npsha_m: npsha, npshr_m: rated?.npshr_m ?? null }),
    data_sheet_format: c.dataSheetFormat,
    specials: (await prisma.specialRequest.findMany({ where: { configurationId: c.id, status: 'approved' }, orderBy: { createdAt: 'asc' } }))
      .map(r => ({ category: r.category, title: r.title, details: r.details, note: r.decisionNote, lead_time_adder_weeks: r.leadTimeAdderWeeks })),
  };
}

async function loadQuote(id: string) {
  const quote = UUID.test(id)
    ? await prisma.quote.findUnique({ where: { id }, include: { project: true, revisions: { orderBy: { revision: 'asc' } }, orderPack: true } })
    : null;
  if (!quote) throw new ModelPartError(404, 'Quote not found');
  return quote;
}

const certsOf = (project: { certifications: unknown }) => (Array.isArray(project.certifications) ? (project.certifications as string[]) : []);

/** The pumps of the ordered revision as they are now. */
async function currentPumps(ordered: QuoteSnapshot, project: { certifications: unknown; cmtrLevel: string }) {
  const pumps: PackPump[] = [];
  for (const line of ordered.lines) pumps.push(await packPump(line, { certifications: certsOf(project), cmtrLevel: project.cmtrLevel }));
  return pumps;
}

/**
 * Make the order pack of a won quote from the revision that was ordered: the one
 * accepted on the customer link, else the latest issued. One pack per quote.
 */
export async function createOrderPack(quoteId: string, input: Record<string, unknown> | null | undefined, createdBy: string | null, source: 'link' | 'manual' = 'manual') {
  const quote = await loadQuote(quoteId);
  if (quote.orderPack) throw new ModelPartError(409, `This quote already has order pack ${quote.orderPack.number}`);
  if (quote.status !== 'won') throw new ModelPartError(409, 'Mark the quote won first. The order pack is made when the customer orders.');
  const rev = quote.revisions.find(r => quote.acceptedAt !== null && r.revision === quote.acceptedRevision) ?? quote.revisions[quote.revisions.length - 1];
  if (!rev) throw new ModelPartError(409, 'Issue the quote first. The order pack is built from the revision the customer ordered.');
  const po = input?.po_number;
  if (po !== undefined && po !== null && (typeof po !== 'string' || po.trim().length > 50)) throw new ModelPartError(400, 'Purchase order number must be text of at most 50 characters');
  const ordered = rev.snapshot as unknown as QuoteSnapshot;
  const pumps = await currentPumps(ordered, quote.project);
  const now = await liveQuoteSnapshot(quote.id);
  const snapshot: OrderPackSnapshot = {
    quote: {
      id: quote.id, number: quote.number, revision: rev.revision, customer_name: ordered.quote.customer_name, customer_ref: ordered.quote.customer_ref,
      lead_time: printedLeadTime(ordered), notes: ordered.quote.notes,
    },
    project: { id: quote.project.id, name: quote.project.name, certifications: certsOf(quote.project) },
    order: {
      po: (typeof po === 'string' && po.trim()) || quote.acceptedPo, by: quote.acceptedBy, email: quote.acceptedEmail, note: quote.acceptedNote,
      at: quote.acceptedAt?.toISOString() ?? null,
    },
    pumps,
    differences: technicalDifferences(ordered, now),
  };
  try {
    const pack = await prisma.orderPack.create({
      data: {
        quoteId: quote.id, number: orderNumber(quote.number), quoteRevision: rev.revision, customerPo: snapshot.order.po,
        orderedBy: quote.acceptedBy, source, createdBy, snapshot: snapshot as unknown as object,
      },
    });
    return pack.id;
  } catch (err) {
    // Made at the same moment by someone else
    if ((err as { code?: string }).code === 'P2002') throw new ModelPartError(409, 'This quote already has an order pack');
    throw err;
  }
}

export async function listOrderPacks() {
  const rows = await prisma.orderPack.findMany({ orderBy: { createdAt: 'desc' }, include: { quote: { select: { number: true, customerName: true, project: { select: { name: true } } } } } });
  return {
    orders: rows.map(r => ({
      id: r.id, number: r.number, quote_id: r.quoteId, quote_number: r.quote.number, quote_revision: r.quoteRevision,
      customer_name: r.quote.customerName, project_name: r.quote.project.name, customer_po: r.customerPo, created_at: r.createdAt,
      pumps: (r.snapshot as unknown as OrderPackSnapshot).pumps.length,
    })),
  };
}

/** The frozen pack and what has changed on the pumps since it was made. */
export async function getOrderPack(id: string) {
  const pack = UUID.test(id) ? await prisma.orderPack.findUnique({ where: { id }, include: { quote: { include: { project: true } } } }) : null;
  if (!pack) throw new ModelPartError(404, 'Order pack not found');
  const snap = pack.snapshot as unknown as OrderPackSnapshot;
  // Packs made before the worked-out lead time was kept: read it from the revision that was ordered
  if (!snap.quote.lead_time) {
    const rev = await prisma.quoteRevision.findUnique({ where: { quoteId_revision: { quoteId: pack.quoteId, revision: pack.quoteRevision } } });
    if (rev) snap.quote.lead_time = printedLeadTime(rev.snapshot as unknown as QuoteSnapshot);
  }
  // Pumps deleted since are reported as removed instead of failing the page
  const now: PackPump[] = [];
  for (const p of snap.pumps) {
    try {
      now.push(await packPump({ configuration_id: p.configuration_id, quantity: p.quantity, speed_rpm: p.speed_rpm, motor: p.driver.motor, motor_power_kw: p.driver.motor_power_kw, drive: p.driver.drive, model_revision: p.model_revision ?? undefined } as SnapshotLine, { certifications: certsOf(pack.quote.project), cmtrLevel: pack.quote.project.cmtrLevel }));
    } catch (err) {
      if (!(err instanceof ModelPartError)) throw err;
    }
  }
  // Motor, drive, speed and quantity come from the ordered revision, so compare those against the live quote instead
  const live = await liveQuoteSnapshot(pack.quoteId);
  const liveLines = new Map(live.lines.map(l => [l.configuration_id, l]));
  for (const p of now) {
    const l = liveLines.get(p.configuration_id);
    if (l) { p.driver = { motor: l.motor, motor_power_kw: l.motor_power_kw, drive: l.drive ?? null }; p.speed_rpm = l.speed_rpm; p.quantity = l.quantity; }
  }
  return {
    id: pack.id, number: pack.number, quote_revision: pack.quoteRevision, customer_po: pack.customerPo, ordered_by: pack.orderedBy,
    source: pack.source, created_by: pack.createdBy, created_at: pack.createdAt, notes: pack.notes,
    snapshot: snap,
    changes_since: changesSincePack(snap.pumps, now),
  };
}

/** Engineering's notes are the only part of a pack that changes after it is made. */
export async function updateOrderPack(id: string, input: Record<string, unknown> | null | undefined) {
  const pack = UUID.test(id) ? await prisma.orderPack.findUnique({ where: { id } }) : null;
  if (!pack) throw new ModelPartError(404, 'Order pack not found');
  const notes = input?.notes;
  if (notes !== undefined && notes !== null && (typeof notes !== 'string' || notes.length > 4000)) throw new ModelPartError(400, 'Notes must be text of at most 4000 characters');
  if (notes !== undefined) await prisma.orderPack.update({ where: { id: pack.id }, data: { notes: typeof notes === 'string' ? notes.trim() || null : null } });
}
