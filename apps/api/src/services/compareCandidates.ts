// Side-by-side comparison of search results. The search answers how each pump runs; this
// adds what it would be built from, the motor it would take and what it would cost, as a
// pump would have them right after it is selected. Nothing is saved.
//
// The pure functions at the top hold the rules; the function below loads.

import {
  CERTIFICATION_CODES, SPEED_TOLERANCE, requiredKw, smallestFittingMotor,
  type CandidateComparison, type CertificationCode, type ComparedMaterial, type PumpComparison, type SizingInput,
} from '@magnum-opus/shared';
import { prisma } from '../lib/prisma.js';
import { isApi610MaterialClass } from './complianceRules.js';
import { defaultMaterialsFor, type DefaultMaterial } from './defaultMaterials.js';
import { ModelPartError } from './modelParts.js';
import { findMotorOptions } from './motorOptions.js';
import { priceUnconfigured, type UnconfiguredPump } from './pricing.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_COMPARED = 3;

// --- Pure rules (unit tested, no database) -------------------------------------

export interface CompareRequest {
  pumps: { pump_size_id: string; speed_rpm: number; duty_power_kw: number | null }[];
  certifications: CertificationCode[];
  api610_material_class: string | null;
  temperature_c: number | null;
  /** The search was for a variable speed drive */
  vfd: boolean;
}

export function parseCompareRequest(body: any): { error: string } | { request: CompareRequest } {
  const list = body?.pumps;
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_COMPARED) return { error: `pumps must be a list of 1 to ${MAX_COMPARED} pumps` };
  const pumps: CompareRequest['pumps'] = [];
  for (const p of list) {
    if (typeof p?.pump_size_id !== 'string' || !UUID.test(p.pump_size_id)) return { error: 'pump_size_id must be a valid ID' };
    if (pumps.some(x => x.pump_size_id === p.pump_size_id)) return { error: 'The same pump is listed twice' };
    if (!(typeof p.speed_rpm === 'number' && p.speed_rpm > 0)) return { error: 'speed_rpm must be greater than 0' };
    if (p.duty_power_kw != null && !(typeof p.duty_power_kw === 'number' && p.duty_power_kw > 0)) return { error: 'duty_power_kw must be greater than 0, or left out' };
    pumps.push({ pump_size_id: p.pump_size_id, speed_rpm: p.speed_rpm, duty_power_kw: p.duty_power_kw ?? null });
  }
  const certifications = body.certifications ?? [];
  if (!Array.isArray(certifications) || certifications.some(c => !(CERTIFICATION_CODES as readonly string[]).includes(c))) return { error: 'certifications has an unknown code' };
  const cls = body.api610_material_class ?? null;
  if (cls !== null && !isApi610MaterialClass(cls)) return { error: 'api610_material_class must be an API 610 material class, such as S-6' };
  const temp = body.temperature_c ?? null;
  if (temp !== null && !(typeof temp === 'number' && Number.isFinite(temp))) return { error: 'temperature_c must be a number' };
  return { request: { pumps, certifications, api610_material_class: cls, temperature_c: temp, vfd: body.vfd === true } };
}

/** The part that stands for each role, over the parts lists of all pump types; the first one a type has is shown. */
export const ROLE_PARTS: Record<ComparedMaterial['role'], readonly string[]> = {
  casing: ['barrel', 'casing', 'upper_casing', 'casing_upper', 'volute_casing', 'stage_casings', 'bowls', 'propeller_casing'],
  impeller: ['impeller', 'impellers', 'propeller'],
  shaft: ['shaft', 'pump_shaft', 'bowl_shaft', 'high_speed_shaft'],
};

export function mainMaterials(defaults: Pick<DefaultMaterial, 'componentKey' | 'displayName' | 'material'>[]): ComparedMaterial[] {
  return (Object.keys(ROLE_PARTS) as ComparedMaterial['role'][]).map(role => {
    const d = ROLE_PARTS[role].map(key => defaults.find(x => x.componentKey === key)).find(x => x);
    return { role, part: d?.displayName ?? null, material: d?.material?.common_name ?? null };
  });
}

