// Pump types: the 18 standard HI types (locked) and custom types made from them.
// A custom type copies its base type's parts list (component definitions with their
// allowed materials and properties) under its own code, and the parts can then be
// added, removed and renamed. The pure rules are in the shared package (pumpTypes.ts).

import { PrismaClient } from '@prisma/client';
import { HI_TYPE_CODES, componentKeyFor, isStandardType, parseCustomTypeInput } from '@magnum-opus/shared';
import { ModelPartError } from './modelParts.js';

const prisma = new PrismaClient();

/** Codes a family may use: every type with at least one part. */
export async function knownTypeCodes(): Promise<string[]> {
  const rows = await prisma.componentDefinition.groupBy({ by: ['hiTypeCode'], _count: true });
  return rows.map(r => r.hiTypeCode);
}

export async function listPumpTypes() {
  const [parts, families, custom] = await Promise.all([
    prisma.componentDefinition.groupBy({ by: ['hiTypeCode'], _count: true }),
    prisma.pumpFamily.groupBy({ by: ['hiTypeCode'], _count: true }),
    prisma.customPumpType.findMany({ orderBy: { code: 'asc' } }),
  ]);
  const partCount = new Map(parts.map(p => [p.hiTypeCode, p._count]));
  const familyCount = new Map(families.map(f => [f.hiTypeCode, f._count]));
  return {
    standard: HI_TYPE_CODES.map(code => ({ code, parts: partCount.get(code) ?? 0, families: familyCount.get(code) ?? 0 })),
    custom: custom.map(t => ({
      code: t.code, name: t.name, base_type_code: t.baseTypeCode, description: t.description,
      parts: partCount.get(t.code) ?? 0, families: familyCount.get(t.code) ?? 0,
    })),
  };
}

async function customType(code: string) {
  const upper = code.toUpperCase();
  if (isStandardType(upper)) throw new ModelPartError(403, `${upper} is a standard HI type and cannot be changed. Make a custom type from it instead.`);
  const t = await prisma.customPumpType.findUnique({ where: { code: upper } });
  if (!t) throw new ModelPartError(404, `No custom pump type ${upper}`);
  return t;
}

export async function createPumpType(body: unknown) {
  const parsed = parseCustomTypeInput(body);
  if ('error' in parsed) throw new ModelPartError(400, parsed.error);
  const { code, base_type_code, name, description } = parsed.value;
  if (await prisma.customPumpType.findUnique({ where: { code } })) throw new ModelPartError(409, `${code} already exists`);
  const baseParts = await prisma.componentDefinition.findMany({
    where: { hiTypeCode: base_type_code },
    include: { materialOptions: { where: { modelId: null } }, propertyDefs: true },
  });
  if (baseParts.length === 0) throw new ModelPartError(400, `${base_type_code} has no parts list to copy`);

  await prisma.$transaction(async tx => {
    await tx.customPumpType.create({ data: { code, baseTypeCode: base_type_code, name, description } });
    for (const p of baseParts) {
      const { id: _id, materialOptions, propertyDefs, hiTypeCode: _t, ...fields } = p;
      await tx.componentDefinition.create({
        data: {
          ...fields,
          lubricationTypes: fields.lubricationTypes ?? undefined,
          hiTypeCode: code,
          materialOptions: {
            create: materialOptions.map(o => ({
              materialId: o.materialId, isDefault: o.isDefault, isStandard: o.isStandard, costTier: o.costTier,
              lubricationTypes: o.lubricationTypes ?? undefined, notes: o.notes,
            })),
          },
          propertyDefs: {
            create: propertyDefs.map(d => ({
              propertyKey: d.propertyKey, displayName: d.displayName, unit: d.unit, dataType: d.dataType,
              selectOptions: d.selectOptions ?? undefined, displayOrder: d.displayOrder, isRequired: d.isRequired,
            })),
          },
        },
      });
    }
  });
  return getPumpType(code);
}

export async function getPumpType(code: string) {
  const upper = code.toUpperCase();
  const custom = await prisma.customPumpType.findUnique({ where: { code: upper } });
  if (!custom && !isStandardType(upper)) throw new ModelPartError(404, `No pump type ${upper}`);
  const parts = await prisma.componentDefinition.findMany({
    where: { hiTypeCode: upper },
    orderBy: { displayOrder: 'asc' },
    include: {
      materialOptions: { where: { modelId: null }, include: { material: { select: { id: true, materialCode: true, commonName: true } } } },
      _count: { select: { modelParts: true } },
    },
  });
  return {
    code: upper,
    custom: !!custom,
    name: custom?.name ?? null,
    base_type_code: custom?.baseTypeCode ?? upper,
    description: custom?.description ?? null,
    parts: parts.map(p => ({
      id: p.id, component_key: p.componentKey, display_name: p.displayName, display_order: p.displayOrder,
      is_wetted: p.isWetted, is_pressure_boundary: p.isPressureBoundary, is_per_stage: p.isPerStage, is_required: p.isRequired,
      models_using: p._count.modelParts,
      materials: p.materialOptions
        .map(o => ({ id: o.material.id, code: o.material.materialCode, name: o.material.commonName, is_default: o.isDefault }))
        .sort((a, b) => a.code.localeCompare(b.code)),
    })),
  };
}

export async function updatePumpType(code: string, body: Record<string, unknown>) {
  const t = await customType(code);
  const data: { name?: string; description?: string | null } = {};
  if (body.name !== undefined) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) throw new ModelPartError(400, 'The name cannot be blank');
    data.name = name.slice(0, 100);
  }
  if (body.description !== undefined) data.description = typeof body.description === 'string' && body.description.trim() ? body.description.trim() : null;
  await prisma.customPumpType.update({ where: { code: t.code }, data });
  return getPumpType(t.code);
}

