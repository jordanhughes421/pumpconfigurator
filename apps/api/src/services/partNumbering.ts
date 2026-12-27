// Part numbering — a user-configurable pattern that part numbers are generated from.
//
// A scheme is an ordered list of segments joined by a separator. The pure functions
// at the top hold the rules; the functions below load, save and generate.

import { prisma } from '../lib/prisma.js';
import { ModelPartError } from './modelParts.js';


// --- Pure rules --------------------------------------------------------------

export const SEGMENT_TYPES = ['model', 'hi_type', 'item', 'material', 'sequence', 'text'] as const;
export type SegmentType = (typeof SEGMENT_TYPES)[number];

export interface Segment {
  type: SegmentType;
  /** text: the fixed characters */
  value?: string;
  /** sequence and item: pad with leading zeros to this many digits */
  length?: number;
}

export interface Scheme {
  segments: Segment[];
  separator: string;
}

/** Used until an admin saves a scheme: model, item code, material code. */
export const BUILT_IN_SCHEME: Scheme = {
  segments: [{ type: 'model' }, { type: 'item', length: 4 }, { type: 'material' }],
  separator: '-',
};

export const DEFAULT_SCOPE = 'default';
const MAX_SEGMENTS = 8;
const MAX_NUMBER_LENGTH = 100;
const SEPARATORS = ['', '-', '.', '/', '_', ' '];
const TEXT_RE = /^[A-Za-z0-9._/-]{1,20}$/;

/** Validate a scheme sent by a client. Returns an error message or the cleaned scheme. */
export function parseScheme(segmentsIn: unknown, separatorIn: unknown): { error: string } | { scheme: Scheme } {
  if (!Array.isArray(segmentsIn) || segmentsIn.length === 0) {
    return { error: 'A pattern needs at least one segment' };
  }
  if (segmentsIn.length > MAX_SEGMENTS) {
    return { error: `A pattern can have at most ${MAX_SEGMENTS} segments` };
  }
  const separator = separatorIn === undefined || separatorIn === null ? '-' : separatorIn;
  if (typeof separator !== 'string' || !SEPARATORS.includes(separator)) {
    return { error: 'Separator must be one of: none, - . / _ or a space' };
  }

  const segments: Segment[] = [];
  for (const raw of segmentsIn as Partial<Segment>[]) {
    if (!raw || typeof raw.type !== 'string' || !(SEGMENT_TYPES as readonly string[]).includes(raw.type)) {
      return { error: `Unknown segment type: ${String(raw?.type)}` };
    }
    const seg: Segment = { type: raw.type as SegmentType };
    if (seg.type === 'text') {
      if (typeof raw.value !== 'string' || !TEXT_RE.test(raw.value)) {
        return { error: 'Fixed text must be 1 to 20 letters, digits or . _ / -' };
      }
      seg.value = raw.value;
    }
    if (seg.type === 'sequence' || seg.type === 'item') {
      if (raw.length !== undefined && raw.length !== null) {
        if (typeof raw.length !== 'number' || !Number.isInteger(raw.length) || raw.length < 1 || raw.length > 10) {
          return { error: 'Digits must be a whole number from 1 to 10' };
        }
        seg.length = raw.length;
      } else if (seg.type === 'sequence') {
        seg.length = 6;
      }
    }
    segments.push(seg);
  }

  if (segments.filter(s => s.type === 'sequence').length > 1) {
    return { error: 'A pattern can have only one running number' };
  }
  const uniqueness = uniquenessProblem({ segments, separator });
  if (uniqueness) return { error: uniqueness };
  return { scheme: { segments, separator } };
}

/**
 * A pattern can tell the parts of one model apart only if it has a running number, or
 * names the item and the material. Returns what is missing, or null.
 */
export function uniquenessProblem(scheme: Scheme): string | null {
  const types = new Set(scheme.segments.map(s => s.type));
  if (types.has('sequence')) return null;
  const missing = (['item', 'material'] as const).filter(t => !types.has(t));
  if (missing.length === 0) return null;
  const names = { item: 'item code', material: 'material code' };
  return `This pattern would give different parts the same number. Add ${missing.map(m => names[m]).join(', ')}, or a running number.`;
}

/**
 * A pattern without the model code or a running number (for example pump type, item,
 * material) gives the same number to the same part type and material on every model.
 * That is right for a part the models share, and a clash for parts that differ.
 */
export function numbersRepeatAcrossModels(scheme: Scheme): boolean {
  const types = new Set(scheme.segments.map(s => s.type));
  return !types.has('sequence') && !types.has('model');
}

