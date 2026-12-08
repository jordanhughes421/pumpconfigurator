// Bill of materials for a configured pump — generated from the model's parts list,
// the materials chosen on the pump, the part and pattern numbers of the model, and
// the chosen impeller and volute combination. Nothing is stored: the BOM is always
// what the configuration says now.
//
// The pure functions at the top hold the rules; the function below loads the data.

import { driveLabel } from './drives.js';
import { documentsFor, type DocumentRow } from './documentLinks.js';
import { PrismaClient } from '@prisma/client';
import { ModelPartError } from './modelParts.js';
import { getPumpMiscItems } from './miscItems.js';

const prisma = new PrismaClient();

// --- Pure rules --------------------------------------------------------------

export interface BomPartInput {
  component_key: string;
  display_name: string;
  display_order: number;
  item_code: string | null;
  usage: string;
  /** Per pump, or per stage for per-stage parts. */
  quantity: number;
  is_per_stage: boolean;
  spare_class: string | null;
  lubrication_types: string[] | null;
  lubrication_added: boolean;
  /** The numbered part of each material: material id → numbers. */
  numbered: Record<string, { part_number: string | null; pattern_number: string | null; revision: string | null; owner_part_id?: string }>;
}

export interface BomSelection {
  material_id: string;
  material_code: string;
  common_name: string;
}

export interface BomHydraulicInput {
  code: string;
  impeller: { id?: string; part_number: string | null; pattern_number: string | null };
  volute: { id?: string; part_number: string | null; pattern_number: string | null; kind: string };
}

export interface BomLine {
  line: number;
  component_key: string;
  description: string;
  item_code: string | null;
  quantity: number;
  usage: string;
  material_code: string | null;
  material_name: string | null;
  part_number: string | null;
  pattern_number: string | null;
  revision: string | null;
  spare_class: string | null;
  /** Where the part and pattern numbers came from. */
  number_source: 'hydraulic' | 'model_part' | null;
  /** The records whose drawings and documents belong to this line: the part, and the chosen impeller or volute */
  document_owners: { kind: 'part' | 'impeller' | 'volute'; id: string }[];
  documents?: DocumentRow[];
}

/** Whether a part belongs on a pump with this lubrication (same rule as the Materials tab). */
export function partAppliesToLubrication(
  part: { lubrication_types: string[] | null; lubrication_added: boolean },
  lubricationType: string | null
): boolean {
  if (!lubricationType) return !part.lubrication_added;
  return part.lubrication_types === null || part.lubrication_types.includes(lubricationType);
}

const IMPELLER_KEYS = ['impeller', 'impellers'];
const VOLUTE_KEYS: Record<string, string[]> = {
  volute: ['casing', 'volute_casing', 'lower_casing', 'casing_lower', 'stage_casings', 'bowls'],
  casing: ['casing', 'volute_casing', 'lower_casing', 'casing_lower', 'stage_casings', 'bowls'],
  diffuser: ['diffusers', 'diffuser_bowl', 'bowls'],
};

/**
 * Which parts of the list the chosen impeller and volute stand for. The volute maps
 * to the first matching key for its kind (a casing on OH types, bowls on VS1 ...).
 */
export function hydraulicPartKeys(keys: string[], voluteKind: string): { impeller: string | null; volute: string | null } {
  return {
    impeller: IMPELLER_KEYS.find(k => keys.includes(k)) ?? null,
    volute: (VOLUTE_KEYS[voluteKind] ?? VOLUTE_KEYS.volute).find(k => keys.includes(k)) ?? null,
  };
}

