// Version control for a model's engineering data: the model's own data and sizes, the
// parts list with allowed materials and part numbers, constructions, impeller and
// volute combinations, miscellaneous items and performance curves.
//
// A revision is a complete snapshot of that data with who recorded it, when and why.
// Two revisions (or a revision and the data as it stands) can be compared item by
// item, and a revision can be restored section by section. Restoring first records
// any unrecorded changes, so nothing is lost.
//
// The pure functions at the top hold the rules; the functions below load and save.

import { Prisma, PrismaClient } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { ModelPartError } from './modelParts.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// --- Pure rules --------------------------------------------------------------

type Value = string | number | boolean | null;

export interface ModelSnapshot {
  v: 1;
  model: Record<string, Value>;
  sizes: Array<{ id: string; size_designation: string } & Record<string, Value>>;
  parts: Array<{
    id: string;
    component_key: string;
    name: string;
    usage: string;
    quantity: number;
    spare_class: string | null;
    /** BABA origin; absent in revisions recorded before it existed. The part's cost is internal and never recorded here. */
    is_domestic?: boolean | null;
    materials_customized: boolean;
    materials: { material_id: string; material_code: string; is_default: boolean; is_standard: boolean }[];
    numbers: {
      part_id: string; material_id: string; material_code: string; generated_number: string;
      external_number: string | null; pattern_number: string | null; revision: string; shared_part_id: string | null;
      /** Drawings and documents of the part; absent in revisions recorded before they existed */
      documents?: { kind: string; number: string | null; title: string | null; url: string | null; revision: string | null }[];
    }[];
  }>;
  constructions: Array<{
    id: string; code: string; name: string; description: string | null; is_default: boolean;
    materials: { model_part_id: string; component_key: string; material_id: string; material_code: string }[];
  }>;
  hydraulics: Array<{
    id: string; code: string; name: string | null; impeller_id: string; impeller: string; volute_id: string; volute: string;
    min_trim_mm: number | null; max_trim_mm: number | null; status: string; is_default: boolean;
  }>;
  misc: Array<{
    id: string; part_number: string | null; description: string; material: string | null; quantity: number;
    unit: string; unit_price: number | null; notes: string | null; sort_order: number;
  }>;
  /** Outline dimensions with a value; absent in revisions recorded before they existed */
  dimensions?: Array<{ key: string; label: string; kind: string; value_mm: number | null; value_text: string | null; sort_order: number }>;
  /** Wetted areas per size for NSF 372; absent in older revisions */
  wetted_areas?: Array<{ size_id: string; size: string; component_key: string; area_cm2: number; source: string }>;
  /** Data sheet formats chosen for the model; null = the defaults of the pump type. Absent in older revisions. */
  data_sheet_formats?: string[] | null;
  curves: Array<{
    id: string; size_id: string; size: string; speed_rpm: number; impeller_diameter_mm: number; source: string;
    is_reference: boolean; hydraulic_id: string | null; hydraulic_code: string | null;
    curves: { curve_type: string; representation: string; data: unknown }[];
  }>;
}

export const SECTIONS = ['model', 'parts', 'numbers', 'constructions', 'hydraulics', 'misc', 'dimensions', 'curves'] as const;
export type Section = (typeof SECTIONS)[number];

export const SECTION_LABELS: Record<Section, string> = {
  model: 'Model data and sizes',
  parts: 'Parts and materials',
  numbers: 'Part numbers',
  constructions: 'Constructions',
  hydraulics: 'Impeller and volute combinations',
  misc: 'Miscellaneous items',
  dimensions: 'Dimensions and data sheet formats',
  curves: 'Performance curves',
};

export interface ModelChange {
  section: Section;
  where: string;
  what: string;
  before: Value;
  after: Value;
  /** Physical quantity of a number, so the screen can show it in the chosen units */
  quantity?: 'flow' | 'head' | 'length' | 'power' | 'money' | 'temp' | 'pressure' | 'mass';
}

type Quantity = ModelChange['quantity'];
type FieldSpec = [key: string, label: string, quantity?: Quantity];

const MODEL_FIELDS: FieldSpec[] = [
  ['model_code', 'Model code'], ['frame_size', 'Frame size'],
  ['suction_size_mm', 'Suction size', 'length'], ['discharge_size_mm', 'Discharge size', 'length'],
  ['max_impeller_mm', 'Largest impeller', 'length'], ['min_impeller_mm', 'Smallest impeller', 'length'],
  ['rated_speed_rpm', 'Rated speed'], ['min_stages', 'Fewest stages'], ['max_stages', 'Most stages'],
  ['max_power_kw', 'Largest power', 'power'], ['max_temperature_c', 'Highest temperature', 'temp'],
  ['max_pressure_bar', 'Highest pressure', 'pressure'], ['weight_kg', 'Weight', 'mass'],
  ['doe_class', 'DOE class'], ['doe_basic_model', 'DOE basic model'], ['pei_cl', 'PEIcl'], ['pei_vl', 'PEIvl'],
  ['manufactured_in_us', 'Made in the US'],
];
const SIZE_FIELDS: FieldSpec[] = [
  ['size_designation', 'Size'], ['impeller_diameter_mm', 'Impeller diameter', 'length'], ['num_stages', 'Stages'],
  ['rated_flow_m3h', 'Rated flow', 'flow'], ['rated_head_m', 'Rated head', 'head'], ['rated_efficiency', 'Rated efficiency, %'],
  ['rated_power_kw', 'Rated power', 'power'], ['rated_npshr_m', 'Rated NPSH required', 'head'],
  ['min_flow_m3h', 'Lowest flow', 'flow'], ['max_flow_m3h', 'Highest flow', 'flow'], ['speed_rpm', 'Speed'],
  ['doe_basic_model', 'DOE basic model'], ['pei_cl', 'PEIcl'], ['pei_vl', 'PEIvl'],
];
const PART_FIELDS: FieldSpec[] = [['usage', 'Use'], ['quantity', 'Quantity per pump'], ['spare_class', 'Spare class'], ['is_domestic', 'US origin']];
const NUMBER_FIELDS: FieldSpec[] = [['external_number', 'Part number'], ['pattern_number', 'Pattern number'], ['revision', 'Part revision']];
const CONSTRUCTION_FIELDS: FieldSpec[] = [['name', 'Name'], ['description', 'Description'], ['is_default', 'Default']];
const HYDRAULIC_FIELDS: FieldSpec[] = [
  ['name', 'Name'], ['impeller', 'Impeller'], ['volute', 'Volute'], ['min_trim_mm', 'Smallest diameter', 'length'],
  ['max_trim_mm', 'Largest diameter', 'length'], ['status', 'Status'], ['is_default', 'Default'],
];
const MISC_FIELDS: FieldSpec[] = [
  ['part_number', 'Part number'], ['material', 'Material'], ['quantity', 'Quantity'], ['unit', 'Unit'],
  ['unit_price', 'Unit price', 'money'], ['notes', 'Notes'],
];

