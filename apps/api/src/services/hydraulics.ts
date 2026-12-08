// Hydraulics — the valid impeller and volute (casing, diffuser) pairings of a pump
// model. A configuration selects one; it decides the curves, the trim range and the
// part and pattern numbers of the hydraulic parts.
//
// The pure functions at the top hold the rules; the functions below load and save.

import { PrismaClient } from '@prisma/client';
import { listModelCurveSets } from './curveSets.js';
import { ModelPartError } from './modelParts.js';

const prisma = new PrismaClient();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const HYDRAULIC_STATUSES = ['development', 'released', 'obsolete'] as const;
export type HydraulicStatus = (typeof HYDRAULIC_STATUSES)[number];

export const VOLUTE_KINDS = ['volute', 'casing', 'diffuser'] as const;

export function isHydraulicStatus(v: unknown): v is HydraulicStatus {
  return typeof v === 'string' && (HYDRAULIC_STATUSES as readonly string[]).includes(v);
}

// --- Pure rules --------------------------------------------------------------

/** The next free code for a model: A, B ... Z, then H27, H28 ... */
export function nextHydraulicCode(existing: Iterable<string>): string {
  const taken = new Set([...existing].map(c => c.toUpperCase()));
  for (let i = 0; i < 26; i++) {
    const code = String.fromCharCode(65 + i);
    if (!taken.has(code)) return code;
  }
  let n = 27;
  while (taken.has(`H${n}`)) n++;
  return `H${n}`;
}

const CODE_RE = /^[A-Za-z0-9._/-]{1,20}$/;

/** Normalise a code typed by the user, or say why it cannot be used. */
export function parseHydraulicCode(v: unknown): { error: string } | { code: string } {
  if (typeof v !== 'string' || !CODE_RE.test(v.trim())) {
    return { error: 'Code must be 1 to 20 letters, digits or . _ / -' };
  }
  return { code: v.trim().toUpperCase() };
}

/**
 * Check a trim range against the impeller's full diameter. Returns an error message,
 * or the range to store (max defaults to the full diameter).
 */
export function resolveTrimRange(
  fullDiameterMm: number,
  minIn: number | null | undefined,
  maxIn: number | null | undefined
): { error: string } | { minTrimMm: number | null; maxTrimMm: number } {
  const max = maxIn ?? fullDiameterMm;
  if (!Number.isFinite(max) || max <= 0) return { error: 'Maximum diameter must be a positive number' };
  if (max > fullDiameterMm) {
    return { error: `Maximum diameter cannot exceed the impeller's full diameter of ${fullDiameterMm} mm` };
  }
  if (minIn == null) return { minTrimMm: null, maxTrimMm: max };
  if (!Number.isFinite(minIn) || minIn <= 0) return { error: 'Minimum diameter must be a positive number' };
  if (minIn >= max) return { error: 'Minimum diameter must be smaller than the maximum' };
  return { minTrimMm: minIn, maxTrimMm: max };
}

export interface DefaultCandidate {
  id: string;
  status: string;
  isDefault: boolean;
  code: string;
}

/**
 * Which hydraulic should be the model's default. The current default stays unless it
 * is obsolete or gone; otherwise the first released one, else the first in development.
 * An obsolete hydraulic is never the default. Returns null when none qualifies.
 */
export function chooseDefault(hydraulics: DefaultCandidate[]): string | null {
  const usable = hydraulics.filter(h => h.status !== 'obsolete');
  const current = usable.find(h => h.isDefault);
  if (current) return current.id;
  const byCode = [...usable].sort((a, b) => a.code.localeCompare(b.code));
  return (byCode.find(h => h.status === 'released') ?? byCode[0])?.id ?? null;
}

