// Duplicate a job — copy a project (or one pump) as the starting point for a similar one.
//
// A copied project gets every pump with its duty point, selection, trim and speed, motor,
// drive, baseplate, seal, materials, properties, lubrication, miscellaneous BOM items,
// system, liquid details and life cycle inputs. Its quotes can come along as new drafts:
// customer, terms, discount and pump quantities only. Issued revisions, customer links,
// acceptance and discount approval never copy, so the new job starts clean.
//
// The pure functions at the top hold the rules; the functions below load and save.

import { Prisma, PrismaClient } from '@prisma/client';
import { ModelPartError } from './modelParts.js';
import { nextQuoteNumber } from './quotes.js';

const prisma = new PrismaClient();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// --- Pure rules --------------------------------------------------------------

const PROJECT_NAME_MAX = 200;
const TAG_MAX = 50;

/** The name of the copy: the one typed, else "Copy of <name>", within the column. */
export function copyProjectName(sourceName: string, typed?: unknown): string {
  if (typed !== undefined && typed !== null) {
    if (typeof typed !== 'string') throw new ModelPartError(400, 'name must be text');
    const t = typed.trim();
    if (t.length > PROJECT_NAME_MAX) throw new ModelPartError(400, `name must be at most ${PROJECT_NAME_MAX} characters`);
    if (t) return t;
  }
  return `Copy of ${sourceName}`.slice(0, PROJECT_NAME_MAX);
}

/** A pump copied within its own project is marked so two pumps do not silently share a tag. */
export function copyTagNumber(tag: string | null): string | null {
  return tag ? `${tag.slice(0, TAG_MAX - 7)} (copy)` : null;
}

export interface QuoteSource {
  customerName: string | null;
  customerRef: string | null;
  discountPct: Prisma.Decimal | number;
  validityDays: number;
  leadTime: string | null;
  notes: string | null;
}

/** What a quote brings to the new job: a draft with the same customer and terms, nothing issued, approved or accepted. */
export function draftQuoteFields(q: QuoteSource) {
  return {
    customerName: q.customerName,
    customerRef: q.customerRef,
    discountPct: q.discountPct,
    validityDays: q.validityDays,
    leadTime: q.leadTime,
    notes: q.notes,
    status: 'draft' as const,
  };
}

/** Quote numbers for n copies, after the numbers already in use. */
export function nextQuoteNumbers(existing: string[], n: number): string[] {
  const used = [...existing];
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const next = nextQuoteNumber(used);
    used.push(next);
    out.push(next);
  }
  return out;
}

// --- Data access -------------------------------------------------------------

type Tx = Prisma.TransactionClient;

/** Copy one pump with everything chosen on it into a project; returns the new id. */
export async function copyConfiguration(tx: Tx, sourceId: string, projectId: string, tagNumber: string | null): Promise<string> {
  const source = await tx.pumpConfigurationRecord.findUnique({
    where: { id: sourceId },
    include: { materialSelections: true, propertyValues: true, bearingLubrication: true, miscItems: true, specialRequests: true },
  });
  if (!source) throw new ModelPartError(404, 'Configuration not found');
  const {
    id: _id, createdAt: _createdAt, updatedAt: _updatedAt, projectId: _projectId,
    materialSelections, propertyValues, bearingLubrication, miscItems, specialRequests, ...fields
  } = source;

  const created = await tx.pumpConfigurationRecord.create({
    data: {
      ...fields,
      projectId,
      tagNumber,
      validationMessages: fields.validationMessages ?? [],
      excludedMiscItemIds: fields.excludedMiscItemIds ?? [],
      lccInputs: fields.lccInputs ?? Prisma.DbNull,
      systemCurve: fields.systemCurve ?? Prisma.DbNull,
    },
  });
  if (materialSelections.length > 0) {
    await tx.componentMaterialSelectionRecord.createMany({
      data: materialSelections.map(({ id: _msId, configurationId: _cfg, validationMessages, ...ms }) => ({
        ...ms, validationMessages: validationMessages ?? [], configurationId: created.id,
      })),
    });
  }
  if (propertyValues.length > 0) {
    await tx.componentPropertyValue.createMany({
      data: propertyValues.map(({ id: _pvId, configurationId: _cfg, createdAt: _c, ...pv }) => ({
        ...pv, configurationId: created.id,
      })),
    });
  }
  if (miscItems.length > 0) {
    await tx.miscItem.createMany({
      data: miscItems.map(({ id: _miId, configurationId: _cfg, createdAt: _c, updatedAt: _u, ...mi }) => ({
        ...mi, configurationId: created.id,
      })),
    });
  }
  if (bearingLubrication.length > 0) {
    await tx.configurationBearingLubrication.createMany({
      data: bearingLubrication.map(({ id: _blId, configurationId: _cfg, ...bl }) => ({
        ...bl, configurationId: created.id,
      })),
    });
  }
  // Special requests come along as they stand, so the copy prices the same; rejected ones stay behind
  const keep = specialRequests.filter(r => r.status !== 'rejected');
  if (keep.length > 0) {
    await tx.specialRequest.createMany({
      data: keep.map(({ id: _srId, configurationId: _cfg, createdAt: _c, updatedAt: _u, ...sr }) => ({ ...sr, configurationId: created.id })),
    });
  }
  return created.id;
}