export async function deletePumpType(code: string) {
  const t = await customType(code);
  const families = await prisma.pumpFamily.count({ where: { hiTypeCode: t.code } });
  if (families > 0) throw new ModelPartError(409, `${families === 1 ? 'A family uses' : `${families} families use`} ${t.code}. Move or delete ${families === 1 ? 'it' : 'them'} first.`);
  await prisma.$transaction(async tx => {
    const ids = (await tx.componentDefinition.findMany({ where: { hiTypeCode: t.code }, select: { id: true } })).map(p => p.id);
    await tx.componentMaterialOption.deleteMany({ where: { componentDefId: { in: ids } } });
    await tx.componentDefinition.deleteMany({ where: { hiTypeCode: t.code } });
    await tx.customPumpType.delete({ where: { code: t.code } });
  });
}

const FLAGS = ['is_wetted', 'is_pressure_boundary', 'is_per_stage', 'is_required'] as const;
const FLAG_FIELD = { is_wetted: 'isWetted', is_pressure_boundary: 'isPressureBoundary', is_per_stage: 'isPerStage', is_required: 'isRequired' } as const;

/** Add a part, blank or as a copy of another part of the type (its flags and allowed materials). */
export async function addPart(code: string, body: Record<string, unknown>) {
  const t = await customType(code);
  const name = typeof body.display_name === 'string' ? body.display_name.trim() : '';
  if (!name) throw new ModelPartError(400, 'Enter the part name');
  const existing = await prisma.componentDefinition.findMany({ where: { hiTypeCode: t.code }, select: { componentKey: true, displayOrder: true } });
  const from = typeof body.copy_from_id === 'string'
    ? await prisma.componentDefinition.findFirst({ where: { id: body.copy_from_id, hiTypeCode: t.code }, include: { materialOptions: { where: { modelId: null } } } })
    : null;
  const data: Record<string, unknown> = {
    hiTypeCode: t.code,
    componentKey: componentKeyFor(name, existing.map(p => p.componentKey)),
    displayName: name.slice(0, 100),
    displayOrder: Math.max(0, ...existing.map(p => p.displayOrder)) + 1,
    isWetted: from?.isWetted ?? false,
    isPressureBoundary: from?.isPressureBoundary ?? false,
    isPerStage: from?.isPerStage ?? false,
    isRequired: from?.isRequired ?? false,
  };
  for (const f of FLAGS) if (typeof body[f] === 'boolean') data[FLAG_FIELD[f]] = body[f];
  await prisma.componentDefinition.create({
    data: {
      ...(data as any),
      materialOptions: from ? { create: from.materialOptions.map(o => ({ materialId: o.materialId, isDefault: o.isDefault, isStandard: o.isStandard, costTier: o.costTier })) } : undefined,
    },
  });
  return getPumpType(t.code);
}

async function partOf(code: string, partId: string) {
  const t = await customType(code);
  const part = await prisma.componentDefinition.findFirst({ where: { id: partId, hiTypeCode: t.code } });
  if (!part) throw new ModelPartError(404, `That part is not on ${t.code}`);
  return { t, part };
}

export async function updatePart(code: string, partId: string, body: Record<string, unknown>) {
  const { t, part } = await partOf(code, partId);
  const data: Record<string, unknown> = {};
  if (body.display_name !== undefined) {
    const name = typeof body.display_name === 'string' ? body.display_name.trim() : '';
    if (!name) throw new ModelPartError(400, 'The part name cannot be blank');
    data.displayName = name.slice(0, 100);
  }
  for (const f of FLAGS) if (typeof body[f] === 'boolean') data[FLAG_FIELD[f]] = body[f];
  await prisma.componentDefinition.update({ where: { id: part.id }, data });
  return getPumpType(t.code);
}

export async function removePart(code: string, partId: string) {
  const { t, part } = await partOf(code, partId);
  const used = await prisma.modelPart.count({ where: { componentDefId: part.id } });
  if (used > 0) throw new ModelPartError(409, `${used === 1 ? 'A model' : `${used} models`} list ${part.displayName} in ${used === 1 ? 'its' : 'their'} parts. Mark it not used in Model setup instead.`);
  const left = await prisma.componentDefinition.count({ where: { hiTypeCode: t.code } });
  if (left <= 1) throw new ModelPartError(409, 'A pump type needs at least one part');
  await prisma.$transaction([
    prisma.componentMaterialOption.deleteMany({ where: { componentDefId: part.id } }),
    prisma.componentDefinition.delete({ where: { id: part.id } }),
  ]);
  return getPumpType(t.code);
}

/** Replace the materials allowed for a part of the type (model-specific lists are untouched). */
export async function setPartMaterials(code: string, partId: string, body: Record<string, unknown>) {
  const { t, part } = await partOf(code, partId);
  const ids = body.material_ids;
  if (!Array.isArray(ids) || ids.some(i => typeof i !== 'string')) throw new ModelPartError(400, 'material_ids must be a list of material ids');
  const wanted = [...new Set(ids as string[])];
  const found = await prisma.material.count({ where: { id: { in: wanted } } });
  if (found !== wanted.length) throw new ModelPartError(400, 'One of the materials does not exist');
  const current = await prisma.componentMaterialOption.findMany({ where: { componentDefId: part.id, modelId: null } });
  const have = new Set(current.map(o => o.materialId));
  await prisma.$transaction([
    prisma.componentMaterialOption.deleteMany({ where: { componentDefId: part.id, modelId: null, materialId: { notIn: wanted } } }),
    ...wanted.filter(id => !have.has(id)).map(materialId => prisma.componentMaterialOption.create({ data: { componentDefId: part.id, materialId } })),
  ]);
  return getPumpType(t.code);
}