/** The BOM lines of a configured pump, and what is still open on them. */
export function buildBom(input: {
  num_stages: number;
  lubrication_type: string | null;
  parts: BomPartInput[];
  selections: Record<string, BomSelection>;
  hydraulic: BomHydraulicInput | null;
}): { lines: BomLine[]; open_items: string[] } {
  const used = input.parts
    .filter(p => p.usage !== 'not_used' && partAppliesToLubrication(p, input.lubrication_type))
    .sort((a, b) => a.display_order - b.display_order);
  const hyd = input.hydraulic
    ? hydraulicPartKeys(used.map(p => p.component_key), input.hydraulic.volute.kind)
    : { impeller: null, volute: null };
  const stages = Math.max(1, input.num_stages || 1);

  const lines = used.map((p, i): BomLine => {
    const sel = input.selections[p.component_key] ?? null;
    const own = sel ? p.numbered[sel.material_id] ?? null : null;
    const fromHydraulic = input.hydraulic && p.component_key === hyd.impeller ? input.hydraulic.impeller
      : input.hydraulic && p.component_key === hyd.volute ? input.hydraulic.volute
      : null;
    // The numbers set on the chosen impeller or volute win over the model part's numbers.
    const partNumber = fromHydraulic?.part_number ?? own?.part_number ?? null;
    const patternNumber = fromHydraulic?.pattern_number ?? own?.pattern_number ?? null;
    const usedHydraulic = !!(fromHydraulic?.part_number || fromHydraulic?.pattern_number);
    return {
      line: i + 1,
      component_key: p.component_key,
      description: p.display_name,
      item_code: p.item_code,
      quantity: p.quantity * (p.is_per_stage ? stages : 1),
      usage: p.usage,
      material_code: sel?.material_code ?? null,
      material_name: sel?.common_name ?? null,
      part_number: partNumber,
      pattern_number: patternNumber,
      revision: own?.revision ?? null,
      spare_class: p.spare_class,
      number_source: usedHydraulic ? 'hydraulic' : (own?.part_number || own?.pattern_number) ? 'model_part' : null,
      document_owners: [
        ...(own?.owner_part_id ? [{ kind: 'part' as const, id: own.owner_part_id }] : []),
        ...(fromHydraulic?.id ? [{ kind: p.component_key === hyd.impeller ? 'impeller' as const : 'volute' as const, id: fromHydraulic.id }] : []),
      ],
    };
  });

  const open_items: string[] = [];
  const noMaterial = lines.filter(l => !l.material_code && l.usage === 'standard').length;
  const noNumber = lines.filter(l => l.material_code && !l.part_number).length;
  if (noMaterial > 0) open_items.push(`${noMaterial} part${noMaterial === 1 ? ' has' : 's have'} no material chosen yet`);
  if (noNumber > 0) open_items.push(`${noNumber} part${noNumber === 1 ? ' has' : 's have'} no part number for the chosen material`);
  return { lines, open_items };
}

