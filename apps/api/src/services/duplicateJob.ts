// Duplicate a job — copy a project (or one pump) as the starting point for a similar one.
//
// A copy gets everything that defines a pump: duty point, selection, trim and speed, motor,
// drive, baseplate, seal, materials, properties, lubrication, miscellaneous BOM items,
// system, liquid details and life cycle inputs. Every row is its own, so changing the copy
// never touches the original.
//
// What was agreed or judged about the original stays with it: quotes and everything on them,
// engineering's answers to special requests (they come along to be reviewed again), shop
// tests, and the validation result, which is worked out afresh for the copy.
//
// The pure functions at the top hold the rules; the functions below load and save.

import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { ModelPartError } from './modelParts.js';
import { checkConfiguration } from './readiness.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// --- Pure rules --------------------------------------------------------------

const PROJECT_NAME_MAX = 200;
const TAG_MAX = 50;

/**
 * "<name> (copy)", or "(copy 2)", "(copy 3)" when that is taken. A copy of a copy counts
 * on from it instead of repeating the word. Fits the column by shortening the name.
 */
export function copyName(name: string, taken: string[], max: number): string {
  const base = name.replace(/ \(copy(?: \d+)?\)$/, '');
  const used = new Set(taken);
  for (let n = 1; ; n++) {
    const mark = n === 1 ? ' (copy)' : ` (copy ${n})`;
    const candidate = base.slice(0, max - mark.length).trimEnd() + mark;
    if (!used.has(candidate)) return candidate;
  }
}

/** The name of a copied project: the one typed, else the original's with "(copy)". */
export function copyProjectName(sourceName: string, taken: string[], typed?: unknown): string {
  if (typed !== undefined && typed !== null) {
    if (typeof typed !== 'string') throw new ModelPartError(400, 'name must be text');
    const t = typed.trim();
    if (t.length > PROJECT_NAME_MAX) throw new ModelPartError(400, `name must be at most ${PROJECT_NAME_MAX} characters`);
    if (t) return t;
  }
  return copyName(sourceName, taken, PROJECT_NAME_MAX);
}

/**
 * A special request on the copy asks the same, but waits for engineering again: an approval
 * and its price were given for the original's duty. A rejected request is not asked again.
 */
export function copyRequest(r: { category: string; title: string; details: string | null; status: string }, requestedBy: string | null) {
  if (r.status === 'rejected') return null;
  return { category: r.category, title: r.title, details: r.details, status: 'pending', requestedBy };
}

// --- Data access -------------------------------------------------------------

type Tx = Prisma.TransactionClient;

/** Copy one pump with everything chosen on it into a project; returns the new id. */
export async function copyConfiguration(tx: Tx, sourceId: string, projectId: string, tagNumber: string | null, by: string | null): Promise<string> {
  const source = await tx.pumpConfigurationRecord.findUnique({
    where: { id: sourceId },
    include: { materialSelections: true, propertyValues: true, bearingLubrication: true, miscItems: true, specialRequests: { orderBy: { createdAt: 'asc' } } },
  });
  if (!source) throw new ModelPartError(404, 'Configuration not found');
  const {
    id: _id, createdAt: _createdAt, updatedAt: _updatedAt, projectId: _projectId,
    validationStatus: _status, validationMessages: _messages,
    materialSelections, propertyValues, bearingLubrication, miscItems, specialRequests, ...fields
  } = source;

  const created = await tx.pumpConfigurationRecord.create({
    data: {
      ...fields,
      projectId,
      tagNumber,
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
  const requests = specialRequests.map(r => copyRequest(r, by)).filter(r => r !== null);
  if (requests.length > 0) {
    await tx.specialRequest.createMany({ data: requests.map(r => ({ ...r, configurationId: created.id })) });
  }
  return created.id;
}

/** Work out the validation of the copies. A copy whose check fails to run stays "pending" and is checked when it is opened. */
async function checkCopies(ids: string[]) {
  for (const id of ids) {
    try { await checkConfiguration(id); } catch (err) { console.error(`The copied pump ${id} was not checked:`, err); }
  }
}

/** Copy a pump next to itself in the same project. `by` is the signed-in person. */
export async function duplicatePump(id: unknown, by: string | null = null): Promise<string> {
  if (typeof id !== 'string' || !UUID.test(id)) throw new ModelPartError(400, 'Invalid configuration ID');
  const copy = await prisma.$transaction(async tx => {
    const source = await tx.pumpConfigurationRecord.findUnique({
      where: { id }, select: { projectId: true, tagNumber: true, pumpSize: { select: { model: { select: { modelCode: true } } } } },
    });
    if (!source) throw new ModelPartError(404, 'Configuration not found');
    const others = await tx.pumpConfigurationRecord.findMany({ where: { projectId: source.projectId }, select: { tagNumber: true } });
    // A pump without a tag shows under its model code, so its copy is named after that
    const tag = copyName(source.tagNumber || source.pumpSize.model.modelCode, others.flatMap(o => o.tagNumber ?? []), TAG_MAX);
    return copyConfiguration(tx, id, source.projectId, tag, by);
  });
  await checkCopies([copy]);
  return copy;
}

/** Copy a project and its pumps into a new project. Quotes stay with the original. */
export async function duplicateProject(id: unknown, input?: Record<string, unknown> | null, by: string | null = null): Promise<{ id: string; pumps: number }> {
  if (typeof id !== 'string' || !UUID.test(id)) throw new ModelPartError(400, 'Invalid project ID');
  const copy = await prisma.$transaction(async tx => {
    const source = await tx.project.findUnique({
      where: { id },
      include: { configurations: { select: { id: true, tagNumber: true }, orderBy: { createdAt: 'asc' } } },
    });
    if (!source) throw new ModelPartError(404, 'Project not found');
    const names = await tx.project.findMany({ select: { name: true } });
    const project = await tx.project.create({
      data: {
        name: copyProjectName(source.name, names.map(p => p.name), input?.name),
        description: source.description,
        certifications: source.certifications ?? [],
        cmtrLevel: source.cmtrLevel,
        api610MaterialClass: source.api610MaterialClass,
        defaultUnits: source.defaultUnits,
      },
    });
    // Keep the order of the pumps: each copy is created a moment after the one before
    const pumps: string[] = [];
    for (const c of source.configurations) pumps.push(await copyConfiguration(tx, c.id, project.id, c.tagNumber, by));
    return { id: project.id, pumps };
  }, { timeout: 30_000 });
  await checkCopies(copy.pumps);
  return { id: copy.id, pumps: copy.pumps.length };
}
