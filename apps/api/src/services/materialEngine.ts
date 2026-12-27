// Material Engine — Phase 4
// 5-step filtering pipeline: base → temperature → certifications → galvanic → sort

import { prisma } from '../lib/prisma.js';
import type { CertificationCode } from '@magnum-opus/shared';
import {
  annotateBabaOrigin,
  filterByApi610Class,
  flagLeadAdvisory,
  isApi610MaterialClass,
  type BabaOriginStatus,
} from './complianceRules.js';
import { getModelMaterialOverride } from './modelParts.js';


export interface MaterialOption {
  id: string;
  material_code: string;
  common_name: string;
  specification?: string;
  uns_number?: string;
  material_group: string;
  max_temperature_c: number | null;
  lead_content_pct: number | null;
  is_ferrous: boolean;
  domestic_source_available: boolean;
  is_default: boolean;
  /** false = non-standard for this part (engineering review when quoted). */
  is_standard: boolean;
  cost_tier: number;
  // Certification annotations
  nsf61_compliant?: boolean;
  /** Advisory: this material alone is at or below 0.25 % lead. Pass/fail is the weighted average. */
  nsf372_compliant?: boolean;
  /** Advisory: this material alone is above 0.25 % lead (NSF 372 active). */
  lead_advisory?: boolean;
  /** Origin annotation for the BABA 55 % cost test. No material is exempt. */
  baba_status?: BabaOriginStatus;
  requires_coating?: boolean;
  coating_spec?: string;
  galvanic_warning?: string;
}

interface ComponentDef {
  id: string;
  hiTypeCode: string;
  componentKey: string;
  displayName: string;
  isWetted: boolean;
  isPressureBoundary: boolean;
  isRequired: boolean;
}

export interface MaterialContext {
  temperature_c?: number;
  certifications: CertificationCode[];
  adjacent_materials?: Map<string, string>; // material_group by component_key
  lubrication_type?: string;
  /** Selected API 610 material class (I-1 … D-2). Without it API 610 does not filter. */
  api610_material_class?: string | null;
  /**
   * Pump model. When the model has its own allowed-material list for this part,
   * that list replaces the HI type list as the starting point of the pipeline.
   */
  model_id?: string | null;
}

// Simplified galvanic compatibility groups (ordered by nobility)
// TODO: Replace with full galvanic compatibility matrix
const GALVANIC_GROUPS: Record<string, number> = {
  'cast_iron': 1, 'ductile_iron': 1, 'carbon_steel': 1,
  'ss_austenitic': 3, 'ss_martensitic': 2, 'ss_duplex': 3, 'ss_super_duplex': 3,
  'bronze_tin': 2, 'bronze_aluminum': 2, 'bronze_copper_nickel': 2,
  'nickel_alloy': 4, 'titanium': 5,
  'alloy_steel': 2, 'high_chrome_iron': 2,
};

/**
 * True for aluminum and aluminum alloys. Aluminum bronze ('bronze_aluminum') is a
 * copper alloy and is NOT excluded by the FM / UL 448 / ATEX aluminum rules, so
 * this must not be a substring match on the group name.
 */
function isAluminum(m: MaterialOption): boolean {
  return m.material_group === 'aluminum';
}

/**
 * Get filtered + annotated materials for a component definition.
 * Implements the 5-step pipeline from Spec §8.1.
 */
