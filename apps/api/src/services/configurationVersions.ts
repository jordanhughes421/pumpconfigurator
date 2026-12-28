// Saved versions of a configured pump. The pump itself is overwritten by every edit, so a
// version is a complete snapshot of it: duty and liquid, selection, seal and driver,
// material per component, the project's certifications and the result of the checks at
// that moment. A version never changes. Two versions, or a version and the pump as it is
// now, are compared field by field.
//
// Versions are saved by a person, when a pump is first picked, and when a quote with the
// pump is issued. No price or internal cost is ever kept in one.
//
// The pure functions at the top hold the rules; the functions below load and save.

import { LIQUID_KIND_LABELS, type LiquidKind, type ReadinessMessage, type SystemInputs } from '@magnum-opus/shared';
import { prisma } from '../lib/prisma.js';
import { driveLabel } from './drives.js';
import { recordError } from './errorMonitor.js';
import { getPumpMiscItems } from './miscItems.js';
import { ModelPartError } from './modelParts.js';
import { checkConfiguration, type Readiness } from './readiness.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// --- Pure rules --------------------------------------------------------------

type Value = string | number | boolean | null;
type Fields = Record<string, Value>;

export interface PumpSnapshot {
  v: 1;
  duty: Fields;
  selection: Fields;
  equipment: Fields;
  materials: { component_key: string; name: string; material: string; part_number: string | null; coating: string | null; is_domestic: boolean | null }[];
  certifications: string[];
  project: Fields;
  details: Fields;
  system: Fields | null;
  properties: { key: string; component: string; name: string; unit: string | null; value: Value }[];
  misc: { id: string; description: string; quantity: number; unit: string; part_number: string | null; material: string | null }[];
  requests: { id: string; title: string; status: string }[];
  checks: Pick<Readiness, 'status' | 'summary' | 'messages'>;
}

export const SECTIONS = ['duty', 'selection', 'equipment', 'materials', 'certifications', 'other'] as const;
export type VersionSection = (typeof SECTIONS)[number];

export const SECTION_LABELS: Record<VersionSection, string> = {
  duty: 'Duty point and liquid',
  selection: 'Pump selection',
  equipment: 'Seal, motor, drive and baseplate',
  materials: 'Materials',
  certifications: 'Certifications',
  other: 'Tag, system and extras',
};

type Quantity = 'flow' | 'head' | 'length' | 'power' | 'temp' | 'pressure' | 'viscosity';

export interface VersionRow {
  section: VersionSection;
  /** The component or item the row is about; null when the section says enough */
  where: string | null;
  what: string;
  before: string | number | null;
  after: string | number | null;
  changed: boolean;
  /** Physical quantity of a number, so the screen can show it in the chosen units */
  quantity?: Quantity;
  /** A stored key such as single_mechanical, which the screen puts in words */
  coded?: true;
  /** Unit of a property as entered in the catalog */
  unit?: string;
}

export interface CheckRow {
  change: 'new' | 'resolved' | 'changed' | 'same';
  before: ReadinessMessage | null;
  after: ReadinessMessage | null;
}

export interface VersionComparison {
  rows: VersionRow[];
  checks: CheckRow[];
  /** Differences in all, the checks included */
  changes: number;
}

type FieldSpec = [key: string, label: string, how?: Quantity | 'coded'];

