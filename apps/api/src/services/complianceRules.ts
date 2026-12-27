// Compliance rules — Magnum Opus v4.1 (§1.8, §6.2 R011/R020/R040, §6.3)
//
// Pure functions only: no database access, so every rule here is unit-testable.
// materialEngine, validationEngine and certificationEngine load the data and call these.

export type ValidationTier = 'hard_block' | 'cert_block' | 'warning' | 'advisory';

export interface RuleMessage {
  tier: ValidationTier;
  code: string;
  message: string;
  component_key?: string;
}

/** Said when a check lacks data that belongs to the pump model, not to this pump. */
const CERTIFICATION_DATA_HINT = 'Enter this in Model setup, Certification data.';

/** The first few names of a long list and how many more there are. */
function shortList(keys: string[], shown = 4): string {
  return keys.length <= shown + 1 ? keys.join(', ') : `${keys.slice(0, shown).join(', ')} and ${keys.length - shown} more`;
}

/** Seal faces, elastomers, gaskets, packing: outside the metal rules (API 610 classes, lead). */
const NON_METALLIC_GROUPS = new Set([
  'ceramic', 'carbon', 'tungsten_carbide', 'elastomer', 'polymer', 'gasket',
]);

// ---------------------------------------------------------------------------
// NSF/ANSI/CAN 372 — wetted-area-weighted lead content (§1.8, §6.3, R011)
// ---------------------------------------------------------------------------

/** Maximum weighted-average lead content, percent. */
export const NSF372_MAX_WEIGHTED_LEAD_PCT = 0.25;

/** True when a material on its own is above the 0.25 % lead guide value. */
export function exceedsLeadGuide(leadContentPct: number | null | undefined): boolean {
  return leadContentPct !== null && leadContentPct !== undefined
    && leadContentPct > NSF372_MAX_WEIGHTED_LEAD_PCT;
}

/**
 * NSF 372 at the material-list level is advisory only: nothing is removed.
 * `nsf372_compliant` says whether the material alone is at or below 0.25 % lead;
 * `lead_advisory` is set when it is above. Pass/fail is the weighted average.
 */
export function flagLeadAdvisory<T extends { lead_content_pct: number | null }>(
  materials: T[]
): (T & { nsf372_compliant: boolean; lead_advisory: boolean })[] {
  return materials.map(m => {
    const above = exceedsLeadGuide(m.lead_content_pct);
    return { ...m, nsf372_compliant: !above, lead_advisory: above };
  });
}

export interface LeadComponent {
  componentKey: string;
  isWetted: boolean;
  isPerStage: boolean;
  isRequired: boolean;
  /** Pieces per pump, or per stage for per-stage components. Default 1. */
  quantity?: number;
}

export interface LeadSelection {
  component_key: string;
  /** Lead content of the selected material, percent. null/undefined counts as 0 unless the material is a metal. */
  lead_content_pct: number | null | undefined;
  /** When given, a metal with no lead content on file makes the result "not evaluated". */
  material_group?: string;
}

export type WeightedLeadResult =
  | { status: 'evaluated'; weighted_lead_pct: number; total_area_cm2: number }
  | { status: 'not_evaluated'; missing_area: string[]; missing_material: string[]; missing_lead: string[] };

/**
 * sum(lead % x wetted area) / sum(wetted area) over every wetted component in the pump.
 *
 * - Areas are per instance: multiplied by the quantity, and by the stage count for
 *   per-stage components.
 * - Optional components count only when they have a selection (i.e. are fitted).
 * - If any wetted component in scope has no area, no material, or a metal whose lead
 *   content is not on file, the result is "not evaluated". An unweighted mean is never substituted (§6.3).
 */
