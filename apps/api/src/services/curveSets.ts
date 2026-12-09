// Which performance curves a pump uses. A curve set belongs to a pump size and can be
// tied to one impeller and volute combination of the model. A pump with a combination
// takes that combination's curves; without any, it falls back to the size's own
// catalog curves, and the answer always says which of the two it was.
// Pure rules on top (unit tested), data access below.

import { PrismaClient } from '@prisma/client';
import { ModelPartError } from './modelParts.js';

const prisma = new PrismaClient();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// --- Pure rules --------------------------------------------------------------

export interface CurveSetChoice {
  id: string;
  hydraulic_id: string | null;
  is_reference: boolean;
  impeller_diameter_mm: number;
  /** Has head, efficiency, power and NPSHr curves, so a pump can be evaluated on it */
  complete: boolean;
}

/**
 * pairing = curves of the pump's own combination; size = the size's curves that belong
 * to no combination; other = only another combination has curves, shown with a warning.
 */
export type CurveMatch = 'pairing' | 'size' | 'other';

/** Reference set first, then the largest diameter (the full-size test). */
function best<T extends CurveSetChoice>(sets: T[]): T | null {
  return [...sets].sort((a, b) => Number(b.is_reference) - Number(a.is_reference) || b.impeller_diameter_mm - a.impeller_diameter_mm)[0] ?? null;
}

/**
 * The curve set a pump of this size uses. `hydraulicId` is the pump's combination, or
 * the model's default combination when the pump has none yet.
 */
export function pickCurveSet<T extends CurveSetChoice>(sets: T[], hydraulicId: string | null): { set: T; match: CurveMatch } | null {
  const usable = sets.filter(s => s.complete);
  if (hydraulicId) {
    const own = best(usable.filter(s => s.hydraulic_id === hydraulicId));
    if (own) return { set: own, match: 'pairing' };
  }
  // Curves tied to no combination are the size's catalog curves; only a reference set counts
  const general = best(usable.filter(s => s.hydraulic_id === null && s.is_reference));
  if (general) return { set: general, match: 'size' };
  const other = best(usable.filter(s => s.is_reference));
  return other ? { set: other, match: 'other' } : null;
}

/** Why a curve set cannot be tied to a combination, or null when it can. */
export function curveAssignmentProblem(
  set: { size_model_id: string; speed_rpm: number; impeller_diameter_mm: number },
  hydraulic: { model_id: string; code: string; max_trim_mm: number | null } | null,
  twin: boolean,
): string | null {
  if (!hydraulic) return 'Combination not found';
  if (hydraulic.model_id !== set.size_model_id) return `Combination ${hydraulic.code} belongs to another model`;
  if (hydraulic.max_trim_mm !== null && set.impeller_diameter_mm > hydraulic.max_trim_mm + 0.005) {
    return `These curves are for a ${set.impeller_diameter_mm} mm impeller, larger than the ${hydraulic.max_trim_mm} mm that combination ${hydraulic.code} allows`;
  }
  if (twin) return `Combination ${hydraulic.code} already has curves for this size at ${set.speed_rpm} rpm and ${set.impeller_diameter_mm} mm`;
  return null;
}

/** One line for the screens: where the curves of a pump come from. */
export function curveSourceNote(match: CurveMatch, code: string | null, wantedCode: string | null): string {
  if (match === 'pairing') return `Curves of combination ${code}`;
  if (match === 'other' && !wantedCode) return `Curves of combination ${code}; this size has no catalog curves of its own`;
  if (match === 'other') return `Combination ${wantedCode} has no curves of its own, so the curves of combination ${code} are shown. Performance may differ.`;
  return wantedCode ? `Combination ${wantedCode} has no curves of its own, so the size's catalog curves are used` : "The size's catalog curves";
}

// --- Data access -------------------------------------------------------------

const TYPES = ['HQ', 'EQ', 'PQ', 'NPSHR'];

