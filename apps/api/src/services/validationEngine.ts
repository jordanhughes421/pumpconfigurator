// Validation Engine — Phase 4
// Validates a complete set of material selections against certifications.

import { prisma } from '../lib/prisma.js';
import type { CertificationCode } from '@magnum-opus/shared';
import { evaluateGalvanic } from './galvanic.js';
import { getCertificationInputs, partLineCost } from './certificationData.js';
import { getFilteredMaterials } from './materialEngine.js';
import { getModelMaterialOverride } from './modelParts.js';
import { evaluateApi610Class, evaluateBaba, evaluateNsf372 } from './complianceRules.js';


export interface ValidationMessage {
  tier: 'hard_block' | 'cert_block' | 'warning' | 'advisory';
  code: string;
  message: string;
  component_key?: string;
}

export interface SelectionInput {
  component_key: string;
  material_id: string;
  /** Cost of this component line, for the BABA 55 % test. */
  component_cost?: number | null;
  /** Component mined, produced or manufactured in the US. */
  is_domestic?: boolean | null;
}

/** Whole-pump inputs the v4.1 rules need in addition to the material selections. */
export interface ValidationContext {
  /** Pump size, to look up wetted areas for the NSF 372 weighting. */
  pump_size_id?: string | null;
  num_stages?: number;
  /** BABA: pump manufactured in the US. null/undefined = as declared on the model. */
  manufactured_in_us?: boolean | null;
  /** API 610 material class selected for the project. */
  api610_material_class?: string | null;
}

/**
 * Validate a full set of material selections for an HI type + certifications.
 */