const DUTY_FIELDS: FieldSpec[] = [
  ['flow_m3h', 'Flow', 'flow'], ['head_m', 'Head', 'head'], ['npsha_m', 'NPSH available', 'head'],
  ['liquid', 'Liquid'], ['liquid_name', 'Liquid name'], ['glycol_pct', 'Glycol, % by mass'], ['sg', 'Specific gravity'],
  ['temp_c', 'Temperature', 'temp'], ['viscosity_cst', 'Viscosity', 'viscosity'],
  ['vapor_pressure_bar', 'Vapor pressure (absolute)', 'pressure'], ['suction_pressure_bar', 'Suction pressure (gauge)', 'pressure'],
];
const SELECTION_FIELDS: FieldSpec[] = [
  ['model', 'Model'], ['size', 'Size'], ['hi_type', 'Pump type'], ['trim_mm', 'Impeller diameter', 'length'],
  ['speed_rpm', 'Speed, rpm'], ['stages', 'Stages'], ['hydraulic', 'Impeller and volute'], ['construction', 'Construction'],
];
const EQUIPMENT_FIELDS: FieldSpec[] = [
  ['seal_type', 'Seal', 'coded'], ['seal_plan', 'Seal plan'], ['seal_face', 'Seal faces', 'coded'], ['seal_elastomer', 'Seal elastomer', 'coded'],
  ['coupling', 'Coupling', 'coded'], ['lubrication', 'Lubrication', 'coded'], ['bearing_lubrication', 'Bearing lubrication'],
  ['motor', 'Motor'], ['motor_power_kw', 'Motor power', 'power'], ['motor_speed_rpm', 'Motor speed, rpm'], ['drive', 'Variable speed drive'],
  ['baseplate', 'Baseplate', 'coded'], ['baseplate_material', 'Baseplate material', 'coded'], ['drip_rim', 'Baseplate drip rim'],
  ['drain', 'Baseplate drain'], ['grout', 'Baseplate grout', 'coded'], ['baseplate_domestic', 'Baseplate made in the US'],
];
const PROJECT_FIELDS: FieldSpec[] = [['cmtr_level', 'Material test reports'], ['api610_class', 'API 610 material class']];
const DETAIL_FIELDS: FieldSpec[] = [
  ['tag', 'Tag'], ['service', 'Service'], ['made_in_us', 'Pump made in the US'], ['data_sheet_format', 'Data sheet format', 'coded'],
];
const SYSTEM_FIELDS: FieldSpec[] = [
  ['static_head_m', 'Static head', 'head'], ['friction_head_m', 'Friction loss', 'head'], ['static_range_m', 'Static head variation', 'head'],
  ['arrangement', 'Arrangement', 'coded'], ['pumps', 'Pumps in the set'], ['variable_speed', 'Variable speed'], ['min_speed_pct', 'Lowest speed, %'],
];

const show = (v: Value | undefined): string | number | null => (typeof v === 'boolean' ? (v ? 'Yes' : 'No') : v ?? null);

/** Pair two keyed lists in the order of the newer one, items that are gone last. */
function pairs<T>(before: T[], after: T[], key: (t: T) => string): [T | null, T | null][] {
  const old = new Map(before.map(t => [key(t), t]));
  const now = new Set(after.map(key));
  return [
    ...after.map((t): [T | null, T | null] => [old.get(key(t)) ?? null, t]),
    ...before.filter(t => !now.has(key(t))).map((t): [T | null, T | null] => [t, null]),
  ];
}

const sameCheck = (m: ReadinessMessage) => `${m.code}|${m.component_key ?? ''}`;

/**
 * What became of each check. The same message is unchanged. The same check with other
 * numbers or another severity is "changed", when it is clear which one it was; several
 * of a kind are told apart by their text only, and count as resolved and new.
 */
export function compareChecks(before: ReadinessMessage[], after: ReadinessMessage[]): CheckRow[] {
  const left = [...before];
  const rows: CheckRow[] = [];
  const fresh: ReadinessMessage[] = [];
  for (const m of after) {
    const i = left.findIndex(b => b.tier === m.tier && sameCheck(b) === sameCheck(m) && b.message === m.message);
    if (i >= 0) rows.push({ change: 'same', before: left.splice(i, 1)[0], after: m });
    else fresh.push(m);
  }
  for (const m of fresh) {
    const was = left.filter(b => sameCheck(b) === sameCheck(m));
    if (was.length === 1 && fresh.filter(f => sameCheck(f) === sameCheck(m)).length === 1) {
      left.splice(left.indexOf(was[0]), 1);
      rows.push({ change: 'changed', before: was[0], after: m });
    } else {
      rows.push({ change: 'new', before: null, after: m });
    }
  }
  rows.push(...left.map((b): CheckRow => ({ change: 'resolved', before: b, after: null })));
  const order = { new: 0, changed: 1, resolved: 2, same: 3 };
  return rows.sort((a, b) => order[a.change] - order[b.change]);
}