export function calculateWeightedLeadContent(
  components: LeadComponent[],
  selections: LeadSelection[],
  wettedAreasCm2: Map<string, number>,
  numStages = 1
): WeightedLeadResult {
  const byKey = new Map(selections.map(s => [s.component_key, s]));
  const missingArea: string[] = [];
  const missingMaterial: string[] = [];
  const missingLead: string[] = [];
  let leadArea = 0;
  let totalArea = 0;

  for (const comp of components) {
    if (!comp.isWetted) continue;
    const sel = byKey.get(comp.componentKey);
    if (!comp.isRequired && !sel) continue; // optional and not fitted

    const area = wettedAreasCm2.get(comp.componentKey);
    if (area === undefined) missingArea.push(comp.componentKey);
    if (!sel) missingMaterial.push(comp.componentKey);
    else if (sel.lead_content_pct == null && sel.material_group && !NON_METALLIC_GROUPS.has(sel.material_group)) {
      missingLead.push(comp.componentKey);
    }
    if (area === undefined || !sel) continue;

    const instances = (comp.quantity ?? 1) * (comp.isPerStage ? Math.max(1, numStages) : 1);
    leadArea += (sel.lead_content_pct ?? 0) * area * instances;
    totalArea += area * instances;
  }

  if (missingArea.length > 0 || missingMaterial.length > 0 || missingLead.length > 0 || totalArea <= 0) {
    return { status: 'not_evaluated', missing_area: missingArea, missing_material: missingMaterial, missing_lead: missingLead };
  }
  return { status: 'evaluated', weighted_lead_pct: leadArea / totalArea, total_area_cm2: totalArea };
}

/** Validation messages for NSF 372: the weighted check plus per-component advisories. */
export function evaluateNsf372(
  components: LeadComponent[],
  selections: (LeadSelection & { material_name?: string })[],
  wettedAreasCm2: Map<string, number>,
  numStages = 1
): RuleMessage[] {
  const messages: RuleMessage[] = [];
  const result = calculateWeightedLeadContent(components, selections, wettedAreasCm2, numStages);

  if (result.status === 'not_evaluated') {
    const parts: string[] = [];
    if (result.missing_area.length > 0) parts.push(`no wetted area for ${shortList(result.missing_area)}`);
    if (result.missing_material.length > 0) parts.push(`no material for ${shortList(result.missing_material)}`);
    if (result.missing_lead.length > 0) parts.push(`no lead content for the material of ${shortList(result.missing_lead)}`);
    const where = result.missing_area.length > 0 ? `. ${CERTIFICATION_DATA_HINT}` : '';
    messages.push({
      tier: 'warning',
      code: 'NSF372_NOT_EVALUATED',
      message: `NSF 372 not evaluated: ${parts.join('; ') || 'no wetted area data'}${where}`,
    });
  } else if (result.weighted_lead_pct > NSF372_MAX_WEIGHTED_LEAD_PCT) {
    messages.push({
      tier: 'cert_block',
      code: 'NSF372_VIOLATION',
      message: `Wetted-area-weighted average lead content is ${result.weighted_lead_pct.toFixed(3)}% (max ${NSF372_MAX_WEIGHTED_LEAD_PCT}%)`,
    });
  }

  // R011 "suggest": one material above 0.25 % is not a violation by itself.
  const wettedKeys = new Set(components.filter(c => c.isWetted).map(c => c.componentKey));
  for (const sel of selections) {
    if (!wettedKeys.has(sel.component_key) || !exceedsLeadGuide(sel.lead_content_pct)) continue;
    messages.push({
      tier: 'advisory',
      code: 'NSF372_LEAD_ADVISORY',
      message: `${sel.component_key}: ${sel.material_name ?? 'selected material'} has ${sel.lead_content_pct}% lead (above ${NSF372_MAX_WEIGHTED_LEAD_PCT}%); it must be offset by wetted area elsewhere`,
      component_key: sel.component_key,
    });
  }

  return messages;
}

// ---------------------------------------------------------------------------
// BABA — 2 CFR 184 manufactured-product test (§1.8, §6.3, R020)
// ---------------------------------------------------------------------------

/** Domestic component cost share must be strictly greater than this, percent. */
export const BABA_MIN_DOMESTIC_COST_SHARE_PCT = 55;

export type BabaOriginStatus = 'domestic_available' | 'no_domestic_source';

/**
 * BABA never filters materials and no material is "exempt": every component, ferrous or
 * not, counts toward the 55 % cost test. The annotation only records whether a US source
 * is known.
 */
export function annotateBabaOrigin<T extends { domestic_source_available: boolean }>(
  materials: T[]
): (T & { baba_status: BabaOriginStatus })[] {
  return materials.map(m => ({
    ...m,
    baba_status: m.domestic_source_available ? 'domestic_available' : 'no_domestic_source',
  }));
}