/** The trim range a configured pump may use: the hydraulic's range where it sets one, else the model's. */
export function effectiveTrimLimits(
  model: { minImpellerMm: number; maxImpellerMm: number },
  hydraulic: { minTrimMm: number | null; maxTrimMm: number | null } | null | undefined
): { min_mm: number; max_mm: number } {
  const max = hydraulic?.maxTrimMm ?? model.maxImpellerMm;
  const min = hydraulic?.minTrimMm ?? model.minImpellerMm;
  // A model minimum above a small impeller's maximum would leave no range; fall back to 80 % of the maximum.
  return { min_mm: min < max ? min : Math.round(max * 0.8), max_mm: max };
}

/** Why a hydraulic cannot be chosen for a pump of this model, or null when it can. */
export function hydraulicChoiceProblem(
  hydraulic: { modelId: string; status: string } | null | undefined,
  modelId: string,
  alreadyChosen = false
): string | null {
  if (!hydraulic) return 'Impeller and volute combination not found';
  if (hydraulic.modelId !== modelId) return 'That impeller and volute combination belongs to a different pump model';
  if (hydraulic.status === 'obsolete' && !alreadyChosen) {
    return 'That impeller and volute combination is obsolete and cannot be chosen for a new selection';
  }
  return null;
}

export interface HydraulicCheckMessage {
  tier: 'warning' | 'advisory';
  code: string;
  message: string;
  suggestion?: string;
}

/** Validation messages about the chosen hydraulic of a configured pump. */
export function hydraulicMessages(
  hydraulic: { code: string; status: string; minTrimMm: number | null; maxTrimMm: number | null } | null | undefined,
  model: { minImpellerMm: number; maxImpellerMm: number },
  trimMm: number | null
): HydraulicCheckMessage[] {
  if (!hydraulic) return [];
  const out: HydraulicCheckMessage[] = [];
  if (hydraulic.status === 'obsolete') {
    out.push({
      tier: 'warning',
      code: 'HYDRAULIC_OBSOLETE',
      message: `Impeller and volute combination ${hydraulic.code} is obsolete.`,
      suggestion: 'Choose a released combination on the Hydraulic tab.',
    });
  } else if (hydraulic.status === 'development') {
    out.push({
      tier: 'advisory',
      code: 'HYDRAULIC_IN_DEVELOPMENT',
      message: `Impeller and volute combination ${hydraulic.code} is still in development and has not been released.`,
    });
  }
  const { min_mm, max_mm } = effectiveTrimLimits(model, hydraulic);
  if (trimMm !== null && (trimMm < min_mm || trimMm > max_mm)) {
    out.push({
      tier: 'warning',
      code: 'TRIM_OUTSIDE_HYDRAULIC_RANGE',
      message: `Impeller diameter ${trimMm} mm is outside the ${min_mm} to ${max_mm} mm range of combination ${hydraulic.code}.`,
      suggestion: 'Use Auto Trim on the Hydraulic tab or choose another combination.',
    });
  }
  return out;
}

/** The distinct models other than `modelId`, sorted by code. */
export function otherModels(modelId: string, models: Array<{ id: string; modelCode: string }>): Array<{ id: string; model_code: string }> {
  const seen = new Map<string, string>();
  for (const m of models) if (m.id !== modelId) seen.set(m.id, m.modelCode);
  return [...seen].map(([id, model_code]) => ({ id, model_code })).sort((a, b) => a.model_code.localeCompare(b.model_code));
}

// --- Data access -------------------------------------------------------------

async function loadModel(modelId: string) {
  const model = await prisma.pumpModel.findUnique({ where: { id: modelId }, include: { family: true } });
  if (!model) throw new ModelPartError(404, `Pump model not found: ${modelId}`);
  return model;
}

function num(v: unknown): number | null {
  return v === null || v === undefined ? null : Number(v);
}

