// Construction presets — named sets of materials for a pump model ("Bronze fitted",
// "All 316SS"). Applying one to a configured pump sets the material of every part the
// preset covers in one step; the user can still change single parts afterwards.
//
// The pure functions at the top hold the rules; the functions below load and save.

import { PrismaClient } from '@prisma/client';
import { ModelPartError, getPartsList } from './modelParts.js';
import { parseHydraulicCode } from './hydraulics.js';

const prisma = new PrismaClient();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// --- Pure rules --------------------------------------------------------------

export interface PresetEntry {
  model_part_id: string;
  material_id: string;
}

export interface PresetPart {
  id: string;
  display_name: string;
  usage: string;
  /** Ids of the materials allowed for this part on the model. */
  allowed: string[];
}

/**
 * Check the materials of a preset against the model's parts list. Returns an error
 * message, or the entries to store (one per part, in input order).
 */
export function checkPresetMaterials(
  input: unknown,
  parts: PresetPart[]
): { error: string } | { entries: PresetEntry[] } {
  if (!Array.isArray(input)) return { error: 'materials must be a list of { model_part_id, material_id }' };
  const byId = new Map(parts.map(p => [p.id, p]));
  const seen = new Set<string>();
  const entries: PresetEntry[] = [];
  for (const row of input) {
    const partId = row?.model_part_id;
    const materialId = row?.material_id;
    if (typeof partId !== 'string' || typeof materialId !== 'string') {
      return { error: 'Each material needs a model_part_id and a material_id' };
    }
    const part = byId.get(partId);
    if (!part) return { error: 'A part in this construction is not on the model\'s parts list' };
    if (seen.has(partId)) return { error: `${part.display_name} is listed twice` };
    if (part.usage === 'not_used') return { error: `${part.display_name} is not used on this model` };
    if (!part.allowed.includes(materialId)) {
      return { error: `That material is not allowed for ${part.display_name} on this model` };
    }
    seen.add(partId);
    entries.push({ model_part_id: partId, material_id: materialId });
  }
  return { entries };
}

/**
 * Whether a pump's material selections still match the preset applied to it.
 * Parts the preset does not cover are ignored.
 */
export function presetState(
  preset: Array<{ component_key: string; material_id: string }>,
  selections: Array<{ component_key: string; material_id: string }>
): { state: 'as_applied' | 'modified'; changed: string[] } {
  const chosen = new Map(selections.map(s => [s.component_key, s.material_id]));
  const changed = preset
    .filter(p => chosen.has(p.component_key) && chosen.get(p.component_key) !== p.material_id)
    .map(p => p.component_key);
  return { state: changed.length === 0 ? 'as_applied' : 'modified', changed };
}

/** Which preset is the default: the current one if it still exists, else the first by code. */
export function choosePresetDefault(presets: Array<{ id: string; code: string; isDefault: boolean }>): string | null {
  const current = presets.find(p => p.isDefault);
  if (current) return current.id;
  return [...presets].sort((a, b) => a.code.localeCompare(b.code))[0]?.id ?? null;
}

// --- Data access -------------------------------------------------------------

async function presetParts(modelId: string): Promise<PresetPart[]> {
  const list = await getPartsList(modelId);
  if (!list.built) {
    throw new ModelPartError(409, 'Build the parts list for this model before adding constructions');
  }
  return list.parts.map(p => ({
    id: p.id,
    display_name: p.display_name,
    usage: p.usage,
    allowed: p.materials.map(m => m.material_id),
  }));
}

/** The constructions of a model, each with the material it sets per part. */
export async function getConstructions(modelId: string) {
  const model = await prisma.pumpModel.findUnique({ where: { id: modelId }, include: { family: true } });
  if (!model) throw new ModelPartError(404, `Pump model not found: ${modelId}`);
  const rows = await prisma.modelConstruction.findMany({
    where: { modelId },
    include: {
      materials: { include: { material: true, modelPart: { include: { componentDef: true } } } },
      _count: { select: { configurations: true } },
    },
    orderBy: { code: 'asc' },
  });
  return {
    model: { id: model.id, model_code: model.modelCode, hi_type_code: model.family.hiTypeCode },
    constructions: rows.map(c => ({
      id: c.id,
      code: c.code,
      name: c.name,
      description: c.description,
      is_default: c.isDefault,
      configurations: c._count.configurations,
      materials: c.materials
        .sort((a, b) => a.modelPart.componentDef.displayOrder - b.modelPart.componentDef.displayOrder)
        .map(m => ({
          model_part_id: m.modelPartId,
          component_key: m.modelPart.componentDef.componentKey,
          display_name: m.modelPart.componentDef.displayName,
          material_id: m.materialId,
          material_code: m.material.materialCode,
          common_name: m.material.commonName,
        })),
    })),
  };
}

