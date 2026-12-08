// Model parts — the parts list of one pump model, built from the component
// definitions (part types) of its HI type, and the allowed materials per part.
//
// The pure functions at the top hold the rules; the functions below load and save.

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

export const PART_USAGES = ['standard', 'optional', 'not_used'] as const;
export type PartUsage = (typeof PART_USAGES)[number];

export const SPARE_CLASSES = ['commissioning', 'operating', 'capital'] as const;
export type SpareClass = (typeof SPARE_CLASSES)[number];

export function isPartUsage(v: unknown): v is PartUsage {
  return typeof v === 'string' && (PART_USAGES as readonly string[]).includes(v);
}

export function isSpareClass(v: unknown): v is SpareClass {
  return typeof v === 'string' && (SPARE_CLASSES as readonly string[]).includes(v);
}

// --- Pure rules --------------------------------------------------------------

export interface PartTypeRef {
  id: string;
  isRequired: boolean;
}

export interface PlannedPart {
  componentDefId: string;
  usage: PartUsage;
  quantity: number;
}

/**
 * Which model parts to create so the model covers every part type of its HI type.
 * Existing parts are never touched, so an engineer's edits survive a rebuild.
 * Required part types start as standard, the rest as optional.
 */
export function planPartsList(
  partTypes: PartTypeRef[],
  existingComponentDefIds: Iterable<string>
): PlannedPart[] {
  const existing = new Set(existingComponentDefIds);
  return partTypes
    .filter((pt) => !existing.has(pt.id))
    .map((pt) => ({
      componentDefId: pt.id,
      usage: pt.isRequired ? 'standard' : 'optional',
      quantity: 1,
    }));
}

export interface AllowedMaterial {
  materialId: string;
  isDefault: boolean;
  isStandard: boolean;
}

export interface ModelPartMaterialState {
  materialsCustomized: boolean;
  materials: AllowedMaterial[];
}

/**
 * The allowed materials of a model part. A part that has never been customized
 * (or a model with no parts list yet) inherits the HI type list.
 */
export function resolveAllowedMaterials(
  typeList: AllowedMaterial[],
  modelPart: ModelPartMaterialState | null | undefined
): { source: 'hi_type' | 'model'; materials: AllowedMaterial[] } {
  if (!modelPart || !modelPart.materialsCustomized) {
    return { source: 'hi_type', materials: typeList };
  }
  return { source: 'model', materials: modelPart.materials };
}

export interface MaterialListInput {
  material_id?: unknown;
  is_default?: unknown;
  is_standard?: unknown;
}

/**
 * Validate and normalise a request to set a part's allowed materials.
 * Returns an error message, or the cleaned list.
 */
export function parseMaterialList(
  input: unknown
): { error: string } | { materials: AllowedMaterial[] } {
  if (!Array.isArray(input)) {
    return { error: 'materials must be an array' };
  }
  const seen = new Set<string>();
  const materials: AllowedMaterial[] = [];
  for (const raw of input as MaterialListInput[]) {
    if (!raw || typeof raw.material_id !== 'string' || raw.material_id.length === 0) {
      return { error: 'each material needs a material_id' };
    }
    if (seen.has(raw.material_id)) {
      return { error: `material listed twice: ${raw.material_id}` };
    }
    seen.add(raw.material_id);
    materials.push({
      materialId: raw.material_id,
      isDefault: raw.is_default === true,
      isStandard: raw.is_standard !== false,
    });
  }
  if (materials.filter((m) => m.isDefault).length > 1) {
    return { error: 'only one material can be the default' };
  }
  return { materials };
}

// --- Data access -------------------------------------------------------------

export class ModelPartError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function loadModel(modelId: string) {
  const model = await prisma.pumpModel.findUnique({
    where: { id: modelId },
    include: { family: true },
  });
  if (!model) throw new ModelPartError(404, `Pump model not found: ${modelId}`);
  return model;
}