/** The curve set a pump of this size uses, with its curves, and how it was chosen. */
export async function findCurveSet(sizeId: string, hydraulicId?: string | null) {
  const sets = await prisma.performanceCurveSet.findMany({
    where: { sizeId },
    include: { curves: true, hydraulic: { select: { code: true } }, size: { select: { modelId: true } } },
  });
  if (sets.length === 0) return null;
  const modelId = sets[0].size.modelId;
  let wanted = hydraulicId && UUID.test(hydraulicId)
    ? await prisma.modelHydraulic.findFirst({ where: { id: hydraulicId, modelId }, select: { id: true, code: true } })
    : null;
  // Selection and catalog views have no pump yet: they show what a new pump would get
  if (!wanted && hydraulicId === undefined) {
    wanted = await prisma.modelHydraulic.findFirst({ where: { modelId, isDefault: true }, select: { id: true, code: true } });
  }
  const picked = pickCurveSet(
    sets.map(s => ({
      id: s.id,
      hydraulic_id: s.hydraulicId,
      is_reference: s.isReference,
      impeller_diameter_mm: Number(s.impellerDiameterMm),
      complete: TYPES.every(t => s.curves.some(c => c.curveType === t)),
    })),
    wanted?.id ?? null,
  );
  if (!picked) return null;
  const row = sets.find(s => s.id === picked.set.id)!;
  // The default combination only stands in; a pump that has not chosen one is not told it lacks curves
  const asked = hydraulicId ? wanted?.code ?? null : null;
  return {
    row,
    source: {
      curve_set_id: row.id,
      match: picked.match,
      hydraulic_id: row.hydraulicId,
      hydraulic_code: row.hydraulic?.code ?? null,
      origin: row.source,
      note: curveSourceNote(picked.match, row.hydraulic?.code ?? null, picked.match === 'pairing' ? null : asked),
    },
  };
}

/** Every curve set of a model's sizes, for the screen that ties them to combinations. */
export async function listModelCurveSets(modelId: string) {
  const sets = await prisma.performanceCurveSet.findMany({
    where: { size: { modelId } },
    include: { curves: { select: { curveType: true } }, size: { select: { sizeDesignation: true } } },
    orderBy: [{ size: { sizeDesignation: 'asc' } }, { impellerDiameterMm: 'desc' }, { speedRpm: 'desc' }],
  });
  return sets.map(s => ({
    id: s.id,
    size_id: s.sizeId,
    size: s.size.sizeDesignation,
    speed_rpm: s.speedRpm,
    impeller_diameter_mm: Number(s.impellerDiameterMm),
    source: s.source,
    is_reference: s.isReference,
    hydraulic_id: s.hydraulicId,
    complete: TYPES.every(t => s.curves.some(c => c.curveType === t)),
  }));
}

/** Refuse a combination these curves cannot belong to; also used before a new set is created. */
export async function checkCurveAssignment(
  at: { sizeId: string; speedRpm: number; impellerDiameterMm: number; exceptId?: string },
  hydraulicId: unknown,
): Promise<string | null> {
  if (hydraulicId !== null && (typeof hydraulicId !== 'string' || !UUID.test(hydraulicId))) {
    throw new ModelPartError(400, 'hydraulic_id must be the id of a combination, or null');
  }
  const size = UUID.test(at.sizeId) ? await prisma.pumpSize.findUnique({ where: { id: at.sizeId }, select: { modelId: true } }) : null;
  if (!size) throw new ModelPartError(404, 'Pump size not found');
  const twin = await prisma.performanceCurveSet.findFirst({
    where: { sizeId: at.sizeId, speedRpm: at.speedRpm, impellerDiameterMm: at.impellerDiameterMm, hydraulicId, ...(at.exceptId ? { id: { not: at.exceptId } } : {}) },
    select: { id: true },
  });
  if (hydraulicId === null) {
    if (twin) throw new ModelPartError(409, `This size already has catalog curves at ${at.speedRpm} rpm and ${at.impellerDiameterMm} mm that belong to no combination`);
    return null;
  }
  const h = await prisma.modelHydraulic.findUnique({ where: { id: hydraulicId } });
  const problem = curveAssignmentProblem(
    { size_model_id: size.modelId, speed_rpm: at.speedRpm, impeller_diameter_mm: at.impellerDiameterMm },
    h ? { model_id: h.modelId, code: h.code, max_trim_mm: h.maxTrimMm === null ? null : Number(h.maxTrimMm) } : null,
    twin !== null,
  );
  if (problem) throw new ModelPartError(h ? 409 : 404, problem);
  return hydraulicId;
}

/** Tie a curve set to a combination of its model, or free it with null. */
export async function assignCurveSet(curveSetId: string, hydraulicId: unknown, modelId?: string) {
  if (!UUID.test(curveSetId)) throw new ModelPartError(400, 'Invalid curve set ID');
  const set = await prisma.performanceCurveSet.findUnique({ where: { id: curveSetId }, include: { size: { select: { modelId: true } } } });
  if (!set || (modelId && set.size.modelId !== modelId)) throw new ModelPartError(404, 'Curve set not found');
  const checked = await checkCurveAssignment({ sizeId: set.sizeId, speedRpm: set.speedRpm, impellerDiameterMm: Number(set.impellerDiameterMm), exceptId: set.id }, hydraulicId);
  await prisma.performanceCurveSet.update({ where: { id: set.id }, data: { hydraulicId: checked } });
}
