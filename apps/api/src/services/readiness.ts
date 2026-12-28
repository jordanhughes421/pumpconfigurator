// Ready to quote — the one check of a configured pump. The configurator's step ticks and
// Compliance step, the quote page and the issuing of a quote all read this result, so
// no screen can say something else. The hydraulic and motor rules are pure and shared
// (packages/shared/src/pumpReadiness.ts); materials and certifications come from the
// validation engine.

import { prisma } from '../lib/prisma.js';
import {
  checkPump, correctForViscosity, isDoubleSuctionType,
  type CertificationCode, type PumpLimits, type ReadinessArea, type ReadinessMessage,
} from '@magnum-opus/shared';
import { ModelPartError } from './modelParts.js';
import { validateMaterialSelection, type ValidationMessage } from './validationEngine.js';
import { getMutualRequirements } from './certificationEngine.js';
import { getScaledCurveSet } from './curveEngine.js';
import { effectiveTrimLimits, hydraulicMessages } from './hydraulics.js';
import { driveMessages } from './drives.js';
import { saveDefaultMaterials } from './defaultMaterials.js';

// --- Pure rules --------------------------------------------------------------

export interface Readiness {
  /** invalid: something blocks a quote. warning: only things to review. */
  status: 'valid' | 'warning' | 'invalid';
  messages: ReadinessMessage[];
  summary: { hard_blocks: number; cert_blocks: number; warnings: number; advisories: number };
}

/** A certification that could not be judged for want of data is a thing to review, not a failure. */
export const withoutMissingData = (m: ValidationMessage): ValidationMessage =>
  (m.tier === 'cert_block' && m.code.endsWith('_NOT_EVALUATED') ? { ...m, tier: 'warning' } : m);

export function summarize(messages: ReadinessMessage[]): Readiness {
  const n = (tier: ReadinessMessage['tier']) => messages.filter(m => m.tier === tier).length;
  const summary = { hard_blocks: n('hard_block'), cert_blocks: n('cert_block'), warnings: n('warning'), advisories: n('advisory') };
  return {
    status: summary.hard_blocks + summary.cert_blocks > 0 ? 'invalid' : summary.warnings > 0 ? 'warning' : 'valid',
    messages,
    summary,
  };
}

export const blocksOf = (r: Pick<Readiness, 'messages'>) => r.messages.filter(m => m.tier === 'hard_block' || m.tier === 'cert_block');

export const warningsOf = (r: Pick<Readiness, 'messages'>) => r.messages.filter(m => m.tier === 'warning');

/** `warnings` do not stop a quote; they are kept with each pump on the revision that is issued. */
export interface PumpProblems { configuration_id: string; pump: string; blocks: string[]; warnings: ReadinessMessage[] }

/** Why a quote cannot be issued, naming each pump, or null when every pump may be offered. */
export function notReadyMessage(pumps: Omit<PumpProblems, 'warnings'>[]): string | null {
  const bad = pumps.filter(p => p.blocks.length > 0);
  if (bad.length === 0) return null;
  const each = bad.map(p => `${p.pump}: ${p.blocks[0]}${p.blocks.length > 1 ? ` (and ${p.blocks.length - 1} more)` : ''}`);
  return `This quote is not ready. ${each.join(' ')}`;
}

/** The reason someone typed for quoting a pump that fails its checks. */
export function parseOverrideReason(input: unknown): string | null {
  if (input === undefined || input === null || input === '') return null;
  if (typeof input !== 'string' || input.trim().length < 5 || input.trim().length > 500) {
    throw new ModelPartError(400, 'Give a reason of 5 to 500 characters for issuing a pump that fails its checks');
  }
  return input.trim();
}

// --- Data access -------------------------------------------------------------

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

async function loadPump(id: string) {
  const config = await prisma.pumpConfigurationRecord.findUnique({
    where: { id },
    include: {
      pumpSize: { include: { model: { include: { family: true } } } },
      hydraulic: true, motor: true, drive: true, materialSelections: true, project: true,
      specialRequests: { where: { category: 'trim', status: 'approved' }, select: { id: true } },
    },
  });
  if (!config) throw new ModelPartError(404, 'Configuration not found');
  return config;
}

type LoadedPump = Awaited<ReturnType<typeof loadPump>>;

function hydraulicOf(c: LoadedPump) {
  return c.hydraulic && { code: c.hydraulic.code, status: c.hydraulic.status, minTrimMm: num(c.hydraulic.minTrimMm), maxTrimMm: num(c.hydraulic.maxTrimMm) };
}