/** Every field of two states of a pump, side by side, with what differs marked. A field empty in both is left out. */
export function comparePumpSnapshots(before: PumpSnapshot, after: PumpSnapshot): VersionComparison {
  const rows: VersionRow[] = [];
  const add = (row: Omit<VersionRow, 'changed' | 'before' | 'after'> & { before: Value | undefined; after: Value | undefined }) => {
    const b = show(row.before), a = show(row.after);
    if (b === null && a === null) return;
    rows.push({ ...row, before: b, after: a, changed: b !== a });
  };
  const fields = (section: VersionSection, where: string | null, b: Fields | null, a: Fields | null, specs: FieldSpec[]) => {
    for (const [key, what, how] of specs) {
      // A version saved before a field existed says nothing about it
      if ((b && !(key in b)) || (a && !(key in a))) continue;
      add({ section, where, what, before: b?.[key], after: a?.[key], ...(how === 'coded' ? { coded: true as const } : how ? { quantity: how } : {}) });
    }
  };

  fields('duty', null, before.duty, after.duty, DUTY_FIELDS);
  fields('selection', null, before.selection, after.selection, SELECTION_FIELDS);
  fields('equipment', null, before.equipment, after.equipment, EQUIPMENT_FIELDS);

  for (const [b, a] of pairs(before.materials, after.materials, m => m.component_key)) {
    const where = (a ?? b)!.name;
    add({ section: 'materials', where, what: 'Material', before: b?.material, after: a?.material });
    // What hangs on the part only matters while the part is there in both
    if (!b || !a) continue;
    add({ section: 'materials', where, what: 'Part number', before: b.part_number, after: a.part_number });
    add({ section: 'materials', where, what: 'Coating', before: b.coating, after: a.coating });
    add({ section: 'materials', where, what: 'US origin', before: b.is_domestic, after: a.is_domestic });
  }

  for (const [b, a] of pairs(before.certifications, after.certifications, c => c)) {
    add({ section: 'certifications', where: null, what: (a ?? b)!, before: b === null ? 'Not required' : 'Required', after: a === null ? 'Not required' : 'Required' });
  }
  fields('certifications', null, before.project, after.project, PROJECT_FIELDS);

  fields('other', null, before.details, after.details, DETAIL_FIELDS);
  if (before.system || after.system) fields('other', 'System', before.system, after.system, SYSTEM_FIELDS);
  for (const [b, a] of pairs(before.properties, after.properties, p => p.key)) {
    const p = (a ?? b)!;
    add({ section: 'other', where: p.component, what: p.name, before: b?.value, after: a?.value, ...(p.unit ? { unit: p.unit } : {}) });
  }
  const misc = (m: PumpSnapshot['misc'][number] | null) =>
    m && [`${m.quantity} ${m.unit}`, m.part_number, m.material].filter(Boolean).join(', ');
  for (const [b, a] of pairs(before.misc, after.misc, m => m.id)) {
    if (a && b && a.description !== b.description) add({ section: 'other', where: 'Extra item', what: 'Description', before: b.description, after: a.description });
    add({ section: 'other', where: 'Extra item', what: (a ?? b)!.description, before: misc(b), after: misc(a) });
  }
  for (const [b, a] of pairs(before.requests, after.requests, r => r.id)) {
    add({ section: 'other', where: 'Special request', what: (a ?? b)!.title, before: b?.status, after: a?.status, coded: true });
  }

  const checks = compareChecks(before.checks.messages, after.checks.messages);
  return { rows, checks, changes: rows.filter(r => r.changed).length + checks.filter(c => c.change !== 'same').length };
}

