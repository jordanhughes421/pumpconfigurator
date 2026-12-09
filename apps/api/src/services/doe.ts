// US DOE pump ratings of a model (10 CFR 431 Subpart Y). The manufacturer enters the
// equipment class, basic model number and PEI; nothing here calculates them. The
// rules (which class a size is in, what is missing) are pure in the shared package
// (doeRating); this file loads and saves.

import { PrismaClient } from '@prisma/client';
import {
  DOE_CLASS_BASES, DOE_SCOPE_CODES, doeRating, likelyDoeClass, parsePei,
  type DoeModelValues, type DoeRating,
} from '@magnum-opus/shared';
import { ModelPartError } from './modelParts.js';

const prisma = new PrismaClient();
const num = (v: unknown) => (v == null ? null : Number(v));

// --- Pure rules --------------------------------------------------------------

export interface DoeInput { doe_class?: unknown; basic_model?: unknown; pei_cl?: unknown; pei_vl?: unknown }

/** Check typed DOE values. Only the keys present are returned; null clears. Throws ModelPartError(400). */
export function parseDoeInput(input: DoeInput, withClass: boolean): Record<string, string | number | null> {
  const out: Record<string, string | number | null> = {};
  try {
    if (withClass && input.doe_class !== undefined) {
      const c = input.doe_class === null || input.doe_class === '' ? null : String(input.doe_class);
      if (c !== null && !(DOE_SCOPE_CODES as readonly string[]).includes(c)) {
        throw new Error(`DOE class must be one of ${DOE_SCOPE_CODES.join(', ')}`);
      }
      out.doe_class = c;
    }
    if (input.basic_model !== undefined) {
      const b = input.basic_model === null ? '' : String(input.basic_model).trim();
      if (b.length > 100) throw new Error('Basic model number is at most 100 characters');
      out.basic_model = b || null;
    }
    if (input.pei_cl !== undefined) out.pei_cl = parsePei(input.pei_cl, 'PEIcl');
    if (input.pei_vl !== undefined) out.pei_vl = parsePei(input.pei_vl, 'PEIvl');
  } catch (e) {
    throw new ModelPartError(400, (e as Error).message);
  }
  return out;
}

// --- Data access ---------------------------------------------------------------

type ModelRow = { doeClass: string | null; doeBasicModel: string | null; peiCl: unknown; peiVl: unknown };
type SizeRow = { speedRpm: number; doeBasicModel: string | null; peiCl: unknown; peiVl: unknown };

export const doeModelValues = (m: ModelRow): DoeModelValues => ({
  doe_class: m.doeClass, basic_model: m.doeBasicModel, pei_cl: num(m.peiCl), pei_vl: num(m.peiVl),
});

/** The rating of one size, from Prisma rows of the model and size */
export function ratingOf(hiTypeCode: string, model: ModelRow, size: SizeRow): DoeRating {
  return doeRating(hiTypeCode, doeModelValues(model), {
    speed_rpm: size.speedRpm, basic_model: size.doeBasicModel, pei_cl: num(size.peiCl), pei_vl: num(size.peiVl),
  });
}

/** Model setup, DOE: the model's values, each size's own values and the rating that applies */
export async function getDoeSetup(modelId: string) {
  const model = await prisma.pumpModel.findUnique({
    where: { id: modelId },
    include: { family: true, sizes: { orderBy: [{ speedRpm: 'asc' }, { impellerDiameterMm: 'desc' }] } },
  });
  if (!model) throw new ModelPartError(404, 'Pump model not found');
  const type = model.family.hiTypeCode;
  return {
    hi_type_code: type,
    likely_class: likelyDoeClass(type),
    classes: DOE_CLASS_BASES,
    model: doeModelValues(model),
    sizes: model.sizes.map(s => ({
      id: s.id,
      size_designation: s.sizeDesignation,
      speed_rpm: s.speedRpm,
      basic_model: s.doeBasicModel,
      pei_cl: num(s.peiCl),
      pei_vl: num(s.peiVl),
      rating: ratingOf(type, model, s),
    })),
  };
}

export async function setModelDoe(modelId: string, input: DoeInput) {
  const v = parseDoeInput(input ?? {}, true);
  const model = await prisma.pumpModel.findUnique({ where: { id: modelId }, select: { id: true } });
  if (!model) throw new ModelPartError(404, 'Pump model not found');
  await prisma.pumpModel.update({
    where: { id: modelId },
    data: {
      doeClass: v.doe_class as string | null | undefined,
      doeBasicModel: v.basic_model as string | null | undefined,
      peiCl: v.pei_cl as number | null | undefined,
      peiVl: v.pei_vl as number | null | undefined,
    },
  });
}

export async function setSizeDoe(modelId: string, sizeId: string, input: DoeInput) {
  const v = parseDoeInput(input ?? {}, false);
  const size = await prisma.pumpSize.findFirst({ where: { id: sizeId, modelId }, select: { id: true } });
  if (!size) throw new ModelPartError(404, 'Pump size not found on this model');
  await prisma.pumpSize.update({
    where: { id: sizeId },
    data: {
      doeBasicModel: v.basic_model as string | null | undefined,
      peiCl: v.pei_cl as number | null | undefined,
      peiVl: v.pei_vl as number | null | undefined,
    },
  });
}