export async function getFilteredMaterials(
  componentDefId: string,
  context: MaterialContext
): Promise<{ materials: MaterialOption[]; totalBefore: number; componentDef: ComponentDef }> {
  // Fetch the component definition (cached within this request)
  const compDef = await prisma.componentDefinition.findUnique({
    where: { id: componentDefId },
  });
  if (!compDef) {
    throw new Error(`Component definition not found: ${componentDefId}`);
  }

  const componentDef: ComponentDef = {
    id: compDef.id,
    hiTypeCode: compDef.hiTypeCode,
    componentKey: compDef.componentKey,
    displayName: compDef.displayName,
    isWetted: compDef.isWetted,
    isPressureBoundary: compDef.isPressureBoundary,
    isRequired: compDef.isRequired,
  };

  // Step 1 — Base materials: the HI type list (component_material_option), or the
  // model's own list for this part when an engineer has customized it.
  const typeOptions = await prisma.componentMaterialOption.findMany({
    where: { componentDefId },
    include: { material: true },
  });

  let options: {
    material: (typeof typeOptions)[number]['material'];
    isDefault: boolean;
    isStandard: boolean;
    costTier: number;
    lubricationTypes: unknown;
  }[] = typeOptions;

  const override = context.model_id
    ? await getModelMaterialOverride(context.model_id, componentDefId)
    : null;
  if (override) {
    const typeByMaterial = new Map(typeOptions.map(o => [o.materialId, o]));
    const overrideMaterials = await prisma.material.findMany({
      where: { id: { in: override.map(o => o.materialId) } },
    });
    const materialById = new Map(overrideMaterials.map(m => [m.id, m]));
    options = override
      .filter(o => materialById.has(o.materialId))
      .map(o => {
        // Cost tier and lubrication limits still come from the HI type row when there is one
        const typeOption = typeByMaterial.get(o.materialId);
        return {
          material: materialById.get(o.materialId)!,
          isDefault: o.isDefault,
          isStandard: o.isStandard,
          costTier: typeOption?.costTier ?? 1,
          lubricationTypes: typeOption?.lubricationTypes ?? null,
        };
      });
  }

  let materials: MaterialOption[] = options.map(opt => ({
    id: opt.material.id,
    material_code: opt.material.materialCode,
    common_name: opt.material.commonName,
    specification: opt.material.specification ?? undefined,
    uns_number: opt.material.unsNumber ?? undefined,
    material_group: opt.material.materialGroup,
    max_temperature_c: opt.material.maxTemperatureC ? Number(opt.material.maxTemperatureC) : null,
    lead_content_pct: opt.material.leadContentPct !== null ? Number(opt.material.leadContentPct) : null,
    is_ferrous: opt.material.isFerrous ?? false,
    domestic_source_available: opt.material.domesticSourceAvailable,
    is_default: opt.isDefault,
    is_standard: opt.isStandard,
    cost_tier: opt.costTier,
  }));

  const totalBefore = materials.length;

  // Step 1.5 — Filter by lubrication type (if active)
  if (context.lubrication_type) {
    const lubeType = context.lubrication_type;
    // Build a set of material IDs that are compatible with this lube type
    const compatibleIds = new Set<string>();
    for (const opt of options) {
      const optLubeTypes = opt.lubricationTypes as string[] | null;
      // null means "compatible with all lube types"
      if (optLubeTypes === null || optLubeTypes.includes(lubeType)) {
        compatibleIds.add(opt.material.id);
      }
    }
    materials = materials.filter(m => compatibleIds.has(m.id));
  }

  // Step 2 — Filter by temperature
  if (context.temperature_c !== undefined) {
    materials = materials.filter(m =>
      m.max_temperature_c === null || m.max_temperature_c >= context.temperature_c!
    );
  }

  // Step 3 — Apply certification filters
  for (const certCode of context.certifications) {
    materials = await applyCertFilter(materials, certCode, componentDef, context);
  }

  // Step 4 — Galvanic compatibility annotation
  if (context.adjacent_materials) {
    for (const mat of materials) {
      const warnings: string[] = [];
      for (const [adjKey, adjGroup] of context.adjacent_materials) {
        const matGroup = GALVANIC_GROUPS[mat.material_group] ?? 0;
        const adjGroupNum = GALVANIC_GROUPS[adjGroup] ?? 0;
        if (matGroup > 0 && adjGroupNum > 0 && Math.abs(matGroup - adjGroupNum) > 1) {
          warnings.push(`Galvanic risk with ${adjKey} (${adjGroup})`);
        }
      }
      if (warnings.length > 0) {
        mat.galvanic_warning = warnings.join('; ');
      }
    }
  }

  // Step 5 — Sort: defaults first, then by ascending cost_tier
  materials.sort((a, b) => {
    if (a.is_default !== b.is_default) return a.is_default ? -1 : 1;
    return a.cost_tier - b.cost_tier;
  });

  return { materials, totalBefore, componentDef };
}

/** Certified materials by material id, and those by certification code (loaded once for a whole search). */
export type CertifiedMaterials = Map<string, { requiresCoating: boolean; coatingSpec: string | null }>;
export type CertifiedLookup = Map<string, CertifiedMaterials>;

/**
 * Apply a single certification filter to the material list.
 * This is the switch statement from the spec — single source of truth for cert rules.
 */
