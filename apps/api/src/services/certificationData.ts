// Certification data of a pump model — what NSF 372 and BABA need beyond the chosen
// materials: the wetted area of each part per size, the cost and origin of each part,
// and whether the bare pump is made in the US. Entered once in Model setup or by bulk
// import, and used by the validation of every pump of the model.
//
// Cost is internal: it is returned and accepted only for people seesCost allows, and it
// is left out of model revisions, which everyone can read.

import { prisma } from '../lib/prisma.js';
import { ModelPartError } from './modelParts.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// --- Pure rules --------------------------------------------------------------

export const MAX_WETTED_AREA_CM2 = 10_000_000;
export const MAX_COMPONENT_COST = 9_999_999_999;

/** A positive wetted area in cm², or null to clear it. */
export function parseWettedArea(v: unknown): number | null {
  if (v === null) return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0.01 || v > MAX_WETTED_AREA_CM2) {
    throw new ModelPartError(400, 'The wetted area must be a number above 0, in cm²');
  }
  return Math.round(v * 100) / 100;
}

/** Yes, no or not known. */
export function parseTriState(v: unknown, what: string): boolean | null {
  if (v !== null && typeof v !== 'boolean') throw new ModelPartError(400, `${what} must be true, false or null`);
  return v;
}

export function parseComponentCost(v: unknown): number | null {
  if (v === null) return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > MAX_COMPONENT_COST) {
    throw new ModelPartError(400, 'The cost must be a number, 0 or more');
  }
  return Math.round(v * 100) / 100;
}

export interface CertificationPart {
  usage: string;
  quantity: number;
  /** Cost of one piece. */
  component_cost: number | null;
  is_domestic: boolean | null;
}

/** Cost of a part line on one pump: pieces, times the stages for a part that repeats per stage. */
export function partLineCost(part: CertificationPart, isPerStage: boolean, numStages: number): number | null {
  if (part.component_cost === null) return null;
  return part.component_cost * part.quantity * (isPerStage ? Math.max(1, numStages) : 1);
}

// --- Data access -------------------------------------------------------------

export interface CertificationInputs {
  model_id: string;
  manufactured_in_us: boolean | null;
  /** Wetted area of one piece in cm², by component key. */
  areas: Map<string, number>;
  /** By component key; empty when the model has no parts list. */
  parts: Map<string, CertificationPart>;
}

/** The model data the validation of one pump uses, or null without a pump size. */
export async function getCertificationInputs(sizeId: string | null | undefined): Promise<CertificationInputs | null> {
  if (!sizeId) return null;
  const size = await prisma.pumpSize.findUnique({
    where: { id: sizeId },
    include: { wettedAreas: true, model: { include: { parts: { include: { componentDef: { select: { componentKey: true } } } } } } },
  });
  if (!size) return null;
  return {
    model_id: size.modelId,
    manufactured_in_us: size.model.manufacturedInUs,
    areas: new Map(size.wettedAreas.map(a => [a.componentKey, Number(a.wettedAreaCm2)])),
    parts: new Map(size.model.parts.map(p => [p.componentDef.componentKey, {
      usage: p.usage,
      quantity: p.quantity,
      component_cost: p.componentCost === null ? null : Number(p.componentCost),
      is_domestic: p.isDomestic,
    }])),
  };
}

async function loadModel(modelId: string) {
  const model = UUID.test(modelId) ? await prisma.pumpModel.findUnique({
    where: { id: modelId },
    include: {
      sizes: { orderBy: [{ impellerDiameterMm: 'asc' }, { sizeDesignation: 'asc' }], include: { wettedAreas: true } },
      parts: { include: { componentDef: true } },
    },
  }) : null;
  if (!model) throw new ModelPartError(404, `Pump model not found: ${modelId}`);
  return model;
}