/** The impellers, volutes and hydraulics of a model. */
export async function getHydraulics(modelId: string) {
  const model = await loadModel(modelId);
  const hydraulics = await prisma.modelHydraulic.findMany({
    where: { modelId },
    include: { _count: { select: { curveSets: true, configurations: true } } },
    orderBy: { code: 'asc' },
  });
  // The model's own impellers and volutes, plus any it pairs that another model owns.
  // Each lists the other models that use it, so a shared casting is visible as shared.
  const usage = { hydraulics: { select: { model: { select: { id: true, modelCode: true } } } }, model: { select: { id: true, modelCode: true } } } as const;
  const [impellers, volutes] = await Promise.all([
    prisma.impellerGeometry.findMany({
      where: { OR: [{ modelId }, { id: { in: hydraulics.map(h => h.impellerId) } }] },
      include: usage,
      orderBy: { createdAt: 'asc' },
    }),
    prisma.voluteGeometry.findMany({
      where: { OR: [{ modelId }, { id: { in: hydraulics.map(h => h.voluteId) } }] },
      include: usage,
      orderBy: { createdAt: 'asc' },
    }),
  ]);
  const sharing = (g: { modelId: string | null; model: { id: string; modelCode: string } | null; hydraulics: Array<{ model: { id: string; modelCode: string } }> }) => ({
    // Set when another model owns this impeller or volute
    owner_model: g.modelId && g.modelId !== modelId && g.model ? { id: g.model.id, model_code: g.model.modelCode } : null,
    // Every other model with a combination that uses it
    used_by_models: otherModels(modelId, g.hydraulics.map(h => h.model)),
  });

  return {
    model: {
      id: model.id,
      model_code: model.modelCode,
      hi_type_code: model.family.hiTypeCode,
      max_impeller_mm: num(model.maxImpellerMm),
      min_impeller_mm: num(model.minImpellerMm),
    },
    impellers: impellers.map(i => ({
      id: i.id,
      pattern_number: i.patternNumber,
      part_number: i.partNumber,
      revision: i.revision,
      full_diameter_mm: num(i.d2MaxMm),
      vanes: i.z,
      ...sharing(i),
    })),
    volutes: volutes.map(v => ({
      id: v.id,
      pattern_number: v.patternNumber,
      part_number: v.partNumber,
      kind: v.componentKind,
      volute_type: v.voluteType,
      ...sharing(v),
    })),
    hydraulics: hydraulics.map(h => ({
      id: h.id,
      code: h.code,
      name: h.name,
      impeller_id: h.impellerId,
      volute_id: h.voluteId,
      min_trim_mm: num(h.minTrimMm),
      max_trim_mm: num(h.maxTrimMm),
      status: h.status,
      is_default: h.isDefault,
      notes: h.notes,
      curve_sets: h._count.curveSets,
      configurations: h._count.configurations,
    })),
    // Every curve set of the model's sizes, to tie to a combination
    curve_sets: await listModelCurveSets(modelId),
  };
}

/** Make exactly one usable hydraulic the default (or none when all are obsolete). */
async function settleDefault(modelId: string, prefer?: string) {
  const all = await prisma.modelHydraulic.findMany({ where: { modelId } });
  const preferred = prefer ? all.find(h => h.id === prefer && h.status !== 'obsolete') : undefined;
  const chosen = preferred?.id ?? chooseDefault(all);
  await prisma.$transaction([
    prisma.modelHydraulic.updateMany({ where: { modelId, NOT: { id: chosen ?? '' } }, data: { isDefault: false } }),
    ...(chosen ? [prisma.modelHydraulic.update({ where: { id: chosen }, data: { isDefault: true } })] : []),
  ]);
}

export interface HydraulicInput {
  impeller_id?: unknown;
  volute_id?: unknown;
  code?: unknown;
  name?: unknown;
  min_trim_mm?: unknown;
  max_trim_mm?: unknown;
  status?: unknown;
  is_default?: unknown;
  notes?: unknown;
}

function optionalNumber(v: unknown, label: string): number | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new ModelPartError(400, `${label} must be a number`);
  return n;
}

function optionalText(v: unknown, label: string, max: number): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== 'string' || v.length > max) throw new ModelPartError(400, `${label} must be text of at most ${max} characters`);
  return v.trim() || null;
}