/** The first of base-2, base-3, ... that is not taken. Used when a number is already in use. */
export function nextFreeNumber(base: string, taken: ReadonlySet<string>, separator: string): string {
  const sep = separator === ' ' || separator === '' ? '-' : separator;
  const stem = base.slice(0, MAX_NUMBER_LENGTH - 5);
  for (let n = 2; ; n++) {
    const candidate = `${stem}${sep}${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

export const CLASH_CHOICES = ['share', 'suffix'] as const;
export type ClashChoice = (typeof CLASH_CHOICES)[number];

export interface NumberContext {
  modelCode: string;
  hiTypeCode: string;
  /** componentDefinition.itemCode, or null to derive one from the display order */
  itemCode: string | null;
  displayOrder: number;
  /** material.shortCode, or null to use the material code */
  materialShortCode: string | null;
  materialCode: string;
  sequence?: number;
}

/** Characters that are safe in a part number; everything else is dropped. */
function clean(value: string): string {
  return value.replace(/[^A-Za-z0-9._/-]/g, '').toUpperCase();
}

/** The item code of a part type: its own code, or its display order times ten. */
export function effectiveItemCode(itemCode: string | null, displayOrder: number, length?: number): string {
  const base = itemCode && clean(itemCode) ? clean(itemCode) : String(displayOrder * 10);
  return /^\d+$/.test(base) ? base.padStart(length ?? 4, '0') : base;
}

export function effectiveMaterialCode(shortCode: string | null, materialCode: string): string {
  return shortCode && clean(shortCode) ? clean(shortCode) : clean(materialCode);
}

/** Build one part number from a scheme. */
export function formatPartNumber(scheme: Scheme, ctx: NumberContext): string {
  const pieces = scheme.segments.map(seg => {
    switch (seg.type) {
      case 'model': return clean(ctx.modelCode);
      case 'hi_type': return clean(ctx.hiTypeCode);
      case 'item': return effectiveItemCode(ctx.itemCode, ctx.displayOrder, seg.length);
      case 'material': return effectiveMaterialCode(ctx.materialShortCode, ctx.materialCode);
      case 'sequence': return String(ctx.sequence ?? 1).padStart(seg.length ?? 6, '0');
      case 'text': return seg.value ?? '';
    }
  });
  return pieces.filter(p => p.length > 0).join(scheme.separator).slice(0, MAX_NUMBER_LENGTH);
}

/** Numbers that appear more than once in a list. */
export function findDuplicates(numbers: string[]): string[] {
  const seen = new Set<string>();
  const dupes = new Set<string>();
  for (const n of numbers) {
    if (seen.has(n)) dupes.add(n);
    seen.add(n);
  }
  return [...dupes];
}

// --- Data access -------------------------------------------------------------

function toScheme(row: { segments: unknown; separator: string }): Scheme {
  return { segments: row.segments as Segment[], separator: row.separator };
}

/** The scheme that applies to an HI type: its own, else the default, else the built-in one. */
export async function resolveScheme(hiTypeCode?: string | null) {
  if (hiTypeCode) {
    const own = await prisma.numberingScheme.findFirst({ where: { scope: hiTypeCode } });
    if (own) return { scope: own.scope, source: 'pump_type' as const, scheme: toScheme(own), nextSequence: own.nextSequence };
  }
  const def = await prisma.numberingScheme.findFirst({ where: { scope: DEFAULT_SCOPE } });
  if (def) return { scope: def.scope, source: 'default' as const, scheme: toScheme(def), nextSequence: def.nextSequence };
  return { scope: DEFAULT_SCOPE, source: 'built_in' as const, scheme: BUILT_IN_SCHEME, nextSequence: 1 };
}

export async function listSchemes() {
  const rows = await prisma.numberingScheme.findMany({ orderBy: { scope: 'asc' } });
  const def = rows.find(r => r.scope === DEFAULT_SCOPE);
  return {
    default: def
      ? { ...toScheme(def), saved: true, next_sequence: def.nextSequence }
      : { ...BUILT_IN_SCHEME, saved: false, next_sequence: 1 },
    overrides: rows
      .filter(r => r.scope !== DEFAULT_SCOPE)
      .map(r => ({ scope: r.scope, ...toScheme(r), next_sequence: r.nextSequence })),
    segment_types: SEGMENT_TYPES,
  };
}

export async function saveScheme(scope: string, scheme: Scheme) {
  const data = { segments: scheme.segments as object[], separator: scheme.separator };
  const saved = await prisma.numberingScheme.updateMany({ where: { scope }, data });
  if (saved.count === 0) await prisma.numberingScheme.create({ data: { scope, ...data } });
}

export async function deleteScheme(scope: string) {
  await prisma.numberingScheme.deleteMany({ where: { scope } });
}

/** Every (model part, allowed material) pair of a model that should have a part. */
async function loadCandidates(modelId: string) {
  const model = await prisma.pumpModel.findUnique({ where: { id: modelId }, include: { family: true } });
  if (!model) throw new ModelPartError(404, `Pump model not found: ${modelId}`);

  const parts = await prisma.modelPart.findMany({
    where: { modelId, usage: { not: 'not_used' } },
    include: {
      componentDef: { include: { materialOptions: { include: { material: true } } } },
      materials: { include: { material: true } },
      parts: true,
    },
  });
  parts.sort((a, b) => a.componentDef.displayOrder - b.componentDef.displayOrder);

  const candidates = parts.flatMap(part => {
    const materials = (part.materialsCustomized ? part.materials : part.componentDef.materialOptions)
      .map(o => o.material)
      .sort((a, b) => a.materialCode.localeCompare(b.materialCode));
    return materials.map(material => ({
      modelPartId: part.id,
      materialId: material.id,
      existing: part.parts.find(p => p.materialId === material.id && p.variant === '') ?? null,
      ctx: {
        modelCode: model.modelCode,
        hiTypeCode: model.family.hiTypeCode,
        itemCode: part.componentDef.itemCode,
        displayOrder: part.componentDef.displayOrder,
        materialShortCode: material.shortCode,
        materialCode: material.materialCode,
      } satisfies NumberContext,
      label: `${part.componentDef.displayName}, ${material.materialCode}`,
    }));
  });
  return { model, candidates };
}

/**
 * What a scheme would produce for a model, without saving anything. With no model,
 * the first model that has a parts list is used.
 */
export async function previewScheme(scheme: Scheme, modelId?: string | null) {
  let id = modelId ?? null;
  if (!id) {
    const anyPart = await prisma.modelPart.findFirst({ select: { modelId: true } });
    id = anyPart?.modelId ?? null;
  }
  if (!id) {
    return { model: null, samples: [], total: 0, duplicates: [], repeats_across_models: numbersRepeatAcrossModels(scheme), in_use_elsewhere: 0 };
  }
  const { model, candidates } = await loadCandidates(id);
  const numbers = candidates.map((c, i) => formatPartNumber(scheme, { ...c.ctx, sequence: i + 1 }));
  const elsewhere = await prisma.part.count({
    where: { generatedNumber: { in: numbers }, modelPart: { modelId: { not: model.id } } },
  });
  return {
    model: { id: model.id, model_code: model.modelCode },
    samples: candidates.slice(0, 8).map((c, i) => ({ part: c.label, number: numbers[i] })),
    total: candidates.length,
    duplicates: findDuplicates(numbers),
    repeats_across_models: numbersRepeatAcrossModels(scheme),
    /** How many of these numbers a part of another model already has */
    in_use_elsewhere: elsewhere,
  };
}

export interface NumberClash {
  part: string;
  number: string;
  /** The model whose part already has the number, when it is the same material */
  model_code: string | null;
  can_share: boolean;
}

/** Thrown when numbers are already in use and the caller has not said what to do. */
export class NumberClashError extends ModelPartError {
  constructor(message: string, public clashes: NumberClash[]) {
    super(409, message);
  }
}

/**
 * Create the missing parts of a model, one per used model part and allowed material,
 * and number them from the scheme. Existing parts keep their numbers.
 *
 * A number another model's part already has is never reused silently. Without
 * `onClash` nothing is created and the clashes are reported. With "share" the new part
 * uses the existing part (same material only); with "suffix" it gets the number with
 * -2, -3, ... added.
 */
export async function generatePartNumbers(
  modelId: string,
  onClash?: ClashChoice
): Promise<{ created: number; shared: number; suffixed: number }> {
  const { model, candidates } = await loadCandidates(modelId);
  const todo = candidates.filter(c => !c.existing);
  if (todo.length === 0) return { created: 0, shared: 0, suffixed: 0 };

  const resolved = await resolveScheme(model.family.hiTypeCode);
  const usesSequence = resolved.scheme.segments.some(s => s.type === 'sequence');

  return prisma.$transaction(async tx => {
    let sequence = resolved.nextSequence;
    if (usesSequence) {
      // Reserve the run of numbers; the row exists because a sequence scheme must be saved
      const { id } = await tx.numberingScheme.findFirstOrThrow({ where: { scope: resolved.scope }, select: { id: true } });
      const row = await tx.numberingScheme.update({
        where: { id },
        data: { nextSequence: { increment: todo.length } },
      });
      sequence = row.nextSequence - todo.length;
    }

    const rows = todo.map((c, i) => ({
      modelPartId: c.modelPartId,
      materialId: c.materialId,
      generatedNumber: formatPartNumber(resolved.scheme, { ...c.ctx, sequence: sequence + i }),
      sharedPartId: null as string | null,
      label: c.label,
    }));

    const numbers = rows.map(r => r.generatedNumber);
    const internal = findDuplicates(numbers);
    if (internal.length > 0) {
      throw new ModelPartError(
        409,
        `The numbering pattern would give ${internal.length} number${internal.length === 1 ? '' : 's'} to more than one part of this model (${internal.slice(0, 3).join(', ')}${internal.length > 3 ? ', ...' : ''}). Change the pattern or the item and material codes, then try again.`
      );
    }

    const taken = await tx.part.findMany({
      where: { generatedNumber: { in: numbers } },
      include: { modelPart: { include: { model: true } } },
    });
    const takenByNumber = new Map(taken.map(t => [t.generatedNumber, t]));
    const clashing = rows.filter(r => takenByNumber.has(r.generatedNumber));
    let shared = 0;

    if (clashing.length > 0) {
      const canShare = (r: (typeof rows)[number]) => {
        const t = takenByNumber.get(r.generatedNumber)!;
        return t.materialId === r.materialId && t.modelPart.modelId !== modelId;
      };
      if (!onClash) {
        const clashes: NumberClash[] = clashing.map(r => {
          const t = takenByNumber.get(r.generatedNumber)!;
          return { part: r.label, number: r.generatedNumber, model_code: t.modelPart.model.modelCode, can_share: canShare(r) };
        });
        const first = clashes[0];
        throw new NumberClashError(
          `${clashes.length} number${clashes.length === 1 ? ' is' : 's are'} already in use, for example ${first.number} on model ${first.model_code}. Nothing was numbered.`,
          clashes
        );
      }

      // Numbers in use anywhere that start like a clashing number, so a suffix is free
      const used = new Set(numbers);
      for (const r of clashing) {
        const like = await tx.part.findMany({
          where: { generatedNumber: { startsWith: r.generatedNumber.slice(0, MAX_NUMBER_LENGTH - 5) } },
          select: { generatedNumber: true },
        });
        like.forEach(l => used.add(l.generatedNumber));
      }
      for (const r of clashing) {
        const t = takenByNumber.get(r.generatedNumber)!;
        if (onClash === 'share' && canShare(r)) {
          // The existing part supplies the number; this row only records the use
          r.sharedPartId = t.sharedPartId ?? t.id;
          shared++;
        }
        r.generatedNumber = nextFreeNumber(r.generatedNumber, used, resolved.scheme.separator);
        used.add(r.generatedNumber);
      }
    }

    await tx.part.createMany({
      data: rows.map(({ label: _label, ...r }) => r),
    });
    return { created: rows.length, shared, suffixed: clashing.length - shared };
  });
}

export interface PartNumberUpdate {
  external_number?: unknown;
  pattern_number?: unknown;
  revision?: unknown;
  notes?: unknown;
}

export async function updatePartNumber(partId: string, input: PartNumberUpdate) {
  const part = await prisma.part.findUnique({ where: { id: partId }, include: { modelPart: true } });
  if (!part) throw new ModelPartError(404, `Part not found: ${partId}`);
  const data: Record<string, unknown> = {};

  if (input.external_number !== undefined) {
    const v = input.external_number;
    if (v !== null && (typeof v !== 'string' || v.trim().length > 100)) {
      throw new ModelPartError(400, 'external_number must be text of at most 100 characters');
    }
    data.externalNumber = typeof v === 'string' && v.trim() ? v.trim() : null;
  }
  if (input.pattern_number !== undefined) {
    const v = input.pattern_number;
    if (v !== null && (typeof v !== 'string' || v.trim().length > 50)) {
      throw new ModelPartError(400, 'pattern_number must be text of at most 50 characters');
    }
    data.patternNumber = typeof v === 'string' && v.trim() ? v.trim() : null;
  }
  if (input.revision !== undefined) {
    const v = input.revision;
    if (typeof v !== 'string' || !/^[A-Za-z0-9.]{1,10}$/.test(v.trim())) {
      throw new ModelPartError(400, 'revision must be 1 to 10 letters or digits');
    }
    data.revision = v.trim().toUpperCase();
  }
  if (input.notes !== undefined) {
    if (input.notes !== null && typeof input.notes !== 'string') {
      throw new ModelPartError(400, 'notes must be text');
    }
    data.notes = input.notes || null;
  }

  // A part that uses another model's part is edited on that part, so every model sees the change
  await prisma.part.update({ where: { id: part.sharedPartId ?? partId }, data });
  return part.modelPart.modelId;
}
