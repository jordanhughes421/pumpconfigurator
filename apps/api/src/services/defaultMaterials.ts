// Default materials — a new pump starts with the default material on every part, saved
// with the pump itself, so a pump that is quoted without ever being opened has a complete
// bill of materials.

import { prisma } from '../lib/prisma.js';
import type { CertificationCode } from '@magnum-opus/shared';
import { getFilteredMaterials } from './materialEngine.js';
import { getMutualRequirements } from './certificationEngine.js';

const PACKING_PREFIX = 'PKG_';
const isSealKey = (key: string) => key === 'mechanical_seal' || key.startsWith('mechanical_seal_');

/**
 * The material a part starts with: the default among those that suit the pump, else the
 * first of them (they come cheapest first). A seal takes packing only when the pump is packed.
 */
export function pickDefaultMaterial<T extends { material_code: string; is_default: boolean }>(componentKey: string, options: T[], sealType: string | null): T | null {
  const fits = isSealKey(componentKey)
    ? options.filter(m => m.material_code.startsWith(PACKING_PREFIX) === (sealType === 'packed'))
    : options;
  return fits.find(m => m.is_default) ?? fits[0] ?? null;
}

/** Save the default material for every part of the pump that has none yet. Returns how many were set. */
export async function saveDefaultMaterials(configurationId: string): Promise<number> {
  const config = await prisma.pumpConfigurationRecord.findUnique({
    where: { id: configurationId },
    include: {
      project: true,
      pumpSize: { include: { model: { include: { family: true } } } },
      materialSelections: { select: { componentKey: true } },
    },
  });
  if (!config) return 0;
  const hiTypeCode = config.pumpSize.model.family.hiTypeCode;
  const chosen = new Set(config.materialSelections.map(m => m.componentKey));
  const parts = (await prisma.componentDefinition.findMany({ where: { hiTypeCode }, orderBy: { displayOrder: 'asc' } }))
    .filter(p => !chosen.has(p.componentKey));
  if (parts.length === 0) return 0;

  const certifications = await getMutualRequirements((Array.isArray(config.project.certifications) ? config.project.certifications : []) as CertificationCode[]);
  const rows: { configurationId: string; componentKey: string; materialId: string }[] = [];
  for (const part of parts) {
    const { materials } = await getFilteredMaterials(part.id, {
      certifications,
      model_id: config.pumpSize.modelId,
      ...(config.fluidTempC !== null ? { temperature_c: Number(config.fluidTempC) } : {}),
      // Vertical pumps are lubricated per bearing group, so the pump's own type does not limit their parts
      ...(config.lubricationType && !hiTypeCode.startsWith('VS') ? { lubrication_type: config.lubricationType } : {}),
      ...(config.project.api610MaterialClass ? { api610_material_class: config.project.api610MaterialClass } : {}),
    });
    const pick = pickDefaultMaterial(part.componentKey, materials, config.sealType);
    if (pick) rows.push({ configurationId, componentKey: part.componentKey, materialId: pick.id });
  }
  // Someone may have chosen a material in the meantime: theirs stays
  const { count } = await prisma.componentMaterialSelectionRecord.createMany({ data: rows, skipDuplicates: true });
  return count;
}