/** Everything the Certification data screen shows. `component_cost` is absent without cost access. */
export async function getCertificationData(modelId: string, withCost: boolean) {
  const model = await loadModel(modelId);
  return {
    built: model.parts.length > 0,
    sees_cost: withCost,
    manufactured_in_us: model.manufacturedInUs,
    sizes: model.sizes.map(s => ({
      id: s.id,
      size_designation: s.sizeDesignation,
      wetted_areas: Object.fromEntries(s.wettedAreas.map(a => [a.componentKey, Number(a.wettedAreaCm2)])),
    })),
    parts: model.parts
      .filter(p => p.usage !== 'not_used')
      .sort((a, b) => a.componentDef.displayOrder - b.componentDef.displayOrder)
      .map(p => ({
        id: p.id,
        component_key: p.componentDef.componentKey,
        display_name: p.componentDef.displayName,
        is_wetted: p.componentDef.isWetted,
        is_per_stage: p.componentDef.isPerStage,
        quantity: p.quantity,
        is_domestic: p.isDomestic,
        ...(withCost ? { component_cost: p.componentCost === null ? null : Number(p.componentCost) } : {}),
      })),
  };
}

export async function setManufacturedInUs(modelId: string, value: unknown) {
  await loadModel(modelId);
  await prisma.pumpModel.update({ where: { id: modelId }, data: { manufacturedInUs: parseTriState(value ?? null, 'manufactured_in_us') } });
}

/** Origin and, for people who see cost, the cost of one part. */
export async function setPartOrigin(modelId: string, partId: string, input: { is_domestic?: unknown; component_cost?: unknown }, withCost: boolean) {
  const part = UUID.test(partId) ? await prisma.modelPart.findUnique({ where: { id: partId } }) : null;
  if (!part || part.modelId !== modelId) throw new ModelPartError(404, `Model part not found: ${partId}`);
  if (input.component_cost !== undefined && !withCost) throw new ModelPartError(403, 'Only an admin can change part costs');
  await prisma.modelPart.update({
    where: { id: partId },
    data: {
      ...(input.is_domestic !== undefined ? { isDomestic: parseTriState(input.is_domestic, 'is_domestic') } : {}),
      ...(input.component_cost !== undefined ? { componentCost: parseComponentCost(input.component_cost) } : {}),
    },
  });
}

export async function setWettedArea(modelId: string, sizeId: string, componentKey: string, value: unknown) {
  const model = await loadModel(modelId);
  if (!model.sizes.some(s => s.id === sizeId)) throw new ModelPartError(404, `Pump size not found: ${sizeId}`);
  const part = model.parts.find(p => p.componentDef.componentKey === componentKey);
  if (!part) throw new ModelPartError(404, `This model has no part ${componentKey}`);
  if (!part.componentDef.isWetted) throw new ModelPartError(400, `${part.componentDef.displayName} is not wetted, so it has no wetted area`);
  const area = parseWettedArea(value ?? null);
  if (area === null) {
    await prisma.componentWettedArea.deleteMany({ where: { sizeId, componentKey } });
    return;
  }
  await prisma.componentWettedArea.upsert({
    where: { sizeId_componentKey: { sizeId, componentKey } },
    update: { wettedAreaCm2: area, source: 'entered' },
    create: { sizeId, componentKey, wettedAreaCm2: area, source: 'entered' },
  });
}

/** Fill the areas other sizes lack from this size. Sizes that differ only in trim share their castings. */
export async function copyWettedAreas(modelId: string, sizeId: string) {
  const model = await loadModel(modelId);
  const from = model.sizes.find(s => s.id === sizeId);
  if (!from) throw new ModelPartError(404, `Pump size not found: ${sizeId}`);
  await prisma.componentWettedArea.createMany({
    data: model.sizes.filter(s => s.id !== sizeId).flatMap(s =>
      from.wettedAreas.map(a => ({ sizeId: s.id, componentKey: a.componentKey, wettedAreaCm2: a.wettedAreaCm2, source: a.source }))),
    skipDuplicates: true,
  });
}