/**
 * What to size the motor on. A pump slowed down by a drive takes a motor of its catalog
 * speed, and a motor gives less power at reduced speed (its torque is what is limited), so
 * the power is raised by the speed ratio.
 */
export function motorBasis(
  pump: { runningRpm: number; catalogRpm: number; dutyKw: number | null }, certifications: readonly string[],
): { sizing: SizingInput; motorRpm: number } {
  const slowed = pump.runningRpm < pump.catalogRpm * (1 - SPEED_TOLERANCE);
  const motorRpm = slowed ? pump.catalogRpm : pump.runningRpm;
  return {
    motorRpm,
    sizing: {
      basis: certifications.includes('API610') ? 'api610' : 'duty',
      dutyKw: pump.dutyKw === null ? null : pump.dutyKw * (motorRpm / pump.runningRpm),
      endOfCurveKw: null,
      useServiceFactor: false,
    },
  };
}

// --- Data access ---------------------------------------------------------------

export async function compareCandidates(req: CompareRequest): Promise<PumpComparison> {
  const sizes = await prisma.pumpSize.findMany({
    where: { id: { in: req.pumps.map(p => p.pump_size_id) } },
    include: { model: { include: { family: { select: { hiTypeCode: true } } } } },
  });

  const compared: Omit<CandidateComparison, 'price'>[] = [];
  const toPrice: UnconfiguredPump[] = [];
  for (const p of req.pumps) {
    const size = sizes.find(s => s.id === p.pump_size_id);
    if (!size) throw new ModelPartError(404, 'A pump in this comparison is no longer in the catalog. Search again.');
    const [materials, options] = await Promise.all([
      defaultMaterialsFor({
        hiTypeCode: size.model.family.hiTypeCode, modelId: size.modelId, certifications: req.certifications,
        temperatureC: req.temperature_c, api610Class: req.api610_material_class, lubricationType: null, sealType: null,
      }),
      findMotorOptions({ modelId: size.modelId, certifications: req.certifications, inverterDuty: req.vfd }),
    ]);

    const { sizing, motorRpm } = motorBasis({ runningRpm: p.speed_rpm, catalogRpm: size.speedRpm, dutyKw: p.duty_power_kw }, req.certifications);
    const motor = sizing.dutyKw === null ? null : smallestFittingMotor(
      sizing, options.map(o => ({ option: o, powerKw: Number(o.powerKw), serviceFactor: Number(o.serviceFactor) || 1, speedRpm: o.speedRpm })), motorRpm,
    );
    compared.push({
      pump_size_id: size.id,
      materials: mainMaterials(materials),
      motor: {
        status: motor ? 'found' : sizing.dutyKw === null ? 'not_sized' : 'none',
        motor: motor && {
          id: motor.option.id,
          name: [motor.option.manufacturer, motor.option.modelNumber].filter(Boolean).join(' '),
          power_kw: motor.powerKw, speed_rpm: motor.speedRpm,
          enclosure: motor.option.enclosure || null, efficiency_class: motor.option.efficiencyClass || null,
        },
        required_kw: motor ? requiredKw(sizing, motor.powerKw) : null,
      },
    });
    toPrice.push({
      size,
      motor: motor?.option ?? null,
      materials: materials.flatMap(m => (m.material ? [{ componentKey: m.componentKey, materialId: m.material.id, materialName: m.material.common_name }] : [])),
    });
  }

  const { book, prices } = await priceUnconfigured(toPrice);
  return {
    price_book: book,
    pumps: compared.map((c, i) => {
      const { pump, motor } = prices[i];
      return { ...c, price: { pump, motor, total: pump !== null && motor !== null ? Math.round((pump + motor) * 100) / 100 : null } };
    }),
  };
}