export async function createHydraulic(modelId: string, input: HydraulicInput) {
  await loadModel(modelId);
  if (typeof input.impeller_id !== 'string' || typeof input.volute_id !== 'string') {
    throw new ModelPartError(400, 'impeller_id and volute_id are required');
  }
  const [impeller, volute, existing] = await Promise.all([
    prisma.impellerGeometry.findUnique({ where: { id: input.impeller_id } }),
    prisma.voluteGeometry.findUnique({ where: { id: input.volute_id } }),
    prisma.modelHydraulic.findMany({ where: { modelId } }),
  ]);
  // An impeller or volute may belong to another model: models can share castings
  if (!impeller) throw new ModelPartError(400, 'The impeller was not found');
  if (!volute) throw new ModelPartError(400, 'The volute was not found');
  if (existing.some(h => h.impellerId === impeller.id && h.voluteId === volute.id)) {
    throw new ModelPartError(409, 'This impeller and volute are already paired on this model');
  }

  let code = nextHydraulicCode(existing.map(h => h.code));
  if (input.code !== undefined && input.code !== null && input.code !== '') {
    const parsed = parseHydraulicCode(input.code);
    if ('error' in parsed) throw new ModelPartError(400, parsed.error);
    code = parsed.code;
  }
  if (existing.some(h => h.code.toUpperCase() === code)) {
    throw new ModelPartError(409, `Code ${code} is already used on this model`);
  }

  const range = resolveTrimRange(
    Number(impeller.d2MaxMm),
    optionalNumber(input.min_trim_mm, 'Minimum diameter'),
    optionalNumber(input.max_trim_mm, 'Maximum diameter')
  );
  if ('error' in range) throw new ModelPartError(400, range.error);

  const status = input.status === undefined ? 'development' : input.status;
  if (!isHydraulicStatus(status)) {
    throw new ModelPartError(400, `status must be one of: ${HYDRAULIC_STATUSES.join(', ')}`);
  }

  const created = await prisma.modelHydraulic.create({
    data: {
      modelId,
      impellerId: impeller.id,
      voluteId: volute.id,
      code,
      name: optionalText(input.name, 'name', 100) ?? null,
      minTrimMm: range.minTrimMm,
      maxTrimMm: range.maxTrimMm,
      status,
      notes: optionalText(input.notes, 'notes', 2000) ?? null,
    },
  });
  await settleDefault(modelId, input.is_default === true ? created.id : undefined);
  return created.id;
}

export async function updateHydraulic(modelId: string, hydraulicId: string, input: HydraulicInput) {
  const hydraulic = await prisma.modelHydraulic.findUnique({
    where: { id: hydraulicId },
    include: { impeller: true },
  });
  if (!hydraulic || hydraulic.modelId !== modelId) throw new ModelPartError(404, `Hydraulic not found: ${hydraulicId}`);
  const data: Record<string, unknown> = {};

  if (input.code !== undefined) {
    const parsed = parseHydraulicCode(input.code);
    if ('error' in parsed) throw new ModelPartError(400, parsed.error);
    const clash = await prisma.modelHydraulic.findFirst({
      where: { modelId, code: { equals: parsed.code, mode: 'insensitive' }, NOT: { id: hydraulicId } },
    });
    if (clash) throw new ModelPartError(409, `Code ${parsed.code} is already used on this model`);
    data.code = parsed.code;
  }
  const name = optionalText(input.name, 'name', 100);
  if (name !== undefined) data.name = name;
  const notes = optionalText(input.notes, 'notes', 2000);
  if (notes !== undefined) data.notes = notes;

  if (input.min_trim_mm !== undefined || input.max_trim_mm !== undefined) {
    const min = optionalNumber(input.min_trim_mm, 'Minimum diameter');
    const max = optionalNumber(input.max_trim_mm, 'Maximum diameter');
    const range = resolveTrimRange(
      Number(hydraulic.impeller.d2MaxMm),
      min === undefined ? (hydraulic.minTrimMm === null ? null : Number(hydraulic.minTrimMm)) : min,
      max === undefined ? (hydraulic.maxTrimMm === null ? null : Number(hydraulic.maxTrimMm)) : max
    );
    if ('error' in range) throw new ModelPartError(400, range.error);
    data.minTrimMm = range.minTrimMm;
    data.maxTrimMm = range.maxTrimMm;
  }

  if (input.status !== undefined) {
    if (!isHydraulicStatus(input.status)) {
      throw new ModelPartError(400, `status must be one of: ${HYDRAULIC_STATUSES.join(', ')}`);
    }
    data.status = input.status;
  }

  await prisma.modelHydraulic.update({ where: { id: hydraulicId }, data });
  await settleDefault(modelId, input.is_default === true ? hydraulicId : undefined);
}