/** Check one pump and remember the result on it. */
export async function checkConfiguration(id: string): Promise<Readiness> {
  let c = await loadPump(id);
  // Pumps made before defaults were saved with the pump, and never opened since
  if (c.materialSelections.length === 0 && await saveDefaultMaterials(id) > 0) c = await loadPump(id);

  const model = c.pumpSize.model;
  const hiTypeCode = model.family.hiTypeCode;
  const certs = await getMutualRequirements((Array.isArray(c.project.certifications) ? c.project.certifications : []) as CertificationCode[]);
  const modelTrim = { minImpellerMm: Number(model.minImpellerMm), maxImpellerMm: Number(model.maxImpellerMm) };
  const hydraulic = hydraulicOf(c);
  const trim = num(c.impellerTrimMm);
  const range = effectiveTrimLimits(modelTrim, hydraulic);
  const speedRpm = c.speedRpm ?? c.pumpSize.speedRpm;

  const water = await getScaledCurveSet(c.pumpSizeId, speedRpm, trim ?? undefined, c.hydraulicId);
  const viscosity = num(c.fluidViscosityCst);
  const corrected = water && viscosity && viscosity > 0
    ? correctForViscosity(water, { viscosityCst: viscosity, stages: c.numStages || 1, doubleSuction: isDoubleSuctionType(hiTypeCode) })
    : null;

  const pump = checkPump({
    curves: corrected ? corrected.curves : water,
    hiTypeCode,
    dutyFlowM3h: Number(c.dutyFlowM3h), dutyHeadM: Number(c.dutyHeadM), npshaM: num(c.npshaM),
    fluidSg: Number(c.fluidSg) || 1, fluidTempC: num(c.fluidTempC),
    trimMm: trim, minTrimMm: range.min_mm, maxTrimMm: range.max_mm, trimApproved: c.specialRequests.length > 0,
    speedRpm,
    size: { minFlowM3h: num(c.pumpSize.minFlowM3h), diameterMm: Number(c.pumpSize.impellerDiameterMm), speedRpm: c.pumpSize.speedRpm, ratedFlowM3h: num(c.pumpSize.ratedFlowM3h), ratedNpshrM: num(c.pumpSize.ratedNpshrM) },
    model: { suctionSizeMm: num(model.suctionSizeMm), maxTemperatureC: num(model.maxTemperatureC), maxPressureBar: num(model.maxPressureBar), maxPowerKw: num(model.maxPowerKw) },
    motor: c.motor && {
      powerKw: Number(c.motor.powerKw), serviceFactor: Number(c.motor.serviceFactor) || 1, speedRpm: c.motor.speedRpm, name: c.motor.modelNumber ?? `${Number(c.motor.powerKw)} kW`,
    },
    hasDrive: c.drive !== null,
    api610: certs.includes('API610'),
  });

  const materials = (await validateMaterialSelection(
    c.materialSelections.map(ms => ({ component_key: ms.componentKey, material_id: ms.materialId, component_cost: num(ms.componentCost), is_domestic: ms.isDomestic })),
    hiTypeCode, certs,
    { pump_size_id: c.pumpSizeId, num_stages: c.numStages, manufactured_in_us: c.manufacturedInUs, api610_material_class: c.project.api610MaterialClass },
  )).map(withoutMissingData);

  const area = (a: ReadinessArea) => <T extends object>(m: T) => ({ ...m, area: a });
  const result = summarize([
    ...pump,
    ...hydraulicMessages(hydraulic).map(area('hydraulic')),
    ...driveMessages(c.motor, c.drive).map(area('motor')),
    ...materials.map(m => ({ ...m, area: (m.tier === 'cert_block' || /^(NSF|BABA|API)/.test(m.code) ? 'certifications' : 'materials') as ReadinessArea })),
  ]);
  await prisma.pumpConfigurationRecord.updateMany({
    where: { id },
    data: { validationStatus: result.status, validationMessages: result.messages as unknown as object[] },
  });
  return result;
}

/** What stops each of these pumps from being quoted, and what to review. */
export async function problemsOf(ids: string[]): Promise<PumpProblems[]> {
  const out: PumpProblems[] = [];
  for (const id of ids) {
    const c = await prisma.pumpConfigurationRecord.findUnique({ where: { id }, include: { pumpSize: { include: { model: true } } } });
    if (!c) continue;
    const result = await checkConfiguration(id);
    out.push({ configuration_id: id, pump: c.tagNumber || `${c.pumpSize.model.modelCode} ${c.pumpSize.sizeDesignation}`, blocks: blocksOf(result).map(b => b.message), warnings: warningsOf(result) });
  }
  return out;
}

/** What values this size may be set to, with the combination given or the pump's own. */
export async function limitsOf(pumpSizeId: string, hydraulicId: string | null, configurationId?: string): Promise<PumpLimits | null> {
  const size = await prisma.pumpSize.findUnique({ where: { id: pumpSizeId }, include: { model: true } });
  if (!size) return null;
  const h = hydraulicId ? await prisma.modelHydraulic.findUnique({ where: { id: hydraulicId } }) : null;
  const range = effectiveTrimLimits(
    { minImpellerMm: Number(size.model.minImpellerMm), maxImpellerMm: Number(size.model.maxImpellerMm) },
    h && { minTrimMm: num(h.minTrimMm), maxTrimMm: num(h.maxTrimMm) },
  );
  return {
    catalogSpeedRpm: Math.max(size.speedRpm, size.model.ratedSpeedRpm),
    minTrimMm: range.min_mm,
    maxTrimMm: range.max_mm,
    maxStages: Math.max(size.numStages, size.model.maxStages),
    trimApproved: configurationId
      ? await prisma.specialRequest.count({ where: { configurationId, category: 'trim', status: 'approved' } }) > 0
      : false,
  };
}