export function parseVersionNote(input: unknown): string | null {
  if (input === undefined || input === null) return null;
  if (typeof input !== 'string' || input.trim().length > 300) throw new ModelPartError(400, 'The note must be text of at most 300 characters');
  return input.trim() || null;
}

// --- Data access -------------------------------------------------------------

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const asSnapshot = (v: unknown) => v as PumpSnapshot;

/** The pump as it is now, checked now. */
export async function takePumpSnapshot(id: string): Promise<PumpSnapshot> {
  if (!UUID.test(id)) throw new ModelPartError(400, 'Invalid configuration ID');
  // First: this also saves the default materials of a pump that has none yet
  const checks = await checkConfiguration(id);
  const c = await prisma.pumpConfigurationRecord.findUnique({
    where: { id },
    include: {
      pumpSize: { include: { model: { include: { family: true, parts: { where: { usage: 'not_used' }, include: { componentDef: true } } } } } },
      project: true, motor: true, drive: true, baseplate: true, construction: true, hydraulic: true,
      materialSelections: { include: { material: true, partNumber: true } },
      propertyValues: { include: { propertyDef: true } },
      bearingLubrication: { orderBy: { bearingGroup: 'asc' } },
      specialRequests: { orderBy: { createdAt: 'asc' } },
    },
  });
  if (!c) throw new ModelPartError(404, 'Configuration not found');
  const model = c.pumpSize.model;
  const defs = await prisma.componentDefinition.findMany({ where: { hiTypeCode: model.family.hiTypeCode }, orderBy: { displayOrder: 'asc' } });
  const nameOf = new Map(defs.map(d => [d.componentKey, d.displayName]));
  const place = new Map(defs.map((d, i) => [d.componentKey, i]));
  const byPlace = <T extends { componentKey: string }>(a: T, b: T) => (place.get(a.componentKey) ?? 999) - (place.get(b.componentKey) ?? 999);
  const notUsed = new Set(model.parts.map(p => p.componentDef.componentKey));
  const system = c.systemCurve as unknown as SystemInputs | null;
  const misc = await getPumpMiscItems(id);
  const m = c.motor;

  return {
    v: 1,
    duty: {
      flow_m3h: Number(c.dutyFlowM3h), head_m: Number(c.dutyHeadM),
      // The column has no empty state: 0 means it was not given
      npsha_m: Number(c.npshaM) || null,
      liquid: c.liquidKind ? LIQUID_KIND_LABELS[c.liquidKind as LiquidKind] ?? c.liquidKind : null, liquid_name: c.fluidName, glycol_pct: num(c.glycolPct),
      sg: Number(c.fluidSg), temp_c: num(c.fluidTempC), viscosity_cst: num(c.fluidViscosityCst),
      vapor_pressure_bar: num(c.vaporPressureBar), suction_pressure_bar: num(c.suctionPressureBar),
    },
    selection: {
      model: model.modelCode, size: c.pumpSize.sizeDesignation, hi_type: model.family.hiTypeCode, trim_mm: num(c.impellerTrimMm),
      // Without a speed of its own the pump runs at the catalog speed, so naming that speed is not a change
      speed_rpm: c.speedRpm ?? c.pumpSize.speedRpm, stages: c.numStages,
      hydraulic: c.hydraulic?.code ?? null, construction: c.construction ? `${c.construction.code} · ${c.construction.name}` : null,
    },
    equipment: {
      seal_type: c.sealType, seal_plan: c.sealPlan, seal_face: c.sealFaceMaterial, seal_elastomer: c.sealElastomer,
      coupling: c.couplingType, lubrication: c.lubricationType,
      bearing_lubrication: c.bearingLubrication.map(b => `${b.bearingGroup}: ${b.lubricationType}`.replace(/_/g, ' ')).join(', ') || null,
      motor: m ? [[m.manufacturer, m.modelNumber].filter(Boolean).join(' '), m.voltage, m.enclosure, `frame ${m.frame}`].filter(Boolean).join(', ') : null,
      motor_power_kw: m ? Number(m.powerKw) : null, motor_speed_rpm: m ? m.speedRpm : null,
      drive: c.drive ? driveLabel(c.drive) : null,
      baseplate: c.baseplateFrameType ?? c.baseplate?.type ?? null, baseplate_material: c.baseplateMaterial ?? c.baseplate?.material ?? null,
      drip_rim: c.baseplateHasDripRim, drain: c.baseplateHasDrain, grout: c.baseplateGroutType, baseplate_domestic: c.baseplateDomestic,
    },
    materials: c.materialSelections.filter(s => !notUsed.has(s.componentKey)).sort(byPlace).map(s => ({
      component_key: s.componentKey, name: nameOf.get(s.componentKey) ?? s.componentKey.replace(/_/g, ' '),
      material: `${s.material.materialCode} · ${s.material.commonName}`, part_number: s.partNumber?.partNumber ?? null,
      coating: s.coatingRequired ? s.coatingSpec || 'Required' : null, is_domestic: s.isDomestic,
    })),
    certifications: Array.isArray(c.project.certifications) ? [...(c.project.certifications as string[])].sort() : [],
    project: { cmtr_level: c.project.cmtrLevel === 'none' ? null : c.project.cmtrLevel, api610_class: c.project.api610MaterialClass },
    details: { tag: c.tagNumber || null, service: c.service || null, made_in_us: c.manufacturedInUs, data_sheet_format: c.dataSheetFormat },
    system: system && {
      static_head_m: system.staticHeadM, friction_head_m: system.frictionHeadM, static_range_m: system.staticRangeM,
      arrangement: system.arrangement, pumps: system.pumps, variable_speed: system.variableSpeed, min_speed_pct: system.variableSpeed ? system.minSpeedPct : null,
    },
    properties: [...c.propertyValues].sort((a, b) => byPlace(a, b) || a.propertyDef.displayOrder - b.propertyDef.displayOrder).map(p => ({
      key: `${p.componentKey}|${p.propertyDefId}`, component: nameOf.get(p.componentKey) ?? p.componentKey.replace(/_/g, ' '),
      name: p.propertyDef.displayName, unit: p.propertyDef.unit, value: num(p.valueNumber) ?? p.valueText,
    })),
    misc: misc.lines.map(i => ({ id: i.id, description: i.description, quantity: Number(i.quantity), unit: i.unit, part_number: i.part_number, material: i.material })),
    requests: c.specialRequests.map(r => ({ id: r.id, title: r.title, status: r.status })),
    checks: { status: checks.status, summary: checks.summary, messages: checks.messages },
  };
}