export async function applyCertFilter(
  materials: MaterialOption[],
  certCode: CertificationCode,
  compDef: Pick<ComponentDef, 'componentKey' | 'isWetted' | 'isPressureBoundary'>,
  context: Pick<MaterialContext, 'api610_material_class'> & { certified?: CertifiedLookup } = {}
): Promise<MaterialOption[]> {
  switch (certCode) {
    case 'NSF61': {
      if (!compDef.isWetted) return materials; // Only applies to wetted
      return filterByCertification(materials, 'NSF61', context.certified);
    }

    case 'NSF372': {
      if (!compDef.isWetted) return materials; // Only applies to wetted
      // Advisory only (v4.1 §6.3). NSF 372 is a wetted-area-weighted average over the
      // whole pump, so a material above 0.25 % lead is flagged, not removed. The
      // pass/fail check is in validationEngine.
      return flagLeadAdvisory(materials);
    }

    case 'BABA': {
      // BABA does NOT filter. The pump is a manufactured product (2 CFR 184), so every
      // component, ferrous or not, counts toward the 55 % cost test in validationEngine.
      return annotateBabaOrigin(materials);
    }

    case 'FM':
    case 'UL448': {
      // Remove aluminum from wetted or pressure boundary
      if (!compDef.isWetted && !compDef.isPressureBoundary) return materials;
      return materials.filter(m => !isAluminum(m));
    }

    case 'API610': {
      // Keep only what the selected material class allows for this component. Cast iron
      // pressure casings survive only in I-1 and I-2. No class selected = no filtering;
      // validationEngine reports the missing class.
      const cls = context.api610_material_class;
      return filterByApi610Class(materials, compDef, isApi610MaterialClass(cls) ? cls : null);
    }

    case 'ATEX': {
      // Remove aluminum from wetted components
      if (!compDef.isWetted) return materials;
      return materials.filter(m => !isAluminum(m));
    }

    case 'NFPA20':
    case 'CRN':
    case 'CMTR_31':
    case 'CMTR_32':
    case 'PMI': {
      // Not material constraining or documentation-only — skip
      return materials;
    }

    case 'CE_PED':
    case 'WRAS': {
      // Material-constraining certs — check material_certification table
      if (!compDef.isWetted && !compDef.isPressureBoundary) return materials;
      return filterByCertification(materials, certCode, context.certified);
    }

    default: {
      // Fallback: check if cert is material-constraining in DB
      const cert = await prisma.certification.findUnique({ where: { code: certCode } });
      if (!cert || !cert.isMaterialConstraining || cert.isDocumentationOnly) return materials;
      return filterByCertification(materials, certCode);
    }
  }
}

/**
 * Filter materials by checking material_certification table.
 * Keep only materials that have is_certified = true for the given cert.
 * Annotate with requires_coating and coating_spec.
 */
async function filterByCertification(
  materials: MaterialOption[],
  certCode: string,
  certified?: CertifiedLookup
): Promise<MaterialOption[]> {
  if (certified) return keepCertified(materials, certCode, certified.get(certCode) ?? new Map());
  const cert = await prisma.certification.findUnique({ where: { code: certCode } });
  if (!cert) return materials;

  const materialIds = materials.map(m => m.id);
  const certRows = await prisma.materialCertification.findMany({
    where: {
      certificationId: cert.id,
      materialId: { in: materialIds },
      isCertified: true,
    },
  });

  const certifiedMap: CertifiedMaterials = new Map();
  for (const row of certRows) {
    certifiedMap.set(row.materialId, {
      requiresCoating: row.requiresCoating,
      coatingSpec: row.coatingSpecification,
    });
  }

  return keepCertified(materials, certCode, certifiedMap);
}

function keepCertified(materials: MaterialOption[], certCode: string, certifiedMap: CertifiedMaterials): MaterialOption[] {
  return materials
    .filter(m => certifiedMap.has(m.id))
    .map(m => {
      const certInfo = certifiedMap.get(m.id)!;
      const annotations: Partial<MaterialOption> = {};

      if (certCode === 'NSF61') {
        annotations.nsf61_compliant = true;
        if (certInfo.requiresCoating) {
          annotations.requires_coating = true;
          annotations.coating_spec = certInfo.coatingSpec ?? undefined;
        }
      }

      return { ...m, ...annotations };
    });
}

/**
 * Check galvanic compatibility between two material groups.
 * Returns a warning string if there's a risk, or null if OK.
 */
export function checkGalvanicRisk(group1: string, group2: string): string | null {
  const g1 = GALVANIC_GROUPS[group1] ?? 0;
  const g2 = GALVANIC_GROUPS[group2] ?? 0;
  if (g1 > 0 && g2 > 0 && Math.abs(g1 - g2) > 1) {
    return `Galvanic risk: ${group1} (group ${g1}) vs ${group2} (group ${g2})`;
  }
  return null;
}