async function settleDefault(modelId: string, prefer?: string) {
  const all = await prisma.modelConstruction.findMany({ where: { modelId } });
  const chosen = (prefer && all.some(c => c.id === prefer)) ? prefer : choosePresetDefault(all);
  await prisma.$transaction([
    prisma.modelConstruction.updateMany({ where: { modelId, NOT: { id: chosen ?? '' } }, data: { isDefault: false } }),
    ...(chosen ? [prisma.modelConstruction.update({ where: { id: chosen }, data: { isDefault: true } })] : []),
  ]);
}

export interface ConstructionInput {
  code?: unknown;
  name?: unknown;
  description?: unknown;
  is_default?: unknown;
  materials?: unknown;
}

function parseName(v: unknown): string {
  if (typeof v !== 'string' || !v.trim() || v.trim().length > 100) {
    throw new ModelPartError(400, 'name is required, at most 100 characters');
  }
  return v.trim();
}

function parseCode(v: unknown): string {
  const parsed = parseHydraulicCode(v);
  if ('error' in parsed) throw new ModelPartError(400, parsed.error);
  return parsed.code;
}

function parseDescription(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'string' || v.length > 2000) throw new ModelPartError(400, 'description must be text of at most 2000 characters');
  return v.trim() || null;
}

async function assertCodeFree(modelId: string, code: string, exceptId?: string) {
  const clash = await prisma.modelConstruction.findFirst({ where: { modelId, code, NOT: exceptId ? { id: exceptId } : undefined } });
  if (clash) throw new ModelPartError(409, `Code ${code} is already used on this model`);
}

export async function createConstruction(modelId: string, input: ConstructionInput) {
  const parts = await presetParts(modelId);
  const code = parseCode(input.code);
  const name = parseName(input.name);
  await assertCodeFree(modelId, code);
  const checked = checkPresetMaterials(input.materials ?? [], parts);
  if ('error' in checked) throw new ModelPartError(400, checked.error);

  const created = await prisma.modelConstruction.create({
    data: {
      modelId,
      code,
      name,
      description: parseDescription(input.description),
      materials: { create: checked.entries.map(e => ({ modelPartId: e.model_part_id, materialId: e.material_id })) },
    },
  });
  await settleDefault(modelId, input.is_default === true ? created.id : undefined);
  return created.id;
}

export async function updateConstruction(modelId: string, constructionId: string, input: ConstructionInput) {
  const existing = UUID.test(constructionId)
    ? await prisma.modelConstruction.findUnique({ where: { id: constructionId } })
    : null;
  if (!existing || existing.modelId !== modelId) throw new ModelPartError(404, 'Construction not found on this model');

  const data: { code?: string; name?: string; description?: string | null } = {};
  if (input.code !== undefined) {
    data.code = parseCode(input.code);
    await assertCodeFree(modelId, data.code, constructionId);
  }
  if (input.name !== undefined) data.name = parseName(input.name);
  if (input.description !== undefined) data.description = parseDescription(input.description);

  let entries: PresetEntry[] | null = null;
  if (input.materials !== undefined) {
    const checked = checkPresetMaterials(input.materials, await presetParts(modelId));
    if ('error' in checked) throw new ModelPartError(400, checked.error);
    entries = checked.entries;
  }

  await prisma.$transaction(async tx => {
    await tx.modelConstruction.update({ where: { id: constructionId }, data });
    if (entries) {
      await tx.modelConstructionMaterial.deleteMany({ where: { constructionId } });
      await tx.modelConstructionMaterial.createMany({
        data: entries.map(e => ({ constructionId, modelPartId: e.model_part_id, materialId: e.material_id })),
      });
    }
  });
  if (input.is_default === true) await settleDefault(modelId, constructionId);
}

export async function deleteConstruction(modelId: string, constructionId: string) {
  const existing = UUID.test(constructionId)
    ? await prisma.modelConstruction.findUnique({ where: { id: constructionId } })
    : null;
  if (!existing || existing.modelId !== modelId) throw new ModelPartError(404, 'Construction not found on this model');
  // Configured pumps keep their materials; they only lose the link to the preset.
  await prisma.modelConstruction.delete({ where: { id: constructionId } });
  await settleDefault(modelId);
}

/** Throws unless the construction belongs to this model. */
export async function assertConstructionChoice(constructionId: unknown, modelId: string) {
  if (typeof constructionId !== 'string' || !UUID.test(constructionId)) {
    throw new ModelPartError(400, 'construction_id must be a valid UUID or null');
  }
  const c = await prisma.modelConstruction.findUnique({ where: { id: constructionId } });
  if (!c) throw new ModelPartError(404, 'Construction not found');
  if (c.modelId !== modelId) throw new ModelPartError(400, 'That construction belongs to a different pump model');
}
