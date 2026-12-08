// Shared parts — one part used by several pump models. The model that first numbered
// the part owns it; other models' parts point at it (Part.sharedPartId). The owning
// part supplies the part number, pattern number, revision and price everywhere, so an
// edit made from any model shows on all of them.
//
// The pure functions at the top hold the rules; the functions below load and save.

import { PrismaClient } from '@prisma/client';
import { ModelPartError } from './modelParts.js';
import { documentsFor } from './documentLinks.js';

const prisma = new PrismaClient();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// --- Pure rules --------------------------------------------------------------

export interface PartNumbers {
  id: string;
  generatedNumber: string;
  externalNumber: string | null;
  patternNumber: string | null;
  revision: string;
}

/** The numbers a part shows: its owner's when it uses a shared part, else its own. */
export function effectiveNumbers(part: PartNumbers, owner: PartNumbers | null | undefined) {
  const src = owner ?? part;
  return {
    part_number: src.externalNumber ?? src.generatedNumber,
    generated_number: src.generatedNumber,
    external_number: src.externalNumber,
    pattern_number: src.patternNumber,
    revision: src.revision,
    /** The id prices and "where used" hang on. */
    owner_part_id: src.id,
    shared: !!owner,
  };
}

/** Why `part` cannot start using `target`, or null when it can. */
export function shareProblem(
  part: { id: string; materialId: string },
  target: { id: string; materialId: string; sharedPartId: string | null } | null | undefined
): string | null {
  if (!target) return 'The part to share was not found';
  if (target.id === part.id) return 'A part cannot be shared with itself';
  if (target.sharedPartId === part.id) return 'That part already uses this one';
  if (target.materialId !== part.materialId) return 'A shared part must be the same material';
  return null;
}

// --- Data access -------------------------------------------------------------

async function loadPart(partId: string) {
  const part = UUID.test(partId)
    ? await prisma.part.findUnique({ where: { id: partId }, include: { modelPart: true } })
    : null;
  if (!part) throw new ModelPartError(404, `Part not found: ${partId}`);
  return part;
}

/** Make `partId` use the part `targetPartId` owns. Returns the model to refresh. */
export async function sharePart(partId: string, targetPartId: unknown): Promise<string> {
  const part = await loadPart(partId);
  if (typeof targetPartId !== 'string' || !UUID.test(targetPartId)) throw new ModelPartError(400, 'part_id must be a valid id');
  let target = await prisma.part.findUnique({ where: { id: targetPartId } });
  // Picking a part that itself uses a shared part means using its owner
  if (target?.sharedPartId && target.sharedPartId !== part.id) {
    target = await prisma.part.findUnique({ where: { id: target.sharedPartId } });
  }
  const problem = shareProblem(part, target);
  if (problem) throw new ModelPartError(target ? 400 : 404, problem);

  await prisma.$transaction([
    // Parts that used this one follow it to the new owner, so there is never a chain
    prisma.part.updateMany({ where: { sharedPartId: part.id }, data: { sharedPartId: target!.id } }),
    prisma.part.update({ where: { id: part.id }, data: { sharedPartId: target!.id } }),
  ]);
  return part.modelPart.modelId;
}

/** Stop using a shared part. The numbers in use are copied so nothing changes on the BOM. */
export async function unsharePart(partId: string): Promise<string> {
  const part = await loadPart(partId);
  if (!part.sharedPartId) return part.modelPart.modelId;
  const owner = await prisma.part.findUnique({ where: { id: part.sharedPartId } });
  await prisma.part.update({
    where: { id: part.id },
    data: {
      sharedPartId: null,
      // Keep showing the same number: the owner's number becomes this part's own number
      externalNumber: owner ? owner.externalNumber ?? owner.generatedNumber : part.externalNumber,
      patternNumber: owner?.patternNumber ?? part.patternNumber,
      revision: owner?.revision ?? part.revision,
    },
  });
  return part.modelPart.modelId;
}

const WHERE_USED_INCLUDE = {
  material: true,
  modelPart: { include: { model: { include: { family: true } }, componentDef: true } },
} as const;

/** Every model that uses a part: the owner first, then the models sharing it. */
export async function whereUsed(partId: string) {
  const part = await loadPart(partId);
  const ownerId = part.sharedPartId ?? part.id;
  const rows = await prisma.part.findMany({
    where: { OR: [{ id: ownerId }, { sharedPartId: ownerId }] },
    include: WHERE_USED_INCLUDE,
  });
  const owner = rows.find(r => r.id === ownerId);
  if (!owner) throw new ModelPartError(404, 'Part not found');
  return {
    part: {
      id: owner.id,
      ...effectiveNumbers(owner, null),
      material_code: owner.material.materialCode,
    },
    documents: (await documentsFor('part', [owner.id])).get(owner.id) ?? [],
    used_by: rows
      .sort((a, b) => Number(b.id === ownerId) - Number(a.id === ownerId) || a.modelPart.model.modelCode.localeCompare(b.modelPart.model.modelCode))
      .map(r => ({
        part_id: r.id,
        model_id: r.modelPart.modelId,
        model_code: r.modelPart.model.modelCode,
        hi_type_code: r.modelPart.model.family.hiTypeCode,
        part_type: r.modelPart.componentDef.displayName,
        owner: r.id === ownerId,
      })),
  };
}

/** Find owning parts by part number or pattern number, to share with another model. */
export async function searchParts(q: unknown, opts: { materialId?: unknown; excludeModelId?: unknown }) {
  const term = typeof q === 'string' ? q.trim() : '';
  if (term.length < 2) return { parts: [] };
  const materialId = typeof opts.materialId === 'string' && UUID.test(opts.materialId) ? opts.materialId : undefined;
  const excludeModelId = typeof opts.excludeModelId === 'string' && UUID.test(opts.excludeModelId) ? opts.excludeModelId : undefined;
  const rows = await prisma.part.findMany({
    where: {
      sharedPartId: null,
      ...(materialId ? { materialId } : {}),
      ...(excludeModelId ? { modelPart: { modelId: { not: excludeModelId } } } : {}),
      OR: [
        { generatedNumber: { contains: term, mode: 'insensitive' } },
        { externalNumber: { contains: term, mode: 'insensitive' } },
        { patternNumber: { contains: term, mode: 'insensitive' } },
      ],
    },
    include: { ...WHERE_USED_INCLUDE, _count: { select: { usedBy: true } } },
    orderBy: { generatedNumber: 'asc' },
    take: 20,
  });
  return {
    parts: rows.map(r => ({
      part_id: r.id,
      ...effectiveNumbers(r, null),
      material_id: r.materialId,
      material_code: r.material.materialCode,
      model_code: r.modelPart.model.modelCode,
      part_type: r.modelPart.componentDef.displayName,
      used_by_models: r._count.usedBy + 1,
    })),
  };
}