/** JSON with object keys in a fixed order, so data read back from the database compares equal. */
export function canonical(v: unknown): string {
  return JSON.stringify(v, (_k, val) =>
    val && typeof val === 'object' && !Array.isArray(val)
      ? Object.fromEntries(Object.entries(val as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : val);
}

function show(v: unknown): Value {
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (v === undefined) return null;
  return v as Value;
}

function fieldChanges(section: Section, where: string, a: Record<string, unknown>, b: Record<string, unknown>, fields: FieldSpec[]): ModelChange[] {
  const out: ModelChange[] = [];
  for (const [key, what, quantity] of fields) {
    if ((a[key] ?? null) !== (b[key] ?? null)) out.push({ section, where, what, before: show(a[key]), after: show(b[key]), quantity });
  }
  return out;
}

/** Walk two keyed lists: items only in `after` are added, only in `before` removed, in both compared. */
function eachPair<T>(
  before: T[], after: T[], key: (t: T) => string,
  on: { added: (t: T) => void; removed: (t: T) => void; both: (a: T, b: T) => void },
) {
  const old = new Map(before.map(t => [key(t), t]));
  const seen = new Set<string>();
  for (const t of after) {
    const k = key(t);
    seen.add(k);
    const was = old.get(k);
    if (was) on.both(was, t); else on.added(t);
  }
  for (const t of before) if (!seen.has(key(t))) on.removed(t);
}

const materialList = (ms: { material_code: string; is_default: boolean }[]) =>
  ms.map(m => m.material_code).sort().join(', ') || 'none';

/** Exactly what differs between two states of a model's engineering data. */
export function compareModelSnapshots(before: ModelSnapshot, after: ModelSnapshot): ModelChange[] {
  const out: ModelChange[] = [];
  const add = (section: Section, where: string, what: string, b: Value, a: Value, quantity?: Quantity) =>
    out.push({ section, where, what, before: b, after: a, quantity });

  out.push(...fieldChanges('model', 'Model', before.model, after.model, MODEL_FIELDS));
  eachPair(before.sizes, after.sizes, s => s.id, {
    added: s => add('model', `Size ${s.size_designation}`, 'Size added', null, s.size_designation),
    removed: s => add('model', `Size ${s.size_designation}`, 'Size removed', s.size_designation, null),
    both: (a, b) => out.push(...fieldChanges('model', `Size ${b.size_designation}`, a, b, SIZE_FIELDS)),
  });

  eachPair(before.parts, after.parts, p => p.component_key, {
    added: p => add('parts', p.name, 'Part added to the model', null, p.usage),
    removed: p => add('parts', p.name, 'Part removed from the model', p.usage, null),
    both: (a, b) => {
      out.push(...fieldChanges('parts', b.name, a, b, PART_FIELDS));
      if (a.materials_customized !== b.materials_customized || materialList(a.materials) !== materialList(b.materials)) {
        add('parts', b.name, 'Allowed materials',
          a.materials_customized ? materialList(a.materials) : 'Materials of the pump type',
          b.materials_customized ? materialList(b.materials) : 'Materials of the pump type');
      }
      const def = (p: typeof a) => p.materials.find(m => m.is_default)?.material_code ?? null;
      if (a.materials_customized && b.materials_customized && def(a) !== def(b)) add('parts', b.name, 'Default material', def(a), def(b));
      eachPair(a.numbers, b.numbers, n => n.material_id, {
        added: n => add('numbers', `${b.name}, ${n.material_code}`, 'Part number created', null, n.external_number ?? n.generated_number),
        removed: n => add('numbers', `${b.name}, ${n.material_code}`, 'Part number removed', n.external_number ?? n.generated_number, null),
        both: (x, y) => {
          const where = `${b.name}, ${y.material_code}`;
          // A typed number replaces the generated one, so compare what is shown
          const shown = (n: typeof x) => ({ ...n, external_number: n.external_number ?? n.generated_number });
          out.push(...fieldChanges('numbers', where, shown(x), shown(y), NUMBER_FIELDS));
          const docs = (n: typeof x) => (n.documents ?? []).map(d => [d.number ?? d.title ?? d.url, d.revision && `rev ${d.revision}`].filter(Boolean).join(' ')).join(', ') || null;
          if (x.documents && y.documents && canonical(x.documents) !== canonical(y.documents)) add('numbers', where, 'Drawings and documents', docs(x), docs(y));
          if (x.shared_part_id !== y.shared_part_id) add('numbers', where, 'Shared with another model', x.shared_part_id ? 'Yes' : 'No', y.shared_part_id ? 'Yes' : 'No');
        },
      });
    },
  });

  if (before.wetted_areas && after.wetted_areas) {
    const where = (a: { component_key: string; size: string }) => `${a.component_key.replace(/_/g, ' ')}, size ${a.size}`;
    eachPair(before.wetted_areas, after.wetted_areas, a => `${a.size_id}|${a.component_key}`, {
      added: a => add('parts', where(a), 'Wetted area', null, `${a.area_cm2} cm²`),
      removed: a => add('parts', where(a), 'Wetted area', `${a.area_cm2} cm²`, null),
      both: (a, b) => { if (a.area_cm2 !== b.area_cm2) add('parts', where(b), 'Wetted area', `${a.area_cm2} cm²`, `${b.area_cm2} cm²`); },
    });
  }

  eachPair(before.constructions, after.constructions, c => c.code, {
    added: c => add('constructions', `Construction ${c.code}`, 'Construction added', null, c.name),
    removed: c => add('constructions', `Construction ${c.code}`, 'Construction removed', c.name, null),
    both: (a, b) => {
      const where = `Construction ${b.code}`;
      out.push(...fieldChanges('constructions', where, a, b, CONSTRUCTION_FIELDS));
      eachPair(a.materials, b.materials, m => m.component_key, {
        added: m => add('constructions', where, `Material of ${m.component_key.replace(/_/g, ' ')}`, null, m.material_code),
        removed: m => add('constructions', where, `Material of ${m.component_key.replace(/_/g, ' ')}`, m.material_code, null),
        both: (x, y) => { if (x.material_id !== y.material_id) add('constructions', where, `Material of ${y.component_key.replace(/_/g, ' ')}`, x.material_code, y.material_code); },
      });
    },
  });

  eachPair(before.hydraulics, after.hydraulics, h => h.code, {
    added: h => add('hydraulics', `Combination ${h.code}`, 'Combination added', null, `${h.impeller} in ${h.volute}`),
    removed: h => add('hydraulics', `Combination ${h.code}`, 'Combination removed', `${h.impeller} in ${h.volute}`, null),
    both: (a, b) => out.push(...fieldChanges('hydraulics', `Combination ${b.code}`, a, b, HYDRAULIC_FIELDS)),
  });

  eachPair(before.misc, after.misc, m => m.id, {
    added: m => add('misc', m.description, 'Item added', null, `${m.quantity} ${m.unit}`),
    removed: m => add('misc', m.description, 'Item removed', `${m.quantity} ${m.unit}`, null),
    both: (a, b) => {
      if (a.description !== b.description) add('misc', b.description, 'Description', a.description, b.description);
      out.push(...fieldChanges('misc', b.description, a, b, MISC_FIELDS));
    },
  });

  // Revisions recorded before dimensions existed say nothing about them, so there is nothing to compare
  if (before.dimensions && after.dimensions) {
    const shown = (x: NonNullable<ModelSnapshot['dimensions']>[number]) => (x.kind === 'text' ? x.value_text : x.value_mm);
    const q = (x: { kind: string }) => (x.kind === 'text' ? undefined : 'length' as Quantity);
    eachPair(before.dimensions, after.dimensions, x => x.key, {
      added: x => add('dimensions', x.label, 'Dimension entered', null, shown(x), q(x)),
      removed: x => add('dimensions', x.label, 'Dimension removed', shown(x), null, q(x)),
      both: (a, b) => {
        if (a.label !== b.label) add('dimensions', b.label, 'Name', a.label, b.label);
        if (shown(a) !== shown(b)) add('dimensions', b.label, 'Value', shown(a), shown(b), q(b));
      },
    });
  }
  if (before.data_sheet_formats !== undefined && after.data_sheet_formats !== undefined) {
    const list = (f: string[] | null) => (f === null ? 'Defaults of the pump type' : f.join(', ') || 'house');
    if (list(before.data_sheet_formats) !== list(after.data_sheet_formats)) {
      add('dimensions', 'Data sheet formats', 'Formats offered', list(before.data_sheet_formats), list(after.data_sheet_formats));
    }
  }

  const curveName = (c: ModelSnapshot['curves'][number]) => `Curves ${c.size}, ${c.speed_rpm} rpm, ${c.impeller_diameter_mm} mm`;
  const CURVE_LABELS: Record<string, string> = { H: 'Head curve', eta: 'Efficiency curve', P: 'Power curve', NPSHr: 'NPSH required curve' };
  const describe = (c: { representation: string; data: unknown } | undefined): Value => {
    if (!c) return null;
    const d = c.data as { data_points?: unknown[]; coefficients?: unknown[] } | null;
    const n = Array.isArray(d?.data_points) ? `${d!.data_points!.length} points` : Array.isArray(d?.coefficients) ? `${d!.coefficients!.length} coefficients` : '';
    return [c.representation, n].filter(Boolean).join(', ');
  };
  eachPair(before.curves, after.curves, c => c.id, {
    added: c => add('curves', curveName(c), 'Curve set added', null, c.source),
    removed: c => add('curves', curveName(c), 'Curve set removed', c.source, null),
    both: (a, b) => {
      const where = curveName(b);
      if (a.speed_rpm !== b.speed_rpm) add('curves', where, 'Speed', a.speed_rpm, b.speed_rpm);
      if (a.impeller_diameter_mm !== b.impeller_diameter_mm) add('curves', where, 'Impeller diameter', a.impeller_diameter_mm, b.impeller_diameter_mm, 'length');
      if (a.is_reference !== b.is_reference) add('curves', where, 'Reference curve set', show(a.is_reference), show(b.is_reference));
      if (a.hydraulic_code !== b.hydraulic_code) add('curves', where, 'Impeller and volute combination', a.hydraulic_code, b.hydraulic_code);
      const types = new Set([...a.curves, ...b.curves].map(c => c.curve_type));
      for (const t of types) {
        const x = a.curves.find(c => c.curve_type === t);
        const y = b.curves.find(c => c.curve_type === t);
        if (canonical(x ?? null) !== canonical(y ?? null)) {
          add('curves', where, `${CURVE_LABELS[t] ?? `${t} curve`} ${!x ? 'added' : !y ? 'removed' : 'changed'}`, describe(x), describe(y));
        }
      }
    },
  });
  return out;
}

/** Check who and why. Both are needed so the history can be read later. */
export function parseRevisionNote(author: unknown, reason: unknown): { author: string; reason: string } {
  if (typeof author !== 'string' || !author.trim() || author.trim().length > 100) throw new ModelPartError(400, 'Enter your name, up to 100 characters');
  if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 500) throw new ModelPartError(400, 'Enter the reason for the change, up to 500 characters');
  return { author: author.trim(), reason: reason.trim() };
}

export function parseSections(input: unknown): Section[] {
  if (input === undefined || input === null) return [...SECTIONS];
  if (!Array.isArray(input) || input.length === 0 || input.some(s => !(SECTIONS as readonly unknown[]).includes(s))) {
    throw new ModelPartError(400, `sections must be a list of: ${SECTIONS.join(', ')}`);
  }
  return [...new Set(input as Section[])];
}

// --- Data access -------------------------------------------------------------

const num = (v: Prisma.Decimal | number | null | undefined): number | null => (v === null || v === undefined ? null : Number(v));
type Tx = Prisma.TransactionClient | PrismaClient;

/** The model's engineering data as it stands. */
export async function takeSnapshot(modelId: string, db: Tx = prisma): Promise<ModelSnapshot> {
  if (!UUID.test(modelId)) throw new ModelPartError(400, 'Invalid model ID');
  const model = await db.pumpModel.findUnique({
    where: { id: modelId },
    include: {
      sizes: { orderBy: { sizeDesignation: 'asc' }, include: { wettedAreas: { orderBy: { componentKey: 'asc' } }, curveSets: { include: { curves: true, hydraulic: true } } } },
      parts: {
        include: {
          componentDef: true,
          materials: { include: { material: true } },
          parts: { include: { material: true } },
        },
      },
      constructions: { orderBy: { code: 'asc' }, include: { materials: { include: { material: true, modelPart: { include: { componentDef: true } } } } } },
      hydraulics: { orderBy: { code: 'asc' }, include: { impeller: true, volute: true } },
      miscItems: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] },
      dimensions: { orderBy: [{ sortOrder: 'asc' }, { key: 'asc' }] },
    },
  });
  if (!model) throw new ModelPartError(404, `Pump model not found: ${modelId}`);
  const casting = (g: { patternNumber: string | null; partNumber: string | null }, fallback: string) => g.patternNumber || g.partNumber || fallback;
  const docRows = await db.documentLink.findMany({
    where: { ownerKind: 'part', ownerId: { in: model.parts.flatMap(p => p.parts.map(n => n.id)) } },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
  const docsOf = (partId: string) => docRows.filter(d => d.ownerId === partId).map(d => ({ kind: d.kind, number: d.number, title: d.title, url: d.url, revision: d.revision }));

  return {
    v: 1,
    model: {
      model_code: model.modelCode, frame_size: model.frameSize, suction_size_mm: model.suctionSizeMm, discharge_size_mm: model.dischargeSizeMm,
      max_impeller_mm: num(model.maxImpellerMm), min_impeller_mm: num(model.minImpellerMm), rated_speed_rpm: model.ratedSpeedRpm,
      min_stages: model.minStages, max_stages: model.maxStages, max_power_kw: num(model.maxPowerKw),
      max_temperature_c: num(model.maxTemperatureC), max_pressure_bar: num(model.maxPressureBar), weight_kg: num(model.weightKg),
      doe_class: model.doeClass, doe_basic_model: model.doeBasicModel, pei_cl: num(model.peiCl), pei_vl: num(model.peiVl),
      manufactured_in_us: model.manufacturedInUs,
    },
    sizes: model.sizes.map(s => ({
      id: s.id, size_designation: s.sizeDesignation, impeller_diameter_mm: num(s.impellerDiameterMm), num_stages: s.numStages,
      rated_flow_m3h: num(s.ratedFlowM3h), rated_head_m: num(s.ratedHeadM), rated_efficiency: num(s.ratedEfficiency),
      rated_power_kw: num(s.ratedPowerKw), rated_npshr_m: num(s.ratedNpshrM), min_flow_m3h: num(s.minFlowM3h),
      max_flow_m3h: num(s.maxFlowM3h), speed_rpm: s.speedRpm,
      doe_basic_model: s.doeBasicModel, pei_cl: num(s.peiCl), pei_vl: num(s.peiVl),
    })),
    parts: [...model.parts].sort((a, b) => a.componentDef.displayOrder - b.componentDef.displayOrder).map(p => ({
      id: p.id, component_key: p.componentDef.componentKey, name: p.componentDef.displayName, usage: p.usage, quantity: p.quantity,
      spare_class: p.spareClass, is_domestic: p.isDomestic, materials_customized: p.materialsCustomized,
      materials: p.materials
        .map(m => ({ material_id: m.materialId, material_code: m.material.materialCode, is_default: m.isDefault, is_standard: m.isStandard }))
        .sort((a, b) => a.material_code.localeCompare(b.material_code)),
      numbers: p.parts
        .filter(n => n.variant === '')
        .map(n => ({
          part_id: n.id, material_id: n.materialId, material_code: n.material.materialCode, generated_number: n.generatedNumber,
          external_number: n.externalNumber, pattern_number: n.patternNumber, revision: n.revision, shared_part_id: n.sharedPartId,
          documents: docsOf(n.id),
        }))
        .sort((a, b) => a.material_code.localeCompare(b.material_code)),
    })),
    constructions: model.constructions.map(c => ({
      id: c.id, code: c.code, name: c.name, description: c.description, is_default: c.isDefault,
      materials: c.materials
        .map(m => ({ model_part_id: m.modelPartId, component_key: m.modelPart.componentDef.componentKey, material_id: m.materialId, material_code: m.material.materialCode }))
        .sort((a, b) => a.component_key.localeCompare(b.component_key)),
    })),
    hydraulics: model.hydraulics.map(h => ({
      id: h.id, code: h.code, name: h.name, impeller_id: h.impellerId, impeller: casting(h.impeller, 'Impeller'),
      volute_id: h.voluteId, volute: casting(h.volute, 'Volute'), min_trim_mm: num(h.minTrimMm), max_trim_mm: num(h.maxTrimMm),
      status: h.status, is_default: h.isDefault,
    })),
    misc: model.miscItems.map(i => ({
      id: i.id, part_number: i.partNumber, description: i.description, material: i.material, quantity: Number(i.quantity),
      unit: i.unit, unit_price: num(i.unitPrice), notes: i.notes, sort_order: i.sortOrder,
    })),
    dimensions: model.dimensions.map(x => ({
      key: x.key, label: x.label, kind: x.kind, value_mm: num(x.valueMm), value_text: x.valueText, sort_order: x.sortOrder,
    })),
    wetted_areas: model.sizes.flatMap(s => s.wettedAreas.map(a => ({
      size_id: s.id, size: s.sizeDesignation, component_key: a.componentKey, area_cm2: Number(a.wettedAreaCm2), source: a.source,
    }))),
    data_sheet_formats: Array.isArray(model.dataSheetFormats) ? (model.dataSheetFormats as string[]) : null,
    curves: model.sizes.flatMap(s => s.curveSets.map(c => ({
      id: c.id, size_id: s.id, size: s.sizeDesignation, speed_rpm: c.speedRpm, impeller_diameter_mm: Number(c.impellerDiameterMm),
      source: c.source, is_reference: c.isReference, hydraulic_id: c.hydraulicId, hydraulic_code: c.hydraulic?.code ?? null,
      curves: c.curves
        .map(d => ({
          curve_type: d.curveType, representation: d.representation,
          data: {
            coefficients: d.coefficients, degree: d.degree, knots_x: d.knotsX, knots_y: d.knotsY, data_points: d.dataPoints,
            x_unit: d.xUnit, y_unit: d.yUnit, valid_q_min: num(d.validQMin), valid_q_max: num(d.validQMax),
          },
        }))
        .sort((a, b) => a.curve_type.localeCompare(b.curve_type)),
    }))).sort((a, b) => a.size.localeCompare(b.size) || a.speed_rpm - b.speed_rpm || a.impeller_diameter_mm - b.impeller_diameter_mm),
  };
}

const asSnapshot = (v: unknown) => v as ModelSnapshot;

async function loadRevisions(modelId: string) {
  return prisma.modelRevision.findMany({ where: { modelId }, orderBy: { revision: 'asc' } });
}

/** The history of a model, and what has changed since the last recorded revision. */
export async function getModelHistory(modelId: string) {
  const live = await takeSnapshot(modelId);
  const rows = await loadRevisions(modelId);
  const last = rows[rows.length - 1];
  return {
    model: { id: modelId, model_code: live.model.model_code as string },
    sections: SECTIONS.map(key => ({ key, label: SECTION_LABELS[key] })),
    revisions: rows.map((r, i) => ({
      revision: r.revision,
      author: r.author,
      reason: r.reason,
      created_at: r.createdAt,
      /** How much this revision changed from the one before it */
      changes: i === 0 ? null : compareModelSnapshots(asSnapshot(rows[i - 1].snapshot), asSnapshot(r.snapshot)).length,
    })),
    /** Changes made since the last revision that no revision records yet */
    unrecorded: last ? compareModelSnapshots(asSnapshot(last.snapshot), live) : [],
  };
}

async function record(modelId: string, note: { author: string; reason: string }, snapshot: ModelSnapshot): Promise<number> {
  for (let attempt = 0; ; attempt++) {
    const last = await prisma.modelRevision.findFirst({ where: { modelId }, orderBy: { revision: 'desc' } });
    try {
      const row = await prisma.modelRevision.create({
        data: { modelId, revision: last ? last.revision + 1 : 0, ...note, snapshot: snapshot as unknown as object },
      });
      return row.revision;
    } catch (err) {
      // Two people recording at the same moment: the second takes the next number
      if (attempt >= 3 || (err as { code?: string }).code !== 'P2002') throw err;
    }
  }
}

/** Record the data as it stands as the next revision. */
export async function recordRevision(modelId: string, author: unknown, reason: unknown): Promise<number> {
  const note = parseRevisionNote(author, reason);
  const live = await takeSnapshot(modelId);
  const last = await prisma.modelRevision.findFirst({ where: { modelId }, orderBy: { revision: 'desc' } });
  if (last && compareModelSnapshots(asSnapshot(last.snapshot), live).length === 0) {
    throw new ModelPartError(409, `Nothing has changed since revision ${last.revision}`);
  }
  return record(modelId, note, live);
}

/**
 * Make sure the data as it stands is a recorded revision and return its number. Used
 * when a quote is issued, so the quote can say exactly which model data it was built on.
 */
export async function pinRevision(modelId: string, reason: string): Promise<number> {
  const live = await takeSnapshot(modelId);
  const last = await prisma.modelRevision.findFirst({ where: { modelId }, orderBy: { revision: 'desc' } });
  if (last && compareModelSnapshots(asSnapshot(last.snapshot), live).length === 0) return last.revision;
  return record(modelId, { author: 'Recorded automatically', reason }, live);
}

async function snapshotOf(modelId: string, which: unknown) {
  if (which === 'live') return { label: 'Current', snapshot: await takeSnapshot(modelId) };
  const n = Number(which);
  const row = which !== '' && Number.isInteger(n) ? await prisma.modelRevision.findUnique({ where: { modelId_revision: { modelId, revision: n } } }) : null;
  if (!row) throw new ModelPartError(404, `Revision ${String(which)} not found`);
  return { label: `Revision ${row.revision}`, snapshot: asSnapshot(row.snapshot) };
}

/** What changed from one revision to another; either side can be "live". */
export async function compareModelRevisions(modelId: string, from: unknown, to: unknown) {
  if (!UUID.test(modelId)) throw new ModelPartError(400, 'Invalid model ID');
  const a = await snapshotOf(modelId, from);
  const b = await snapshotOf(modelId, to);
  return { from: a.label, to: b.label, changes: compareModelSnapshots(a.snapshot, b.snapshot) };
}

/**
 * Put the chosen sections of the model back to how a revision recorded them.
 * Unrecorded changes are recorded first, and the restored state is recorded after,
 * so the history shows both. Items that configured pumps use are never deleted;
 * they are listed in `kept` instead.
 */
export async function restoreRevision(modelId: string, revision: string, author: unknown, sectionsIn: unknown) {
  if (typeof author !== 'string' || !author.trim()) throw new ModelPartError(400, 'Enter your name');
  const sections = parseSections(sectionsIn);
  const target = (await snapshotOf(modelId, revision)).snapshot;
  const n = Number(revision);
  await pinRevision(modelId, `Before restoring revision ${n}`);
  const kept: string[] = [];

  await prisma.$transaction(async tx => {
    const live = await takeSnapshot(modelId, tx);

    if (sections.includes('model')) {
      const m = target.model;
      await tx.pumpModel.update({
        where: { id: modelId },
        data: {
          frameSize: m.frame_size as string | null, suctionSizeMm: m.suction_size_mm as number | null, dischargeSizeMm: m.discharge_size_mm as number | null,
          maxImpellerMm: m.max_impeller_mm as number, minImpellerMm: m.min_impeller_mm as number, ratedSpeedRpm: m.rated_speed_rpm as number,
          minStages: m.min_stages as number, maxStages: m.max_stages as number, maxPowerKw: m.max_power_kw as number | null,
          maxTemperatureC: m.max_temperature_c as number | null, maxPressureBar: m.max_pressure_bar as number | null, weightKg: m.weight_kg as number | null,
          // Revisions recorded before DOE values existed leave them as they are
          ...('pei_cl' in m ? {
            doeClass: m.doe_class as string | null, doeBasicModel: m.doe_basic_model as string | null,
            peiCl: m.pei_cl as number | null, peiVl: m.pei_vl as number | null,
          } : {}),
          ...('manufactured_in_us' in m ? { manufacturedInUs: m.manufactured_in_us as boolean | null } : {}),
        },
      });
      for (const s of target.sizes) {
        if (!live.sizes.some(x => x.id === s.id)) { kept.push(`Size ${s.size_designation} no longer exists and was not recreated`); continue; }
        await tx.pumpSize.update({
          where: { id: s.id },
          data: {
            impellerDiameterMm: s.impeller_diameter_mm as number, numStages: s.num_stages as number,
            ratedFlowM3h: s.rated_flow_m3h as number | null, ratedHeadM: s.rated_head_m as number | null, ratedEfficiency: s.rated_efficiency as number | null,
            ratedPowerKw: s.rated_power_kw as number | null, ratedNpshrM: s.rated_npshr_m as number | null,
            minFlowM3h: s.min_flow_m3h as number | null, maxFlowM3h: s.max_flow_m3h as number | null, speedRpm: s.speed_rpm as number,
            ...('pei_cl' in s ? { doeBasicModel: s.doe_basic_model as string | null, peiCl: s.pei_cl as number | null, peiVl: s.pei_vl as number | null } : {}),
          },
        });
      }
      for (const s of live.sizes) if (!target.sizes.some(x => x.id === s.id)) kept.push(`Size ${s.size_designation} was added later and is kept`);
    }

    const liveParts = new Map(live.parts.map(p => [p.id, p]));
    const materialIds = new Set((await tx.material.findMany({ select: { id: true } })).map(m => m.id));
    if (sections.includes('parts')) {
      for (const p of target.parts) {
        if (!liveParts.has(p.id)) { kept.push(`${p.name} is no longer on the model's parts list and was not recreated`); continue; }
        await tx.modelPart.update({ where: { id: p.id }, data: { usage: p.usage, quantity: p.quantity, spareClass: p.spare_class, ...(p.is_domestic !== undefined ? { isDomestic: p.is_domestic } : {}), materialsCustomized: p.materials_customized } });
        await tx.modelPartMaterial.deleteMany({ where: { modelPartId: p.id } });
        const rows = p.materials.filter(m => materialIds.has(m.material_id));
        if (rows.length < p.materials.length) kept.push(`${p.name}: a material that no longer exists was left out`);
        if (rows.length > 0) {
          await tx.modelPartMaterial.createMany({ data: rows.map(m => ({ modelPartId: p.id, materialId: m.material_id, isDefault: m.is_default, isStandard: m.is_standard })) });
        }
      }
      for (const p of live.parts) if (!target.parts.some(x => x.id === p.id)) kept.push(`${p.name} was added later and is kept`);
      if (target.wetted_areas) {
        const rows = target.wetted_areas.filter(a => live.sizes.some(s => s.id === a.size_id));
        // A size added since the revision keeps its areas
        await tx.componentWettedArea.deleteMany({ where: { sizeId: { in: target.sizes.map(s => s.id) } } });
        await tx.componentWettedArea.createMany({ data: rows.map(a => ({ sizeId: a.size_id, componentKey: a.component_key, wettedAreaCm2: a.area_cm2, source: a.source })) });
      }
    }

    if (sections.includes('numbers')) {
      const liveNumbers = new Map(live.parts.flatMap(p => p.numbers.map(x => [x.part_id, x] as const)));
      for (const p of target.parts) {
        for (const x of p.numbers) {
          if (!liveNumbers.has(x.part_id)) { kept.push(`Part number ${x.external_number ?? x.generated_number} no longer exists and was not recreated`); continue; }
          const owner = x.shared_part_id ? await tx.part.findUnique({ where: { id: x.shared_part_id } }) : null;
          await tx.part.update({
            where: { id: x.part_id },
            data: { externalNumber: x.external_number, patternNumber: x.pattern_number, revision: x.revision, sharedPartId: owner ? owner.id : null },
          });
          if (x.documents) {
            await tx.documentLink.deleteMany({ where: { ownerKind: 'part', ownerId: x.part_id } });
            if (x.documents.length > 0) {
              await tx.documentLink.createMany({ data: x.documents.map((d, i) => ({ ownerKind: 'part', ownerId: x.part_id, ...d, sortOrder: i })) });
            }
          }
        }
      }
    }

    if (sections.includes('constructions')) {
      const partIds = new Set((await tx.modelPart.findMany({ where: { modelId }, select: { id: true } })).map(p => p.id));
      for (const c of live.constructions) {
        if (target.constructions.some(x => x.id === c.id)) continue;
        const used = await tx.pumpConfigurationRecord.count({ where: { constructionId: c.id } });
        if (used > 0) kept.push(`Construction ${c.code} was added later, is used by ${used} configured pump${used === 1 ? '' : 's'} and is kept`);
        else await tx.modelConstruction.delete({ where: { id: c.id } });
      }
      for (const c of target.constructions) {
        const exists = live.constructions.some(x => x.id === c.id);
        const clash = !exists && (await tx.modelConstruction.findFirst({ where: { modelId, code: c.code } }));
        if (clash) { kept.push(`Construction ${c.code} exists as a newer construction and was not replaced`); continue; }
        const data = { code: c.code, name: c.name, description: c.description, isDefault: c.is_default };
        if (exists) await tx.modelConstruction.update({ where: { id: c.id }, data });
        else await tx.modelConstruction.create({ data: { id: c.id, modelId, ...data } });
        await tx.modelConstructionMaterial.deleteMany({ where: { constructionId: c.id } });
        const rows = c.materials.filter(m => partIds.has(m.model_part_id) && materialIds.has(m.material_id));
        if (rows.length > 0) {
          await tx.modelConstructionMaterial.createMany({ data: rows.map(m => ({ constructionId: c.id, modelPartId: m.model_part_id, materialId: m.material_id })) });
        }
      }
    }

    if (sections.includes('hydraulics')) {
      for (const h of live.hydraulics) {
        if (target.hydraulics.some(x => x.id === h.id)) continue;
        const used = await tx.pumpConfigurationRecord.count({ where: { hydraulicId: h.id } });
        if (used > 0) kept.push(`Combination ${h.code} was added later, is used by ${used} configured pump${used === 1 ? '' : 's'} and is kept`);
        else await tx.modelHydraulic.delete({ where: { id: h.id } });
      }
      // Two passes, so codes and default flags can swap without tripping the unique rules
      const stay = target.hydraulics.filter(h => live.hydraulics.some(x => x.id === h.id));
      for (const h of stay) await tx.modelHydraulic.update({ where: { id: h.id }, data: { code: `~${h.id.slice(0, 18)}` } });
      for (const h of target.hydraulics) {
        const exists = stay.includes(h);
        const impeller = await tx.impellerGeometry.findUnique({ where: { id: h.impeller_id } });
        const volute = await tx.voluteGeometry.findUnique({ where: { id: h.volute_id } });
        if (!impeller || !volute) { kept.push(`Combination ${h.code}: its impeller or volute no longer exists, so it was not restored`); continue; }
        const taken = await tx.modelHydraulic.findFirst({ where: { modelId, id: { not: h.id }, OR: [{ code: h.code }, { impellerId: h.impeller_id, voluteId: h.volute_id }] } });
        if (taken) { kept.push(`Combination ${h.code} clashes with a newer combination and was not restored`); continue; }
        const data = {
          code: h.code, name: h.name, impellerId: h.impeller_id, voluteId: h.volute_id, minTrimMm: h.min_trim_mm, maxTrimMm: h.max_trim_mm,
          status: h.status, isDefault: h.is_default,
        };
        if (exists) await tx.modelHydraulic.update({ where: { id: h.id }, data });
        else await tx.modelHydraulic.create({ data: { id: h.id, modelId, ...data } });
      }
      const stuck = await tx.modelHydraulic.findMany({ where: { modelId, code: { startsWith: '~' } } });
      for (const h of stuck) {
        const was = live.hydraulics.find(x => x.id === h.id);
        if (was) await tx.modelHydraulic.update({ where: { id: h.id }, data: { code: was.code } });
      }
    }

    if (sections.includes('misc')) {
      await tx.miscItem.deleteMany({ where: { modelId, id: { notIn: target.misc.map(m => m.id) } } });
      for (const m of target.misc) {
        const data = {
          partNumber: m.part_number, description: m.description, material: m.material, quantity: m.quantity, unit: m.unit,
          unitPrice: m.unit_price, notes: m.notes, sortOrder: m.sort_order,
        };
        await tx.miscItem.upsert({ where: { id: m.id }, update: data, create: { id: m.id, modelId, ...data } });
      }
    }

    if (sections.includes('dimensions')) {
      if (target.dimensions) {
        await tx.modelDimension.deleteMany({ where: { modelId, key: { notIn: target.dimensions.map(x => x.key) } } });
        for (const x of target.dimensions) {
          const data = { label: x.label, kind: x.kind, valueMm: x.value_mm, valueText: x.value_text, sortOrder: x.sort_order };
          await tx.modelDimension.upsert({ where: { modelId_key: { modelId, key: x.key } }, update: data, create: { modelId, key: x.key, ...data } });
        }
      } else {
        kept.push('This revision was recorded before dimensions existed, so the dimensions are kept as they are');
      }
      if (target.data_sheet_formats !== undefined) {
        await tx.pumpModel.update({ where: { id: modelId }, data: { dataSheetFormats: target.data_sheet_formats === null ? Prisma.DbNull : target.data_sheet_formats } });
      }
    }

    if (sections.includes('curves')) {
      const sizeIds = new Set(live.sizes.map(s => s.id));
      const hydraulicIds = new Set((await tx.modelHydraulic.findMany({ where: { modelId }, select: { id: true } })).map(h => h.id));
      for (const c of live.curves) if (!target.curves.some(x => x.id === c.id)) kept.push(`${c.size}, ${c.speed_rpm} rpm, ${c.impeller_diameter_mm} mm curves were added later and are kept`);
      for (const c of target.curves) {
        if (!sizeIds.has(c.size_id)) { kept.push(`Curves of size ${c.size}: the size no longer exists, so they were not restored`); continue; }
        const exists = live.curves.some(x => x.id === c.id);
        const hydraulicId = c.hydraulic_id && hydraulicIds.has(c.hydraulic_id) ? c.hydraulic_id : null;
        const clash = await tx.performanceCurveSet.findFirst({
          where: { sizeId: c.size_id, speedRpm: c.speed_rpm, impellerDiameterMm: c.impeller_diameter_mm, hydraulicId, id: { not: c.id } },
        });
        if (clash) { kept.push(`${c.size}, ${c.speed_rpm} rpm, ${c.impeller_diameter_mm} mm curves exist as a newer set and were not replaced`); continue; }
        const data = {
          speedRpm: c.speed_rpm, impellerDiameterMm: c.impeller_diameter_mm, source: c.source, isReference: c.is_reference,
          hydraulicId,
        };
        if (exists) await tx.performanceCurveSet.update({ where: { id: c.id }, data });
        else await tx.performanceCurveSet.create({ data: { id: c.id, sizeId: c.size_id, ...data } });
        await tx.curveData.deleteMany({ where: { curveSetId: c.id } });
        for (const d of c.curves) {
          const x = d.data as Record<string, unknown>;
          const json = (v: unknown) => (v === null || v === undefined ? Prisma.DbNull : (v as Prisma.InputJsonValue));
          await tx.curveData.create({
            data: {
              curveSetId: c.id, curveType: d.curve_type, representation: d.representation,
              coefficients: json(x.coefficients), degree: (x.degree as number | null) ?? null, knotsX: json(x.knots_x), knotsY: json(x.knots_y),
              dataPoints: json(x.data_points), xUnit: (x.x_unit as string) ?? 'm3/h', yUnit: (x.y_unit as string | null) ?? null,
              validQMin: (x.valid_q_min as number | null) ?? null, validQMax: (x.valid_q_max as number | null) ?? null,
            },
          });
        }
      }
    }
  });

  const after = await takeSnapshot(modelId);
  const last = await prisma.modelRevision.findFirst({ where: { modelId }, orderBy: { revision: 'desc' } });
  const changed = !last || compareModelSnapshots(asSnapshot(last.snapshot), after).length > 0;
  const all = sections.length === SECTIONS.length;
  const recorded = changed
    ? await record(modelId, { author: author.trim().slice(0, 100), reason: `Restored ${all ? '' : `${sections.map(s => SECTION_LABELS[s].toLowerCase()).join(', ')} of `}revision ${n}` }, after)
    : null;
  return { restored: n, recorded, kept };
}