// --- Data access -------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The BOM of a configuration, with the header a printed BOM needs. */
export async function getBom(configurationId: string) {
  if (!UUID.test(configurationId)) throw new ModelPartError(400, 'Invalid configuration ID');
  const config = await prisma.pumpConfigurationRecord.findUnique({
    where: { id: configurationId },
    include: {
      project: { select: { id: true, name: true } },
      pumpSize: { include: { model: { include: { family: true } } } },
      materialSelections: { include: { material: true } },
      hydraulic: { include: { impeller: true, volute: true } },
      construction: { select: { code: true, name: true } },
      motor: true,
      drive: true,
      baseplate: true,
    },
  });
  if (!config) throw new ModelPartError(404, 'Configuration not found');

  const model = config.pumpSize.model;
  const hiTypeCode = model.family.hiTypeCode;
  const [partTypes, modelParts] = await Promise.all([
    prisma.componentDefinition.findMany({ where: { hiTypeCode }, orderBy: { displayOrder: 'asc' } }),
    prisma.modelPart.findMany({ where: { modelId: model.id }, include: { parts: { include: { sharedPart: true } } } }),
  ]);
  const byDef = new Map(modelParts.map(p => [p.componentDefId, p]));
  const built = modelParts.length > 0;

  // With a parts list, the model decides usage, quantity and numbers. Without one,
  // every part type of the pump type is listed once so the BOM is still usable.
  const parts: BomPartInput[] = partTypes
    .filter(pt => !built || byDef.has(pt.id))
    .map(pt => {
      const mp = byDef.get(pt.id);
      return {
        component_key: pt.componentKey,
        display_name: pt.displayName,
        display_order: pt.displayOrder,
        item_code: pt.itemCode,
        usage: mp?.usage ?? (pt.isRequired ? 'standard' : 'optional'),
        quantity: mp?.quantity ?? 1,
        is_per_stage: pt.isPerStage,
        spare_class: mp?.spareClass ?? null,
        lubrication_types: (pt.lubricationTypes as string[] | null) ?? null,
        lubrication_added: pt.lubricationAdded,
        // A part shared from another model carries that part's numbers
        numbered: Object.fromEntries((mp?.parts ?? []).filter(p => p.variant === '').map(p => [p.materialId, {
          part_number: (p.sharedPart ?? p).externalNumber ?? (p.sharedPart ?? p).generatedNumber,
          pattern_number: (p.sharedPart ?? p).patternNumber,
          revision: (p.sharedPart ?? p).revision,
          owner_part_id: (p.sharedPart ?? p).id,
        }])),
      };
    });

  const selections: Record<string, BomSelection> = Object.fromEntries(config.materialSelections.map(ms => [ms.componentKey, {
    material_id: ms.materialId,
    material_code: ms.material.materialCode,
    common_name: ms.material.commonName,
  }]));

  const h = config.hydraulic;
  const { lines, open_items } = buildBom({
    num_stages: config.numStages,
    lubrication_type: config.lubricationType,
    parts,
    selections,
    hydraulic: h && {
      code: h.code,
      impeller: { id: h.impeller.id, part_number: h.impeller.partNumber, pattern_number: h.impeller.patternNumber },
      volute: { id: h.volute.id, part_number: h.volute.partNumber, pattern_number: h.volute.patternNumber, kind: h.volute.componentKind },
    },
  });
  // Drawings and documents of the part, impeller or volute behind each line
  for (const l of lines) l.documents = [];
  for (const kind of ['part', 'impeller', 'volute'] as const) {
    const docs = await documentsFor(kind, lines.flatMap(l => l.document_owners.filter(o => o.kind === kind).map(o => o.id)));
    for (const l of lines) for (const o of l.document_owners) if (o.kind === kind) l.documents!.push(...(docs.get(o.id) ?? []));
  }
  if (!built) open_items.unshift('This model has no parts list yet, so quantities, spares and part numbers are not set');

  // Bought-out items chosen on the pump
  // power_kw is kept apart from the text so the client can show it in the user's units.
  const accessories: Array<{ item: string; description: string; power_kw?: number }> = [];
  if (config.motor) {
    const m = config.motor;
    accessories.push({
      item: 'Motor',
      description: [
        [m.manufacturer, m.modelNumber].filter(Boolean).join(' '),
        `${m.speedRpm} rpm`, /v$/i.test(m.voltage) ? m.voltage : `${m.voltage} V`, `${m.phase} ph`, `${m.frequencyHz} Hz`, m.enclosure, `frame ${m.frame}`,
      ].filter(Boolean).join(', '),
      power_kw: Number(m.powerKw),
    });
  }
  if (config.drive) {
    accessories.push({ item: 'Variable speed drive', description: driveLabel(config.drive), power_kw: Number(config.drive.powerKw) });
  }
  if (config.baseplate || config.baseplateFrameType) {
    accessories.push({
      item: 'Baseplate',
      description: [config.baseplate?.type ?? config.baseplateFrameType, config.baseplate?.material ?? config.baseplateMaterial].filter(Boolean).join(', '),
    });
  }
  if (config.sealType) {
    accessories.push({ item: 'Seal', description: [config.sealType, config.sealPlan ? `plan ${config.sealPlan}` : null].filter(Boolean).join(', ') });
  }
  if (config.couplingType) accessories.push({ item: 'Coupling', description: config.couplingType });

  const misc = await getPumpMiscItems(configurationId);

  return {
    configuration: {
      id: config.id,
      tag_number: config.tagNumber,
      service: config.service,
      project: config.project,
      model_id: model.id,
      model_code: model.modelCode,
      size: config.pumpSize.sizeDesignation,
      hi_type_code: hiTypeCode,
      num_stages: config.numStages,
      impeller_trim_mm: config.impellerTrimMm === null ? null : Number(config.impellerTrimMm),
      hydraulic_code: h?.code ?? null,
      construction: config.construction ? `${config.construction.code} · ${config.construction.name}` : null,
    },
    parts_list_built: built,
    lines,
    accessories,
    // Hardware, gaskets, plugs ...: the model's defaults plus lines added on this pump
    misc: misc.lines,
    misc_excluded: misc.excluded,
    open_items,
  };
}
