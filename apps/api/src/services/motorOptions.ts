// The motors a pump can take: one answer for the Motor step and the pump comparison.

import { prisma } from '../lib/prisma.js';

export interface MotorFilter {
  /** Motors linked to this model, plus the general ones that are linked to no model at all */
  modelId?: string;
  minPowerKw?: number;
  /** Project certifications that limit the motor (FM, UL448, BABA, ATEX) */
  certifications: readonly string[];
  inverterDuty?: boolean;
}

/** Motors that suit the model and the certifications, smallest rating first. */
export async function findMotorOptions(f: MotorFilter) {
  const has = (code: string) => f.certifications.includes(code);
  return prisma.motorOption.findMany({
    where: {
      ...(f.modelId ? { OR: [{ pumpModels: { some: { modelId: f.modelId } } }, { pumpModels: { none: {} } }] } : {}),
      ...(f.minPowerKw !== undefined ? { powerKw: { gte: f.minPowerKw } } : {}),
      ...(has('FM') ? { fmApproved: true } : {}),
      ...(has('UL448') ? { ulListed: true } : {}),
      ...(has('BABA') ? { domesticManufactured: true } : {}),
      ...(has('ATEX') ? { hazardousClass: { not: null } } : {}),
      ...(f.inverterDuty ? { isInverterDuty: true } : {}),
    },
    orderBy: { powerKw: 'asc' },
  });
}