export async function deleteHydraulic(modelId: string, hydraulicId: string) {
  const hydraulic = await prisma.modelHydraulic.findUnique({
    where: { id: hydraulicId },
    include: { _count: { select: { configurations: true } } },
  });
  if (!hydraulic || hydraulic.modelId !== modelId) throw new ModelPartError(404, `Hydraulic not found: ${hydraulicId}`);
  if (hydraulic._count.configurations > 0) {
    throw new ModelPartError(
      409,
      `This hydraulic is used by ${hydraulic._count.configurations} configured pump${hydraulic._count.configurations === 1 ? '' : 's'}. Mark it obsolete instead of deleting it.`
    );
  }
  await prisma.modelHydraulic.delete({ where: { id: hydraulicId } });
  await settleDefault(modelId);
}

/** The default hydraulic of a model, if it has a usable one. */
export async function defaultHydraulicId(modelId: string): Promise<string | null> {
  const h = await prisma.modelHydraulic.findFirst({
    where: { modelId, isDefault: true, status: { not: 'obsolete' } },
    select: { id: true },
  });
  return h?.id ?? null;
}

/** Throws unless the hydraulic can be chosen for a pump of this model. */
export async function assertHydraulicChoice(hydraulicId: unknown, modelId: string, currentId?: string | null) {
  if (typeof hydraulicId !== 'string' || !UUID.test(hydraulicId)) {
    throw new ModelPartError(400, 'hydraulic_id must be a valid UUID or null');
  }
  const hydraulic = await prisma.modelHydraulic.findUnique({ where: { id: hydraulicId } });
  const problem = hydraulicChoiceProblem(hydraulic, modelId, hydraulicId === currentId);
  if (problem) throw new ModelPartError(hydraulic ? 400 : 404, problem);
}

/** Find impellers or volutes of other models by pattern or part number, to pair on this model. */
export async function searchHydraulicParts(kind: unknown, q: unknown, excludeModelId: unknown) {
  const term = typeof q === 'string' ? q.trim() : '';
  if (term.length < 2) return { items: [] };
  const where = {
    ...(typeof excludeModelId === 'string' && UUID.test(excludeModelId) ? { NOT: { modelId: excludeModelId } } : {}),
    OR: [
      { patternNumber: { contains: term, mode: 'insensitive' as const } },
      { partNumber: { contains: term, mode: 'insensitive' as const } },
    ],
  };
  const include = { model: { select: { modelCode: true } } } as const;
  if (kind === 'impeller') {
    const rows = await prisma.impellerGeometry.findMany({ where, include, take: 20, orderBy: { patternNumber: 'asc' } });
    return { items: rows.map(r => ({ id: r.id, pattern_number: r.patternNumber, part_number: r.partNumber, model_code: r.model?.modelCode ?? null, full_diameter_mm: num(r.d2MaxMm), kind: 'impeller' })) };
  }
  if (kind === 'volute') {
    const rows = await prisma.voluteGeometry.findMany({ where, include, take: 20, orderBy: { patternNumber: 'asc' } });
    return { items: rows.map(r => ({ id: r.id, pattern_number: r.patternNumber, part_number: r.partNumber, model_code: r.model?.modelCode ?? null, full_diameter_mm: null, kind: r.componentKind })) };
  }
  throw new ModelPartError(400, 'kind must be impeller or volute');
}
