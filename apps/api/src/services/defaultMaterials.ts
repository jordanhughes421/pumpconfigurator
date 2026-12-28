// Default materials — a new pump starts with the default material on every part, saved
// with the pump itself, so a pump that is quoted without ever being opened has a complete
// bill of materials.

import { prisma } from '../lib/prisma.js';
import type { CertificationCode } from '@magnum-opus/shared';
import { getFilteredMaterials, type MaterialOption } from './materialEngine.js';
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

export interface DefaultMaterial { componentKey: string; displayName: string; material: MaterialOption | null }

/**
 * The material each part of a new pump starts with, in parts list order; null when no
 * allowed material suits the job. `skip` leaves out parts that already have one.
 */
export async function defaultMaterialsFor(pump: {
  hiTypeCode: string; modelId: string; certifications: CertificationCode[]; temperatureC: number | null;
  api610Class: string | null; lubricationType: string | null; sealType: string | null;
}, skip?: Set<string>): Promise<DefaultMaterial[]> {
  const parts = (await prisma.componentDefinition.findMany({ where: { hiTypeCode: pump.hiTypeCode }, orderBy: { displayOrder: 'asc' } }))
    .filter(p => !skip?.has(p.componentKey));
  if (parts.length === 0) return [];
  const certifications = await getMutualRequirements(pump.certifications);
  const out: DefaultMaterial[] = [];
  for (const part of parts) {
    const { materials } = await getFilteredMaterials(part.id, {
      certifications,
      model_id: pump.modelId,
      ...(pump.temperatureC !== null ? { temperature_c: pump.temperatureC } : {}),
      // Vertical pumps are lubricated per bearing group, so the pump's own type does not limit their parts
      ...(pump.lubricationType && !pump.hiTypeCode.startsWith('VS') ? { lubrication_type: pump.lubricationType } : {}),
      ...(pump.api610Class ? { api610_material_class: pump.api610Class } : {}),
    });
    out.push({ componentKey: part.componentKey, displayName: part.displayName, material: pickDefaultMaterial(part.componentKey, materials, pump.sealType) });
  }
  return out;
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
  const defaults = await defaultMaterialsFor({
    hiTypeCode: config.pumpSize.model.family.hiTypeCode,
    modelId: config.pumpSize.modelId,
    certifications: (Array.isArray(config.project.certifications) ? config.project.certifications : []) as CertificationCode[],
    temperatureC: config.fluidTempC === null ? null : Number(config.fluidTempC),
    api610Class: config.project.api610MaterialClass,
    lubricationType: config.lubricationType,
    sealType: config.sealType,
  }, new Set(config.materialSelections.map(m => m.componentKey)));
  const rows = defaults.flatMap(d => (d.material ? [{ configurationId, componentKey: d.componentKey, materialId: d.material.id }] : []));
  // Someone may have chosen a material in the meantime: theirs stays
  const { count } = await prisma.componentMaterialSelectionRecord.createMany({ data: rows, skipDuplicates: true });
  return count;
}