/** Create the missing model parts for a model from its HI type. Returns how many were added. */
export async function buildPartsList(modelId: string): Promise<{ created: number }> {
  const model = await loadModel(modelId);
  const [partTypes, existing] = await Promise.all([
    prisma.componentDefinition.findMany({
      where: { hiTypeCode: model.family.hiTypeCode },
      select: { id: true, isRequired: true },
    }),
    prisma.modelPart.findMany({ where: { modelId }, select: { componentDefId: true } }),
  ]);
  const planned = planPartsList(partTypes, existing.map((e) => e.componentDefId));
  if (planned.length > 0) {
    await prisma.modelPart.createMany({
      data: planned.map((p) => ({ modelId, ...p })),
      skipDuplicates: true,
    });
  }
  return { created: planned.length };
}

/** The parts list of a model, with the effective allowed materials of each part. */
export async function getPartsList(modelId: string) {
  const model = await loadModel(modelId);
  const hiTypeCode = model.family.hiTypeCode;

  const [partTypes, parts] = await Promise.all([
    prisma.componentDefinition.findMany({
      where: { hiTypeCode },
      orderBy: { displayOrder: 'asc' },
      include: { materialOptions: { include: { material: true } } },
    }),
    prisma.modelPart.findMany({
      where: { modelId },
      include: {
        materials: { include: { material: true } },
        parts: {
          include: {
            sharedPart: { include: { modelPart: { include: { model: true } } } },
            _count: { select: { usedBy: true } },
          },
        },
      },
    }),
  ]);
  const partByDef = new Map(parts.map((p) => [p.componentDefId, p]));

  const describe = (
    m: { id: string; materialCode: string; commonName: string; materialGroup: string },
    isDefault: boolean,
    isStandard: boolean
  ) => ({
    material_id: m.id,
    material_code: m.materialCode,
    common_name: m.commonName,
    material_group: m.materialGroup,
    is_default: isDefault,
    is_standard: isStandard,
  });

  const rows = partTypes
    .filter((pt) => partByDef.has(pt.id))
    .map((pt) => {
      const part = partByDef.get(pt.id)!;
      // The numbered part of each material, when part numbers have been generated
      const numbered = new Map(part.parts.filter((p) => p.variant === '').map((p) => [p.materialId, p]));
      const withNumber = <T extends { material_id: string }>(m: T) => {
        const p = numbered.get(m.material_id);
        // A part that uses another model's part shows that part's numbers
        const src = p?.sharedPart ?? p;
        return {
          ...m,
          part_id: p?.id ?? null,
          part_number: src ? src.externalNumber ?? src.generatedNumber : null,
          generated_number: src?.generatedNumber ?? null,
          external_number: src?.externalNumber ?? null,
          pattern_number: src?.patternNumber ?? null,
          revision: src?.revision ?? null,
          shared_from: p?.sharedPart
            ? { part_id: p.sharedPart.id, model_id: p.sharedPart.modelPart.modelId, model_code: p.sharedPart.modelPart.model.modelCode }
            : null,
          // Other models using this part (when this model owns it)
          used_by_models: p ? p._count.usedBy : 0,
        };
      };
      const typeMaterials = pt.materialOptions
        .map((o) => describe(o.material, o.isDefault, o.isStandard))
        .sort((a, b) => a.material_code.localeCompare(b.material_code));
      const ownMaterials = part.materials
        .map((o) => describe(o.material, o.isDefault, o.isStandard))
        .sort((a, b) => a.material_code.localeCompare(b.material_code));
      return {
        id: part.id,
        component_def_id: pt.id,
        component_key: pt.componentKey,
        display_name: pt.displayName,
        display_order: pt.displayOrder,
        is_wetted: pt.isWetted,
        is_pressure_boundary: pt.isPressureBoundary,
        is_per_stage: pt.isPerStage,
        is_required: pt.isRequired,
        usage: part.usage,
        quantity: part.quantity,
        spare_class: part.spareClass,
        notes: part.notes,
        reviewed_at: part.reviewedAt,
        materials_source: part.materialsCustomized ? 'model' : 'hi_type',
        materials: (part.materialsCustomized ? ownMaterials : typeMaterials).map(withNumber),
        hi_type_materials: typeMaterials,
      };
    });

  // Part types of the HI type that this model has no part for yet
  const missing = partTypes
    .filter((pt) => !partByDef.has(pt.id))
    .map((pt) => ({
      component_def_id: pt.id,
      component_key: pt.componentKey,
      display_name: pt.displayName,
    }));

  return {
    model: { id: model.id, model_code: model.modelCode, hi_type_code: hiTypeCode },
    built: parts.length > 0,
    parts: rows,
    missing_part_types: missing,
  };
}