const lastVersion = (configurationId: string) => prisma.configurationVersion.findFirst({ where: { configurationId }, orderBy: { version: 'desc' } });

export type VersionSource = 'manual' | 'created' | 'quote';

/** Save the pump as it is as the next version; the last version's number when nothing changed since. */
async function save(configurationId: string, by: { source: VersionSource; author: string | null; note: string | null }): Promise<{ version: number; saved: boolean }> {
  const live = await takePumpSnapshot(configurationId);
  for (let attempt = 0; ; attempt++) {
    const last = await lastVersion(configurationId);
    if (last && comparePumpSnapshots(asSnapshot(last.snapshot), live).changes === 0) return { version: last.version, saved: false };
    try {
      const row = await prisma.configurationVersion.create({
        data: { configurationId, version: (last?.version ?? 0) + 1, ...by, snapshot: live as unknown as object },
      });
      return { version: row.version, saved: true };
    } catch (err) {
      // Two people saving at the same moment: the second takes the next number
      if (attempt >= 3 || (err as { code?: string }).code !== 'P2002') throw err;
    }
  }
}

/** "Save version" on the versions page. */
export async function saveVersion(configurationId: string, note: unknown, author: string | null): Promise<number> {
  const r = await save(configurationId, { source: 'manual', author, note: parseVersionNote(note) });
  if (!r.saved) throw new ModelPartError(409, `Nothing has changed since version ${r.version}`);
  return r.version;
}

