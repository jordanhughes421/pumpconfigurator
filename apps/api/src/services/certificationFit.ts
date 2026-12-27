// Can a pump model be built to a project's certifications? Answered for every search
// result, before any material has been chosen: the pump type must be covered, and every
// required part must have at least one allowed material that qualifies. The material rules
// are those of materialEngine (applyCertFilter), so the search and the Materials step agree.
//
// The function on top holds the rule (unit tested, no database); loading is below.

import { prisma } from '../lib/prisma.js';
import {
  isFirePumpType, needsApi610Approval,
  type CertificationCheck, type CertificationCode, type CertificationFit, type CertificationStatus,
} from '@magnum-opus/shared';
import { API610_MATERIAL_CLASSES, exceedsLeadGuide } from './complianceRules.js';
import { getMutualRequirements } from './certificationEngine.js';
import { applyCertFilter, type CertifiedLookup, type MaterialOption } from './materialEngine.js';

export interface PartChoices {
  componentKey: string;
  displayName: string;
  isWetted: boolean;
  isPressureBoundary: boolean;
  /** The materials allowed for the part at the liquid temperature. */
  materials: MaterialOption[];
}

const names = (parts: PartChoices[]) => {
  const list = parts.map(p => p.displayName);
  return list.length <= 2 ? list.join(' and ') : `${list.slice(0, 2).join(', ')} and ${list.length - 2} more parts`;
};

const FIRE_PUMP_CERTS: readonly CertificationCode[] = ['NFPA20', 'FM', 'UL448'];

/** Check one pump model against the certifications. Pass them with their mutual requirements included. */
export async function assessCertifications(
  hiTypeCode: string, parts: PartChoices[], certs: CertificationCode[],
  certified: CertifiedLookup, api610Class: string | null,
): Promise<CertificationFit> {
  // A type without a parts list (a mistyped code, say) gives nothing to judge: never call that a pass
  if (parts.length === 0) {
    const reason = `The catalog has no parts list for pump type ${hiTypeCode}`;
    return { status: 'check', checks: certs.map(code => ({ code, status: 'check', reason })) };
  }
  // Parts with nothing to choose from say nothing about a certification
  const known = parts.filter(p => p.materials.length > 0);
  const unknown = parts.filter(p => p.materials.length === 0);
  const filter = (materials: MaterialOption[], cert: CertificationCode, part: PartChoices, cls: string | null) =>
    applyCertFilter(materials, cert, part, { certified, api610_material_class: cls });

  /** The parts left without a material under these certifications together. */
  const emptied = async (list: CertificationCode[], cls: string | null) => {
    const out: PartChoices[] = [];
    for (const part of known) {
      let left = part.materials;
      for (const cert of list) left = await filter(left, cert, part, cls);
      if (left.length === 0) out.push(part);
    }
    return out;
  };
  /** The same for API 610: without a class chosen, any class that leaves every part a material will do. */
  const emptiedByApi610 = async (others: CertificationCode[]) => {
    let best: PartChoices[] | null = null;
    for (const cls of api610Class ? [api610Class] : API610_MATERIAL_CLASSES) {
      const lost = await emptied([...others, 'API610'], cls);
      if (lost.length === 0) return lost;
      if (!best || lost.length < best.length) best = lost;
    }
    return best!;
  };

  const checks: CertificationCheck[] = [];
  const before: CertificationCode[] = [];
  for (const code of certs) {
    const add = (status: CertificationStatus, reason: string | null = null) => checks.push({ code, status, reason });
    const lostTo = (list: CertificationCode[]) => (list.includes('API610') ? emptiedByApi610(list.filter(c => c !== 'API610')) : emptied(list, null));

    if (FIRE_PUMP_CERTS.includes(code) && !isFirePumpType(hiTypeCode)) {
      add('cannot', `${hiTypeCode} is not a fire pump type`);
      continue;
    }
    const alone = await lostTo([code]);
    if (alone.length > 0) {
      const what = code === 'API610' ? (api610Class ? `API 610 class ${api610Class}` : 'any API 610 material class') : code;
      add('cannot', `No material for ${names(alone)} meets ${what}`);
      continue;
    }
    before.push(code);
    const together = before.length > 1 ? await lostTo(before) : [];
    if (together.length > 0) {
      add('cannot', `No material for ${names(together)} meets ${before.join(' and ')} together`);
      before.pop();
      continue;
    }

    if (code === 'BABA') {
      add('check', 'Needs the cost and origin of each part');
    } else if (code === 'API610' && needsApi610Approval(hiTypeCode)) {
      add('check', `API 610 accepts ${hiTypeCode} pumps only with the purchaser's approval`);
    } else if (code === 'NSF372') {
      // A weighted average over the wetted parts: sure to pass when each of them can be lead free
      const others = certs.filter(c => c !== 'NSF372' && c !== 'API610');
      const leaded: PartChoices[] = [];
      for (const part of known.filter(p => p.isWetted)) {
        let left = part.materials;
        for (const c of others) left = await filter(left, c, part, null);
        if (!left.some(m => m.lead_content_pct !== null && !exceedsLeadGuide(m.lead_content_pct))) leaded.push(part);
      }
      if (leaded.length > 0) add('check', `The average lead content has to be worked out: no material known to be low in lead for ${names(leaded)}`);
      else if (unknown.some(p => p.isWetted)) add('check', `No materials on file for ${names(unknown.filter(p => p.isWetted))}`);
      else add('can');
    } else {
      const constrained = ['NSF61', 'WRAS'].includes(code) ? unknown.filter(p => p.isWetted)
        : ['FM', 'UL448', 'ATEX', 'CE_PED', 'API610'].includes(code) ? unknown.filter(p => p.isWetted || p.isPressureBoundary) : [];
      if (constrained.length > 0) add('check', `No materials on file for ${names(constrained)}`);
      else add('can');
    }
  }
  const status = (['cannot', 'check'] as const).find(s => checks.some(c => c.status === s)) ?? 'can';
  return { status, checks };
}