async function loadPart(modelId: string, partId: string) {
  const part = await prisma.modelPart.findUnique({ where: { id: partId } });
  if (!part || part.modelId !== modelId) {
    throw new ModelPartError(404, `Model part not found: ${partId}`);
  }
  return part;
}

export interface PartUpdateInput {
  usage?: unknown;
  quantity?: unknown;
  spare_class?: unknown;
  notes?: unknown;
  reviewed?: unknown;
}

export async function updatePart(modelId: string, partId: string, input: PartUpdateInput) {
  await loadPart(modelId, partId);
  const data: Record<string, unknown> = {};

  if (input.usage !== undefined) {
    if (!isPartUsage(input.usage)) {
      throw new ModelPartError(400, `usage must be one of: ${PART_USAGES.join(', ')}`);
    }
    data.usage = input.usage;
  }
  if (input.quantity !== undefined) {
    const q = input.quantity;
    if (typeof q !== 'number' || !Number.isInteger(q) || q < 1 || q > 999) {
      throw new ModelPartError(400, 'quantity must be a whole number from 1 to 999');
    }
    data.quantity = q;
  }
  if (input.spare_class !== undefined) {
    if (input.spare_class !== null && !isSpareClass(input.spare_class)) {
      throw new ModelPartError(400, `spare_class must be null or one of: ${SPARE_CLASSES.join(', ')}`);
    }
    data.spareClass = input.spare_class;
  }
  if (input.notes !== undefined) {
    if (input.notes !== null && typeof input.notes !== 'string') {
      throw new ModelPartError(400, 'notes must be text');
    }
    data.notes = input.notes || null;
  }
  if (input.reviewed !== undefined) {
    data.reviewedAt = input.reviewed === true ? new Date() : null;
  }

  await prisma.modelPart.update({ where: { id: partId }, data });
}

/** Replace a part's allowed materials with an explicit, model-specific list. */
export async function setPartMaterials(modelId: string, partId: string, input: unknown) {
  await loadPart(modelId, partId);
  const parsed = parseMaterialList(input);
  if ('error' in parsed) throw new ModelPartError(400, parsed.error);

  const ids = parsed.materials.map((m) => m.materialId);
  const found = await prisma.material.findMany({ where: { id: { in: ids } }, select: { id: true } });
  if (found.length !== ids.length) {
    const known = new Set(found.map((f) => f.id));
    const unknown = ids.filter((id) => !known.has(id));
    throw new ModelPartError(400, `Unknown material: ${unknown.join(', ')}`);
  }

  await prisma.$transaction([
    prisma.modelPartMaterial.deleteMany({ where: { modelPartId: partId } }),
    prisma.modelPartMaterial.createMany({
      data: parsed.materials.map((m) => ({ modelPartId: partId, ...m })),
    }),
    prisma.modelPart.update({ where: { id: partId }, data: { materialsCustomized: true } }),
  ]);
}

/** Drop a part's model-specific list so it inherits the HI type list again. */
export async function resetPartMaterials(modelId: string, partId: string) {
  await loadPart(modelId, partId);
  await prisma.$transaction([
    prisma.modelPartMaterial.deleteMany({ where: { modelPartId: partId } }),
    prisma.modelPart.update({ where: { id: partId }, data: { materialsCustomized: false } }),
  ]);
}

/**
 * The model-specific material list of one part type on one model, or null when the
 * part inherits the HI type list (not built, or never customized).
 */
export async function getModelMaterialOverride(
  modelId: string,
  componentDefId: string
): Promise<AllowedMaterial[] | null> {
  const part = await prisma.modelPart.findUnique({
    where: { modelId_componentDefId: { modelId, componentDefId } },
    include: { materials: true },
  });
  if (!part || !part.materialsCustomized) return null;
  return part.materials.map((m) => ({
    materialId: m.materialId,
    isDefault: m.isDefault,
    isStandard: m.isStandard,
  }));
}