export interface CostSelection {
  component_key: string;
  /** Cost of this component line in any single currency. */
  component_cost?: number | null;
  /** Component mined, produced or manufactured in the US. */
  is_domestic?: boolean | null;
}

/**
 * Domestic and total component cost in whole cents, or null when any component lacks a
 * cost or an origin, or the total is zero. Integer cents keep the 55 % boundary exact.
 */
function domesticCostTotals(selections: CostSelection[]): { domestic: number; total: number } | null {
  if (selections.length === 0) return null;
  let domestic = 0;
  let total = 0;
  for (const sel of selections) {
    const cost = sel.component_cost;
    if (cost === null || cost === undefined || !Number.isFinite(cost) || cost < 0) return null;
    if (sel.is_domestic === null || sel.is_domestic === undefined) return null;
    const cents = Math.round(cost * 100);
    total += cents;
    if (sel.is_domestic) domestic += cents;
  }
  return total > 0 ? { domestic, total } : null;
}

/**
 * Cost of US-origin components as a percentage of the cost of all components.
 * Returns null when it cannot be computed, so the caller reports "not evaluated"
 * instead of a false pass.
 */
export function calculateDomesticCostShare(selections: CostSelection[]): number | null {
  const t = domesticCostTotals(selections);
  return t ? (t.domestic / t.total) * 100 : null;
}

/** True when the domestic share is strictly above 55 %; null when it cannot be computed. */
export function passesDomesticCostTest(selections: CostSelection[]): boolean | null {
  const t = domesticCostTotals(selections);
  return t ? t.domestic * 100 > BABA_MIN_DOMESTIC_COST_SHARE_PCT * t.total : null;
}

export interface BabaInput {
  /** null/undefined = not declared yet. */
  manufactured_in_us?: boolean | null;
  selections: (CostSelection & { material_name?: string; domestic_source_available?: boolean })[];
}

/**
 * The pump is a manufactured product: it must be made in the US and more than 55 % of
 * its component cost must be of US origin. There is no per-component melt-and-pour rule.
 */
export function evaluateBaba(input: BabaInput): RuleMessage[] {
  const messages: RuleMessage[] = [];

  if (input.manufactured_in_us === false) {
    messages.push({
      tier: 'cert_block',
      code: 'BABA_VIOLATION',
      message: 'Pump is not manufactured in the United States',
    });
  } else {
    const share = calculateDomesticCostShare(input.selections);
    // A known failure is reported even while the place of manufacture is open
    if (share !== null && !passesDomesticCostTest(input.selections)) {
      messages.push({
        tier: 'cert_block',
        code: 'BABA_VIOLATION',
        message: `Domestic component cost share is ${share.toFixed(1)}% (must exceed ${BABA_MIN_DOMESTIC_COST_SHARE_PCT}%)`,
      });
    } else {
      const reasons: string[] = [];
      if (input.manufactured_in_us === null || input.manufactured_in_us === undefined) {
        reasons.push('place of manufacture of the pump is not declared');
      }
      if (share === null) {
        const noCost = input.selections.filter(s => s.component_cost == null).map(s => s.component_key);
        const noOrigin = input.selections.filter(s => s.is_domestic == null).map(s => s.component_key);
        if (noCost.length > 0) reasons.push(`no cost for ${shortList(noCost)}`);
        if (noOrigin.length > 0) reasons.push(`no origin for ${shortList(noOrigin)}`);
        if (noCost.length === 0 && noOrigin.length === 0) reasons.push('no component costs to compare');
      }
      if (reasons.length > 0) {
        messages.push({
          tier: 'warning',
          code: 'BABA_NOT_EVALUATED',
          message: `BABA not evaluated: ${reasons.join('; ')}. ${CERTIFICATION_DATA_HINT}`,
        });
      }
    }
  }

  // The per-component domestic-source flag is kept as information only (§1.8).
  for (const sel of input.selections) {
    if (sel.domestic_source_available === false) {
      messages.push({
        tier: 'advisory',
        code: 'BABA_NO_DOMESTIC_SOURCE',
        message: `${sel.component_key}: no known US source for ${sel.material_name ?? 'selected material'}; it will count as non-domestic cost`,
        component_key: sel.component_key,
      });
    }
  }

  return messages;
}

// ---------------------------------------------------------------------------
// API 610 material classes (§1.8 class table, R040)
// ---------------------------------------------------------------------------