export async function validateMaterialSelection(
  selections: SelectionInput[],
  hiTypeCode: string,
  certs: CertificationCode[],
  context: ValidationContext = {}
): Promise<ValidationMessage[]> {
  const messages: ValidationMessage[] = [];

  // What the pump's model says: which parts it uses, wetted areas, cost and origin
  const modelData = await getCertificationInputs(context.pump_size_id);
  const modelId = modelData?.model_id ?? null;

  // Component definitions of this HI type, without the parts the model does not use
  const typeDefs = await prisma.componentDefinition.findMany({
    where: { hiTypeCode },
    orderBy: { displayOrder: 'asc' },
  });
  const compDefs = typeDefs.filter(c => modelData?.parts.get(c.componentKey)?.usage !== 'not_used');
  const usedKeys = new Set(compDefs.map(c => c.componentKey));
  selections = selections.filter(s => usedKeys.has(s.component_key));

  // Build a map of selections by component_key
  const selectionMap = new Map<string, string>(); // component_key → material_id
  for (const sel of selections) {
    selectionMap.set(sel.component_key, sel.material_id);
  }

  // Fetch all selected materials in one query
  const selectedMaterialIds = [...new Set(selections.map(s => s.material_id))];
  const materialsById = new Map<string, {
    id: string;
    materialCode: string;
    commonName: string;
    materialGroup: string;
    specification: string | null;
    unsNumber: string | null;
    leadContentPct: number | null;
    isFerrous: boolean | null;
    domesticSourceAvailable: boolean;
  }>();

  if (selectedMaterialIds.length > 0) {
    const mats = await prisma.material.findMany({
      where: { id: { in: selectedMaterialIds } },
    });
    for (const m of mats) {
      materialsById.set(m.id, {
        id: m.id,
        materialCode: m.materialCode,
        commonName: m.commonName,
        materialGroup: m.materialGroup,
        specification: m.specification,
        unsNumber: m.unsNumber,
        leadContentPct: m.leadContentPct !== null ? Number(m.leadContentPct) : null,
        isFerrous: m.isFerrous,
        domesticSourceAvailable: m.domesticSourceAvailable,
      });
    }
  }

  // 1. Completeness check — every required component must have a selection
  for (const comp of compDefs) {
    if (comp.isRequired && !selectionMap.has(comp.componentKey)) {
      messages.push({
        tier: 'hard_block',
        code: 'MISSING_MATERIAL',
        message: `No material selected for required component: ${comp.displayName}`,
        component_key: comp.componentKey,
      });
    }
  }

  // 2. NSF 372 — wetted-area-weighted average lead over the whole pump (v4.1 §6.3).
  //    Reported as "not evaluated" when an area or a material is missing.
  if (certs.includes('NSF372')) {
    messages.push(...evaluateNsf372(
      compDefs.map(c => ({ ...c, quantity: modelData?.parts.get(c.componentKey)?.quantity ?? 1 })),
      selections.flatMap(sel => {
        const mat = materialsById.get(sel.material_id);
        return mat ? [{
          component_key: sel.component_key,
          lead_content_pct: mat.leadContentPct,
          material_group: mat.materialGroup,
          material_name: mat.commonName,
        }] : [];
      }),
      modelData?.areas ?? new Map(),
      context.num_stages ?? 1
    ));
  }

  // 3. BABA — manufactured-product test on the pump as a whole (2 CFR 184):
  //    made in the US and more than 55 % of component cost of US origin.
  if (certs.includes('BABA')) {
    messages.push(...evaluateBaba({
      // What is set on the pump itself wins over the model's data
      manufactured_in_us: context.manufactured_in_us ?? modelData?.manufactured_in_us,
      selections: selections.map(sel => {
        const mat = materialsById.get(sel.material_id);
        const part = modelData?.parts.get(sel.component_key);
        const isPerStage = compDefs.find(c => c.componentKey === sel.component_key)?.isPerStage ?? false;
        return {
          component_key: sel.component_key,
          component_cost: sel.component_cost ?? (part ? partLineCost(part, isPerStage, context.num_stages ?? 1) : null),
          is_domestic: sel.is_domestic ?? part?.is_domestic,
          material_name: mat?.commonName,
          domestic_source_available: mat?.domesticSourceAvailable,
        };
      }),
    }));
  }

  // 3b. API 610 — materials must fall inside the selected material class.
  if (certs.includes('API610')) {
    messages.push(...evaluateApi610Class(
      context.api610_material_class,
      selections.flatMap(sel => {
        const comp = compDefs.find(c => c.componentKey === sel.component_key);
        const mat = materialsById.get(sel.material_id);
        return comp && mat ? [{
          component: comp,
          material: {
            material_group: mat.materialGroup,
            material_code: mat.materialCode,
            common_name: mat.commonName,
            specification: mat.specification,
            uns_number: mat.unsNumber,
          },
        }] : [];
      })
    ));
  }

  // 4. Per-component recheck: model allowed list, then certifications
  // Verify each selected material would pass the filtering logic
  for (const sel of selections) {
    const comp = compDefs.find(c => c.componentKey === sel.component_key);
    if (!comp) continue;
    const mat = materialsById.get(sel.material_id);
    if (!mat) continue;

    // The model may have its own allowed-material list for this part
    let allowedOnModel = true;
    if (modelId) {
      const override = await getModelMaterialOverride(modelId, comp.id);
      if (override && !override.some(o => o.materialId === sel.material_id)) {
        allowedOnModel = false;
        messages.push({
          tier: 'warning',
          code: 'MODEL_MATERIAL_NOT_ALLOWED',
          message: `${sel.component_key}: ${mat.commonName} is not on this pump model's list of allowed materials`,
          component_key: sel.component_key,
        });
      }
    }

    try {
      const { materials: filtered } = await getFilteredMaterials(comp.id, {
        // API 610 class membership is reported by its own message above
        certifications: certs.filter(c => c !== 'API610'),
        // A material off the model list is rechecked against the HI type list, so the
        // certification message is only raised when a certification is the cause.
        model_id: allowedOnModel ? modelId : null,
      });
      const materialStillValid = filtered.some(m => m.id === sel.material_id);
      if (!materialStillValid) {
        // Find which cert blocks this material
        const certNames = certs.join(', ');
        messages.push({
          tier: 'cert_block',
          code: 'CERT_MATERIAL_INVALID',
          message: `${sel.component_key}: ${mat.commonName} does not meet ${certNames} requirements`,
          component_key: sel.component_key,
        });
      }
    } catch {
      // If filtering fails (e.g., no component_material_option rows), skip check
    }
  }

  // 5. Galvanic compatibility of touching parts
  messages.push(...evaluateGalvanic(
    hiTypeCode,
    compDefs,
    new Map(selections.flatMap(sel => {
      const mat = materialsById.get(sel.material_id);
      return mat ? [[sel.component_key, { common_name: mat.commonName, material_group: mat.materialGroup }] as const] : [];
    }))
  ));

  return messages;
}