/** Copy a pump next to itself in the same project. */
export async function duplicatePump(id: unknown): Promise<string> {
  if (typeof id !== 'string' || !UUID.test(id)) throw new ModelPartError(400, 'Invalid configuration ID');
  return prisma.$transaction(async tx => {
    const source = await tx.pumpConfigurationRecord.findUnique({ where: { id }, select: { projectId: true, tagNumber: true } });
    if (!source) throw new ModelPartError(404, 'Configuration not found');
    return copyConfiguration(tx, id, source.projectId, copyTagNumber(source.tagNumber));
  });
}

export interface DuplicateJobResult {
  id: string;
  pumps: number;
  quotes: number;
}

/** Copy a project, its pumps and (unless told not to) its quotes as new drafts. */
export async function duplicateProject(id: unknown, input?: Record<string, unknown> | null): Promise<DuplicateJobResult> {
  if (typeof id !== 'string' || !UUID.test(id)) throw new ModelPartError(400, 'Invalid project ID');
  const withQuotes = input?.include_quotes !== false;
  const source = await prisma.project.findUnique({
    where: { id },
    include: {
      configurations: { select: { id: true, tagNumber: true }, orderBy: { createdAt: 'asc' } },
      quotes: { include: { lines: { orderBy: { sortOrder: 'asc' } } }, orderBy: { createdAt: 'asc' } },
    },
  });
  if (!source) throw new ModelPartError(404, 'Project not found');
  const name = copyProjectName(source.name, input?.name);
  const quotes = withQuotes ? source.quotes : [];

  // Two copies made at the same moment could take the same quote number; the second retries
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(async tx => {
        const project = await tx.project.create({
          data: {
            name,
            description: source.description,
            certifications: source.certifications ?? [],
            cmtrLevel: source.cmtrLevel,
            api610MaterialClass: source.api610MaterialClass,
            defaultUnits: source.defaultUnits,
          },
        });
        // Keep the order of the pumps: each copy is created a moment after the one before
        const newIds = new Map<string, string>();
        for (const c of source.configurations) {
          newIds.set(c.id, await copyConfiguration(tx, c.id, project.id, c.tagNumber));
        }
        if (quotes.length > 0) {
          const existing = await tx.quote.findMany({ select: { number: true } });
          const numbers = nextQuoteNumbers(existing.map(q => q.number), quotes.length);
          for (const [i, q] of quotes.entries()) {
            await tx.quote.create({
              data: {
                projectId: project.id,
                number: numbers[i],
                ...draftQuoteFields(q),
                lines: {
                  create: q.lines
                    .filter(l => newIds.has(l.configurationId))
                    .map(l => ({ configurationId: newIds.get(l.configurationId)!, quantity: l.quantity, sortOrder: l.sortOrder })),
                },
              },
            });
          }
        }
        return { id: project.id, pumps: newIds.size, quotes: quotes.length };
      }, { timeout: 30_000 });
    } catch (err) {
      if (attempt >= 3 || (err as { code?: string }).code !== 'P2002') throw err;
    }
  }
}