/** Keep the pump as it was first picked. A failure is recorded and never undoes the new pump. */
export async function saveFirstVersion(configurationId: string, author: string | null): Promise<void> {
  try {
    await save(configurationId, { source: 'created', author, note: null });
  } catch (err) {
    void recordError({ source: 'api', message: `First version of a pump could not be saved: ${(err as Error).message}`, stack: (err as Error).stack ?? null, location: 'saveFirstVersion' });
  }
}

/** The version of a pump that a quote is issued on, saved now unless the last one still holds. */
export async function pinVersion(configurationId: string, quote: string, author: string | null): Promise<number> {
  return (await save(configurationId, { source: 'quote', author, note: `Quote ${quote} issued` })).version;
}

/** The saved versions of a pump, the quotes issued on them, and how far the pump has moved since the last. */
export async function listVersions(configurationId: string) {
  const live = await takePumpSnapshot(configurationId);
  const rows = await prisma.configurationVersion.findMany({ where: { configurationId }, orderBy: { version: 'asc' } });
  const last = rows[rows.length - 1];
  const issued = await prisma.quoteRevision.findMany({
    where: { quote: { lines: { some: { configurationId } } } },
    select: { revision: true, snapshot: true, quote: { select: { id: true, number: true } } },
    orderBy: { issuedAt: 'asc' },
  });
  const quotesOn = (version: number) => issued
    .filter(r => (r.snapshot as unknown as { lines: { configuration_id: string; configuration_version?: number }[] }).lines
      .some(l => l.configuration_id === configurationId && l.configuration_version === version))
    .map(r => ({ id: r.quote.id, number: r.quote.number, revision: r.revision }));
  return {
    versions: rows.map((r, i) => ({
      version: r.version, source: r.source as VersionSource, author: r.author, note: r.note, created_at: r.createdAt,
      quotes: quotesOn(r.version),
      /** Differences from the version before it */
      changes: i === 0 ? null : comparePumpSnapshots(asSnapshot(rows[i - 1].snapshot), asSnapshot(r.snapshot)).changes,
    })),
    /** Differences between the last version and the pump as it is now; null without a version */
    unsaved: last ? comparePumpSnapshots(asSnapshot(last.snapshot), live).changes : null,
  };
}

async function snapshotOf(configurationId: string, which: unknown): Promise<{ label: string; snapshot: PumpSnapshot }> {
  if (which === 'live') return { label: 'Now', snapshot: await takePumpSnapshot(configurationId) };
  const n = typeof which === 'string' && /^\d{1,9}$/.test(which) ? Number(which) : null;
  const row = n === null ? null : await prisma.configurationVersion.findUnique({ where: { configurationId_version: { configurationId, version: n } } });
  if (!row) throw new ModelPartError(404, `This pump has no version ${String(which)}`);
  return { label: `Version ${row.version}`, snapshot: asSnapshot(row.snapshot) };
}

/** Two versions side by side; either can be "live", the pump as it is now. */
export async function compareVersions(configurationId: string, from: unknown, to: unknown) {
  if (!UUID.test(configurationId)) throw new ModelPartError(400, 'Invalid configuration ID');
  const a = await snapshotOf(configurationId, from);
  const b = await snapshotOf(configurationId, to);
  return {
    from: { label: a.label, checks: a.snapshot.checks.summary },
    to: { label: b.label, checks: b.snapshot.checks.summary },
    sections: SECTIONS.map(key => ({ key, label: SECTION_LABELS[key] })),
    ...comparePumpSnapshots(a.snapshot, b.snapshot),
  };
}
