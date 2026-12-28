// Demo mode. The guided tour needs something to show, so it builds one sample project
// (marked is_demo) with a few pumps picked by the selection engine, an issued quote and
// a customer link. Everything it creates hangs on that project and goes with it:
// "Remove demo data" leaves the catalog, real projects, quote numbers and model history
// exactly as they were.
//
// The pure functions at the top hold the rules; the functions below load and save.

import { currentCompanyId, prisma } from '../lib/prisma.js';
import { SPEED_TOLERANCE, type DutyPoint, type PumpCandidate } from '@magnum-opus/shared';
import { ModelPartError } from './modelParts.js';
import { findCandidates } from './selectionEngine.js';
import { defaultHydraulicId } from './hydraulics.js';
import { generateSamplePriceBook } from './pricing.js';
import { issueRevision } from './quotes.js';
import { setShare } from './quoteShare.js';
import { saveDefaultMaterials } from './defaultMaterials.js';
import { seesCost } from './auth.js';


// --- Pure rules --------------------------------------------------------------

export const DEMO_PROJECT_NAME = 'Demo: Harbor water treatment plant';
/** Outside the Q-0001 series, so the demo never uses up a real quote number. */
export const DEMO_QUOTE_NUMBER = 'DEMO-0001';
export const DEMO_CUSTOMER = 'Harbor Water Authority (sample customer)';

export interface DemoDuty { tag: string; service: string; flow_m3h: number; head_m: number; npsha_m: number; quantity: number }

/** The duty points of the sample job. One that no pump in the catalog fits is left out. */
export const DEMO_DUTIES: DemoDuty[] = [
  { tag: 'P-101A/B', service: 'Filtered water transfer', flow_m3h: 120, head_m: 45, npsha_m: 8, quantity: 2 },
  { tag: 'P-201', service: 'Backwash supply', flow_m3h: 450, head_m: 35, npsha_m: 9, quantity: 1 },
  { tag: 'P-301', service: 'High lift to reservoir', flow_m3h: 300, head_m: 80, npsha_m: 10, quantity: 1 },
];

/** The best ranked pump that reaches the duty head without cavitating; the engine has already ordered them. */
export function chooseCandidate<T extends Pick<PumpCandidate, 'at_duty' | 'guardrails'>>(candidates: T[]): T | null {
  return candidates.find(c => (!c.at_duty || (c.at_duty.meets_head && c.at_duty.npsh_margin_m >= 0)) && !c.guardrails?.some(g => g.level === 'red')) ?? null;
}

/** The smallest motor of the pump's speed with at least 10 % over the power at duty; null when none fits. */
export function chooseMotor<T extends { id: string; powerKw: number; speedRpm: number }>(motors: T[], dutyPowerKw: number, pumpSpeedRpm: number): T | null {
  return motors
    .filter(m => m.powerKw >= dutyPowerKw * 1.1 && Math.abs(m.speedRpm - pumpSpeedRpm) <= pumpSpeedRpm * SPEED_TOLERANCE)
    .sort((a, b) => a.powerKw - b.powerKw)[0] ?? null;
}

// --- Data access -------------------------------------------------------------

/** Where the tour goes. Null ids mean that part could not be made. */
export interface DemoState {
  exists: boolean;
  project_id: string | null;
  configuration_id: string | null;
  quote_id: string | null;
  share_token: string | null;
  /** The first pump's duty, for the selection step */
  duty: { flow_m3h: number; head_m: number; npsha_m: number } | null;
}

export async function getDemo(): Promise<DemoState> {
  const project = await prisma.project.findFirst({
    where: { isDemo: true },
    orderBy: { createdAt: 'desc' },
    include: {
      configurations: { orderBy: { createdAt: 'asc' }, take: 1 },
      quotes: { orderBy: { createdAt: 'asc' }, take: 1, include: { share: true } },
    },
  });
  if (!project) return { exists: false, project_id: null, configuration_id: null, quote_id: null, share_token: null, duty: null };
  const c = project.configurations[0];
  const q = project.quotes[0];
  return {
    exists: true,
    project_id: project.id,
    configuration_id: c?.id ?? null,
    quote_id: q?.id ?? null,
    share_token: q?.share?.token ?? null,
    duty: c ? { flow_m3h: Number(c.dutyFlowM3h), head_m: Number(c.dutyHeadM), npsha_m: Number(c.npshaM) } : null,
  };
}

/**
 * Build the sample project, or hand back the one that is there. `role` is the role of
 * the person starting the tour (null while sign-in is off); only someone who may see
 * and set prices gets the sample price book put in use.
 */
export function startDemo(role: string | null, userName: string | null): Promise<DemoState> {
  // Two starts at once (a double click) must not build two sample projects
  const company = currentCompanyId();
  let running = starting.get(company);
  if (!running) {
    running = buildDemo(role, userName).finally(() => { starting.delete(company); });
    starting.set(company, running);
  }
  return running;
}
const starting = new Map<string, Promise<DemoState>>();