// --- Data access ---------------------------------------------------------------

/** The certification answer per model id. Empty when no certification was asked for. */
export async function certificationFits(
  models: { modelId: string; hiTypeCode: string }[],
  certifications: CertificationCode[],
  context: { temperatureC?: number; api610Class: string | null },
): Promise<Map<string, CertificationFit>> {
  const out = new Map<string, CertificationFit>();
  const typeOf = new Map(models.map(m => [m.modelId, m.hiTypeCode]));
  if (certifications.length === 0 || typeOf.size === 0) return out;

  const certs = await getMutualRequirements(certifications);
  const [defs, modelParts, rows] = await Promise.all([
    prisma.componentDefinition.findMany({
      where: { hiTypeCode: { in: [...new Set(typeOf.values())] }, isRequired: true },
      include: { materialOptions: { include: { material: true } } },
      orderBy: { displayOrder: 'asc' },
    }),
    prisma.modelPart.findMany({
      where: { modelId: { in: [...typeOf.keys()] } },
      select: { modelId: true, componentDefId: true, usage: true, materialsCustomized: true, materials: { include: { material: true } } },
    }),
    prisma.materialCertification.findMany({
      where: { isCertified: true, certification: { code: { in: certs } } },
      include: { certification: { select: { code: true } } },
    }),
  ]);

  const certified: CertifiedLookup = new Map();
  for (const r of rows) {
    const byMaterial = certified.get(r.certification.code) ?? new Map();
    byMaterial.set(r.materialId, { requiresCoating: r.requiresCoating, coatingSpec: r.coatingSpecification });
    certified.set(r.certification.code, byMaterial);
  }
  const partOf = new Map(modelParts.map(p => [`${p.modelId}|${p.componentDefId}`, p]));

  type Option = { isDefault: boolean; isStandard: boolean; material: (typeof defs)[number]['materialOptions'][number]['material'] };
  const toMaterials = (options: Option[]): MaterialOption[] => options
    .map(({ material: m, isDefault, isStandard }) => ({
      id: m.id,
      material_code: m.materialCode,
      common_name: m.commonName,
      specification: m.specification ?? undefined,
      uns_number: m.unsNumber ?? undefined,
      material_group: m.materialGroup,
      max_temperature_c: m.maxTemperatureC === null ? null : Number(m.maxTemperatureC),
      lead_content_pct: m.leadContentPct === null ? null : Number(m.leadContentPct),
      is_ferrous: m.isFerrous ?? false,
      domestic_source_available: m.domesticSourceAvailable,
      is_default: isDefault,
      is_standard: isStandard,
      cost_tier: 1,
    }))
    .filter(m => context.temperatureC === undefined || m.max_temperature_c === null || m.max_temperature_c >= context.temperatureC);

  for (const [modelId, hiTypeCode] of typeOf) {
    const parts: PartChoices[] = [];
    for (const d of defs) {
      if (d.hiTypeCode !== hiTypeCode) continue;
      const own = partOf.get(`${modelId}|${d.id}`);
      if (own && own.usage !== 'standard') continue; // left off this model, or optional on it
      parts.push({
        componentKey: d.componentKey,
        displayName: d.displayName,
        isWetted: d.isWetted,
        isPressureBoundary: d.isPressureBoundary,
        materials: toMaterials(own?.materialsCustomized ? own.materials : d.materialOptions),
      });
    }
    out.set(modelId, await assessCertifications(hiTypeCode, parts, certs, certified, context.api610Class));
  }
  return out;
}