export const API610_MATERIAL_CLASSES = [
  'I-1', 'I-2', 'S-1', 'S-3', 'S-4', 'S-5', 'S-6', 'S-8', 'S-9',
  'C-6', 'A-7', 'A-8', 'D-1', 'D-2',
] as const;
export type Api610MaterialClass = typeof API610_MATERIAL_CLASSES[number];

export function isApi610MaterialClass(value: unknown): value is Api610MaterialClass {
  return typeof value === 'string' && (API610_MATERIAL_CLASSES as readonly string[]).includes(value);
}

export interface ClassMaterial {
  material_group: string;
  material_code?: string | null;
  common_name?: string | null;
  specification?: string | null;
  uns_number?: string | null;
}

type Family = (m: ClassMaterial) => boolean;

const text = (m: ClassMaterial) =>
  [m.material_code, m.common_name, m.specification, m.uns_number].filter(Boolean).join(' ');

const is316 = (m: ClassMaterial) => /316|CF-?8M|CF-?3M|J92900|J92800/i.test(text(m));
const is304 = (m: ClassMaterial) => /304|CF-?8\b|CF-?3\b|J92600|J92500/i.test(text(m));
const isNiResist = (m: ClassMaterial) => /ni-?resist|A436|A439/i.test(text(m));

const FAMILY = {
  castIron: (m => m.material_group === 'cast_iron' && !isNiResist(m)) as Family,
  niResist: (m => isNiResist(m)) as Family,
  bronze: (m => m.material_group.startsWith('bronze')) as Family,
  carbonSteel: (m => m.material_group === 'carbon_steel') as Family,
  chrome12: (m => m.material_group === 'ss_martensitic') as Family,
  austenitic304: (m => m.material_group === 'ss_austenitic' && is304(m)) as Family,
  austenitic316: (m => m.material_group === 'ss_austenitic' && is316(m)) as Family,
  niCu: (m => m.material_group === 'nickel_alloy'
    && /monel|ni-?cu|M-?35|M-?30|N04400|N05500|N24135|N24130/i.test(text(m))) as Family,
  duplex: (m => m.material_group === 'ss_duplex') as Family,
  superDuplex: (m => m.material_group === 'ss_super_duplex') as Family,
};

interface ClassRule { casing: Family; impeller: Family; wearParts: Family }

/** Casing / impeller and internals per class, from the §1.8 summary of the Annex H table. */
const API610_CLASS_RULES: Record<Api610MaterialClass, ClassRule> = {
  'I-1': { casing: FAMILY.castIron, impeller: FAMILY.castIron, wearParts: FAMILY.castIron },
  'I-2': { casing: FAMILY.castIron, impeller: FAMILY.bronze, wearParts: FAMILY.bronze },
  'S-1': { casing: FAMILY.carbonSteel, impeller: FAMILY.castIron, wearParts: FAMILY.castIron },
  'S-3': { casing: FAMILY.carbonSteel, impeller: FAMILY.niResist, wearParts: FAMILY.niResist },
  'S-4': { casing: FAMILY.carbonSteel, impeller: FAMILY.carbonSteel, wearParts: FAMILY.carbonSteel },
  'S-5': { casing: FAMILY.carbonSteel, impeller: FAMILY.carbonSteel, wearParts: FAMILY.chrome12 },
  'S-6': { casing: FAMILY.carbonSteel, impeller: FAMILY.chrome12, wearParts: FAMILY.chrome12 },
  'S-8': { casing: FAMILY.carbonSteel, impeller: FAMILY.austenitic316, wearParts: FAMILY.austenitic316 },
  'S-9': { casing: FAMILY.carbonSteel, impeller: FAMILY.niCu, wearParts: FAMILY.niCu },
  'C-6': { casing: FAMILY.chrome12, impeller: FAMILY.chrome12, wearParts: FAMILY.chrome12 },
  'A-7': { casing: FAMILY.austenitic304, impeller: FAMILY.austenitic304, wearParts: FAMILY.austenitic304 },
  'A-8': { casing: FAMILY.austenitic316, impeller: FAMILY.austenitic316, wearParts: FAMILY.austenitic316 },
  'D-1': { casing: FAMILY.duplex, impeller: FAMILY.duplex, wearParts: FAMILY.duplex },
  'D-2': { casing: FAMILY.superDuplex, impeller: FAMILY.superDuplex, wearParts: FAMILY.superDuplex },
};