async function buildDemo(role: string | null, userName: string | null): Promise<DemoState> {
  const existing = await getDemo();
  if (existing.exists) return existing;

  // Pick the pumps first, so an empty catalog leaves nothing behind
  const picks: { duty: DemoDuty; pick: PumpCandidate }[] = [];
  for (const duty of DEMO_DUTIES) {
    const full: DutyPoint = { flow_m3h: duty.flow_m3h, head_m: duty.head_m, npsha_m: duty.npsha_m, fluid_sg: 1, fluid_viscosity_cst: 1, fluid_temperature_c: 20, fluid_type: 'water' };
    const pick = chooseCandidate(await findCandidates(full, { installation_type: 'horizontal', vfd: false, certifications: [], cmtr_level: 'none' }));
    if (pick) picks.push({ duty, pick });
  }
  if (picks.length === 0) throw new ModelPartError(409, 'The tour needs pumps in the catalog and found none that fit its sample duty points. Load the catalog first, under Catalog, Import.');

  // Prices make the quote worth looking at. Never displace a real book: only when none is in use.
  let demoPriceBookId: string | null = null;
  if (seesCost(role) && !(await prisma.priceBook.findFirst({ where: { status: 'active' } }))) {
    const hadSample = await prisma.priceBook.findFirst({ where: { isSample: true } });
    const bookId = await generateSamplePriceBook();
    if (!hadSample) demoPriceBookId = bookId;
  }

  const project = await prisma.project.create({
    data: { name: DEMO_PROJECT_NAME, description: 'Sample data for the guided tour. Remove it from the project list at any time.', isDemo: true, demoPriceBookId },
  });

  const lines: { configurationId: string; quantity: number; sortOrder: number }[] = [];
  for (const [i, { duty, pick }] of picks.entries()) {
    const size = await prisma.pumpSize.findUnique({ where: { id: pick.pump_size_id }, select: { modelId: true } });
    if (!size) continue;
    // The motors the Motor step offers: those of this model and those of no model
    const motors = await prisma.motorOption.findMany({ where: { OR: [{ pumpModels: { some: { modelId: size.modelId } } }, { pumpModels: { none: {} } }] } });
    const motor = chooseMotor(motors.map(m => ({ id: m.id, powerKw: Number(m.powerKw), speedRpm: m.speedRpm })), pick.at_duty?.power_kw ?? pick.rated_power_kw, pick.speed_rpm);
    const config = await prisma.pumpConfigurationRecord.create({
      data: {
        projectId: project.id,
        pumpSizeId: pick.pump_size_id,
        hydraulicId: await defaultHydraulicId(size.modelId),
        tagNumber: duty.tag,
        service: duty.service,
        dutyFlowM3h: duty.flow_m3h,
        dutyHeadM: duty.head_m,
        npshaM: duty.npsha_m,
        fluidSg: 1,
        fluidTempC: 20,
        fluidName: 'Water',
        impellerTrimMm: pick.at_duty?.trim_mm ?? pick.impeller_diameter_mm,
        speedRpm: pick.speed_rpm,
        motorOptionId: motor?.id ?? null,
        sealType: 'single_mechanical',
        couplingType: 'flexible_disc',
        // Keep the order of the duty list even when rows are made within the same millisecond
        createdAt: new Date(Date.now() + i),
      },
    });
    await saveDefaultMaterials(config.id);
    lines.push({ configurationId: config.id, quantity: duty.quantity, sortOrder: i });
  }

  const quote = await prisma.quote.create({
    data: {
      projectId: project.id,
      number: DEMO_QUOTE_NUMBER,
      customerName: DEMO_CUSTOMER,
      customerRef: 'RFQ-2291',
      discountPct: 5,
      notes: 'Sample quote made by the guided tour. Ex works. Payment 30 days net.',
      lines: { create: lines },
    },
  });
  await issueRevision(quote.id, 'Sample quote of the guided tour', userName, null, { pin: false, check: false });
  await setShare(quote.id, {}, userName);
  return getDemo();
}

/** Remove every demo project with its pumps, quotes and customer links, and the sample price book the tour put in use. */
export async function removeDemo(): Promise<{ removed: number }> {
  const projects = await prisma.project.findMany({ where: { isDemo: true }, select: { id: true, demoPriceBookId: true } });
  for (const p of projects) {
    await prisma.$transaction([
      prisma.componentMaterialSelectionRecord.deleteMany({ where: { configuration: { projectId: p.id } } }),
      // Quote lines go with the pumps, quotes and their links with the project
      prisma.pumpConfigurationRecord.deleteMany({ where: { projectId: p.id } }),
      prisma.project.delete({ where: { id: p.id } }),
    ]);
    // Only a book the tour made, and only while it is still the generated sample
    if (p.demoPriceBookId) await prisma.priceBook.deleteMany({ where: { id: p.demoPriceBookId, isSample: true } });
  }
  return { removed: projects.length };
}