export type Api610Role = 'casing' | 'impeller' | 'wear_parts' | 'unclassified';

export interface ClassComponent {
  componentKey: string;
  isPressureBoundary: boolean;
}

/** Pressure-boundary items that are not casing parts: seals, gaskets, plugs, bolting. */
const NOT_CASING = /mechanical_seal|packing|gasket|plug|bolt|stud|nut|fastener/;

/**
 * Which column of the class table a component falls under. Shafts, sleeves, seals, plugs
 * and other parts are "unclassified": the v4.1 summary table gives no column for them,
 * so the engine does not constrain them.
 */
export function api610Role(component: ClassComponent): Api610Role {
  const key = component.componentKey;
  if (component.isPressureBoundary) return NOT_CASING.test(key) ? 'unclassified' : 'casing';
  if (key.includes('wear_ring')) return 'wear_parts';
  if (key.includes('impeller') && !/(_key|_nut|_bolt|_washer)$/.test(key)) return 'impeller';
  return 'unclassified';
}

/** True when the selected class allows this material for this component. */
export function isAllowedForApi610Class(
  material: ClassMaterial,
  component: ClassComponent,
  materialClass: Api610MaterialClass
): boolean {
  if (NON_METALLIC_GROUPS.has(material.material_group)) return true;
  const role = api610Role(component);
  if (role === 'unclassified') return true;
  const rule = API610_CLASS_RULES[materialClass];
  const family = role === 'casing' ? rule.casing : role === 'impeller' ? rule.impeller : rule.wearParts;
  return family(material);
}

/**
 * Keep only the materials the selected class allows. With no class selected nothing is
 * removed, because cast iron is legitimate in I-1/I-2; validation reports the missing class.
 */
export function filterByApi610Class<T extends ClassMaterial>(
  materials: T[],
  component: ClassComponent,
  materialClass: Api610MaterialClass | null | undefined
): T[] {
  if (!materialClass) return materials;
  return materials.filter(m => isAllowedForApi610Class(m, component, materialClass));
}

export function evaluateApi610Class(
  materialClass: string | null | undefined,
  selections: { component: ClassComponent; material: ClassMaterial }[]
): RuleMessage[] {
  if (!materialClass) {
    return [{
      tier: 'cert_block',
      code: 'API610_CLASS_NOT_SELECTED',
      message: 'API 610 materials could not be evaluated: no material class is selected for the project',
    }];
  }
  if (!isApi610MaterialClass(materialClass)) {
    return [{
      tier: 'cert_block',
      code: 'API610_CLASS_NOT_SELECTED',
      message: `Unknown API 610 material class: ${materialClass}`,
    }];
  }
  const messages: RuleMessage[] = [];
  for (const { component, material } of selections) {
    if (isAllowedForApi610Class(material, component, materialClass)) continue;
    messages.push({
      tier: 'cert_block',
      code: 'API610_MATERIAL_CLASS',
      message: `${component.componentKey}: ${material.common_name ?? material.material_group} is outside API 610 material class ${materialClass}`,
      component_key: component.componentKey,
    });
  }
  return messages;
}

// ---------------------------------------------------------------------------
// Mutual requirements between certifications (§5.2 certification.mutual_requirements)
// ---------------------------------------------------------------------------

/**
 * Expand a certification list with the certifications each one requires
 * (NSF/ANSI/CAN 61 requires 372). Follows chains and ignores unknown codes.
 */
export function expandMutualRequirements<C extends string>(
  certCodes: C[],
  requirements: { code: string; mutualRequirements: string | null }[],
  knownCodes: readonly string[]
): C[] {
  const reqMap = new Map(requirements.map(r => [r.code, r.mutualRequirements]));
  const expanded = new Set<C>(certCodes);
  const queue = [...certCodes];
  while (queue.length > 0) {
    const raw = reqMap.get(queue.shift()!);
    if (!raw) continue;
    for (const req of raw.split(',').map(s => s.trim())) {
      if (!knownCodes.includes(req) || expanded.has(req as C)) continue;
      expanded.add(req as C);
      queue.push(req as C);
    }
  }
  return Array.from(expanded);
}
