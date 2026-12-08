// Variable speed drives (VFDs): the catalog list and the drive chosen on a pump.
// Pure checks at the top, data access below. Sizing rules are in the shared package
// (driveSizing.ts) so the web app applies the same ones.

import { PrismaClient, type DriveOption } from '@prisma/client';
import { DRIVE_ISSUE_TEXT, driveFit, parseVoltage } from '@magnum-opus/shared';
import { ModelPartError } from './modelParts.js';

const prisma = new PrismaClient();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface DriveInput {
  manufacturer?: string | null;
  modelNumber?: string;
  powerKw?: number;
  outputCurrentA?: number;
  voltage?: string;
  phaseIn?: number;
  enclosure?: string;
  hasBypass?: boolean;
  harmonicMitigation?: string | null;
  efficiencyPct?: number | null;
  weightKg?: number | null;
  ulListed?: boolean;
  domesticManufactured?: boolean;
  notes?: string | null;
}

const REQUIRED = ['model_number', 'power_kw', 'output_current_a', 'voltage', 'enclosure'] as const;

/** Check a drive typed in the catalog. With `partial`, only the fields sent are checked. */
export function parseDrive(raw: unknown, partial = false): { error: string } | { data: DriveInput } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'A drive must be an object' };
  const b = raw as Record<string, unknown>;
  const data: DriveInput = {};
  if (!partial) {
    const missing = REQUIRED.filter(k => b[k] === undefined || b[k] === null || b[k] === '');
    if (missing.length > 0) return { error: `Required: ${missing.join(', ')}` };
  }
  const text = (key: string, label: string, max: number, required: boolean): string | null | undefined | { error: string } => {
    const v = b[key];
    if (v === undefined) return undefined;
    if (v === null || v === '') return required ? { error: `${label} is required` } : null;
    if (typeof v !== 'string' || v.trim().length > max) return { error: `${label} must be text of at most ${max} characters` };
    return v.trim() || (required ? { error: `${label} is required` } : null);
  };
  const number = (key: string, label: string, min: number, max: number, required: boolean): number | null | undefined | { error: string } => {
    const v = b[key];
    if (v === undefined) return undefined;
    if (v === null || v === '') return required ? { error: `${label} is required` } : null;
    const n = Number(v);
    if (typeof v === 'boolean' || !Number.isFinite(n) || n < min || n > max) return { error: `${label} must be a number from ${min} to ${max}` };
    return n;
  };
  const bool = (key: string, label: string): boolean | undefined | { error: string } => {
    const v = b[key];
    if (v === undefined) return undefined;
    if (typeof v !== 'boolean') return { error: `${label} must be yes or no` };
    return v;
  };
  const fields: Array<[keyof DriveInput, unknown]> = [
    ['manufacturer', text('manufacturer', 'Manufacturer', 100, false)],
    ['modelNumber', text('model_number', 'Model number', 100, true)],
    ['powerKw', number('power_kw', 'Power', 0.01, 100000, true)],
    ['outputCurrentA', number('output_current_a', 'Output current', 0.1, 100000, true)],
    ['voltage', text('voltage', 'Voltage', 20, true)],
    ['phaseIn', number('phase_in', 'Input phases', 1, 3, true)],
    ['enclosure', text('enclosure', 'Enclosure', 30, true)],
    ['hasBypass', bool('has_bypass', 'Bypass')],
    ['harmonicMitigation', text('harmonic_mitigation', 'Harmonic mitigation', 50, false)],
    ['efficiencyPct', number('efficiency_pct', 'Efficiency', 50, 100, false)],
    ['weightKg', number('weight_kg', 'Weight', 0, 100000, false)],
    ['ulListed', bool('ul_listed', 'UL listed')],
    ['domesticManufactured', bool('domestic_manufactured', 'Made domestically')],
    ['notes', text('notes', 'Notes', 2000, false)],
  ];
  for (const [key, value] of fields) {
    if (value === undefined) continue;
    if (value !== null && typeof value === 'object') return value as { error: string };
    (data as Record<string, unknown>)[key] = value;
  }
  if (data.voltage !== undefined && parseVoltage(data.voltage) === null) return { error: 'Voltage must hold a number of volts, such as 480V' };
  if (data.phaseIn !== undefined && data.phaseIn !== 1 && data.phaseIn !== 3) return { error: 'Input phases must be 1 or 3' };
  return { data };
}

export function describeDrive(d: DriveOption) {
  return {
    id: d.id,
    manufacturer: d.manufacturer,
    model_number: d.modelNumber,
    power_kw: Number(d.powerKw),
    output_current_a: Number(d.outputCurrentA),
    voltage: d.voltage,
    phase_in: d.phaseIn,
    enclosure: d.enclosure,
    has_bypass: d.hasBypass,
    harmonic_mitigation: d.harmonicMitigation,
    efficiency_pct: d.efficiencyPct === null ? null : Number(d.efficiencyPct),
    weight_kg: d.weightKg === null ? null : Number(d.weightKg),
    ul_listed: d.ulListed,
    domestic_manufactured: d.domesticManufactured,
    notes: d.notes,
  };
}

/** "Maker MODEL, 65 A, 480V, NEMA 1, with bypass" for price lists, quotes and the BOM. */
export function driveLabel(d: { manufacturer: string | null; modelNumber: string; outputCurrentA: unknown; voltage: string; enclosure: string; hasBypass: boolean }): string {
  return [
    [d.manufacturer, d.modelNumber].filter(Boolean).join(' '),
    `${Number(d.outputCurrentA)} A`, /v$/i.test(d.voltage) ? d.voltage : `${d.voltage} V`, d.enclosure, d.hasBypass ? 'with bypass' : null,
  ].filter(Boolean).join(', ');
}

/** What the validation result says about the drive chosen on a pump. */
export function driveMessages(
  motor: { modelNumber: string | null; powerKw: unknown; voltage: string; phase: number; fullLoadEfficiency: unknown; fullLoadAmps: unknown; serviceFactor: unknown; isInverterDuty: boolean } | null,
  drive: { modelNumber: string; powerKw: unknown; outputCurrentA: unknown; voltage: string } | null,
): Array<{ tier: 'warning' | 'advisory'; code: string; message: string }> {
  if (!drive) return [];
  if (!motor) return [{ tier: 'warning', code: 'DRIVE_WITHOUT_MOTOR', message: `A variable speed drive (${drive.modelNumber}) is chosen but no motor, so the drive cannot be checked` }];
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const fit = driveFit(
    { powerKw: Number(motor.powerKw), voltage: motor.voltage, phase: motor.phase, fullLoadEfficiency: num(motor.fullLoadEfficiency), fullLoadAmps: num(motor.fullLoadAmps), serviceFactor: num(motor.serviceFactor), isInverterDuty: motor.isInverterDuty },
    { powerKw: Number(drive.powerKw), outputCurrentA: Number(drive.outputCurrentA), voltage: drive.voltage },
  );
  const messages: Array<{ tier: 'warning' | 'advisory'; code: string; message: string }> = [];
  const amps = fit.requiredAmps === null ? '' : ` The motor draws ${fit.requiredAmps} A at full load${fit.estimated ? ' (estimated)' : ''}; the drive gives ${Number(drive.outputCurrentA)} A.`;
  if (fit.issues.includes('current_too_low')) messages.push({ tier: 'warning', code: 'DRIVE_UNDERSIZED', message: `Drive ${drive.modelNumber} is too small for the motor.${amps}` });
  if (fit.issues.includes('voltage_mismatch')) messages.push({ tier: 'warning', code: 'DRIVE_VOLTAGE', message: `Drive ${drive.modelNumber} is for ${drive.voltage} and the motor for ${motor.voltage}` });
  if (fit.issues.includes('current_unknown')) messages.push({ tier: 'warning', code: 'DRIVE_NOT_CHECKED', message: DRIVE_ISSUE_TEXT.current_unknown });
  if (fit.issues.includes('oversized')) messages.push({ tier: 'advisory', code: 'DRIVE_OVERSIZED', message: `Drive ${drive.modelNumber}: ${DRIVE_ISSUE_TEXT.oversized.replace(/^The drive is/, 'it is')}${amps}` });
  if (fit.issues.includes('not_inverter_duty')) messages.push({ tier: 'advisory', code: 'MOTOR_NOT_INVERTER_DUTY', message: DRIVE_ISSUE_TEXT.not_inverter_duty });
  return messages;
}

// --- Data access -------------------------------------------------------------

async function loadDrive(id: string) {
  const drive = UUID.test(id) ? await prisma.driveOption.findUnique({ where: { id } }) : null;
  if (!drive) throw new ModelPartError(404, 'Drive not found');
  return drive;
}

export async function listDrives() {
  const drives = await prisma.driveOption.findMany({ orderBy: [{ outputCurrentA: 'asc' }, { modelNumber: 'asc' }] });
  return drives.map(describeDrive);
}

export async function createDrive(input: unknown) {
  const parsed = parseDrive(input);
  if ('error' in parsed) throw new ModelPartError(400, parsed.error);
  const d = parsed.data;
  const clash = await prisma.driveOption.findFirst({ where: { modelNumber: { equals: d.modelNumber!, mode: 'insensitive' } } });
  if (clash) throw new ModelPartError(409, `A drive with model number ${d.modelNumber} already exists`);
  const created = await prisma.driveOption.create({
    data: { ...d, modelNumber: d.modelNumber!, powerKw: d.powerKw!, outputCurrentA: d.outputCurrentA!, voltage: d.voltage!, enclosure: d.enclosure! },
  });
  return describeDrive(created);
}

export async function updateDrive(id: string, input: unknown) {
  const drive = await loadDrive(id);
  const parsed = parseDrive(input, true);
  if ('error' in parsed) throw new ModelPartError(400, parsed.error);
  const d = parsed.data;
  if (d.modelNumber && d.modelNumber.toLowerCase() !== drive.modelNumber.toLowerCase()) {
    const clash = await prisma.driveOption.findFirst({ where: { modelNumber: { equals: d.modelNumber, mode: 'insensitive' }, NOT: { id } } });
    if (clash) throw new ModelPartError(409, `A drive with model number ${d.modelNumber} already exists`);
  }
  return describeDrive(await prisma.driveOption.update({ where: { id }, data: d }));
}

/** Pumps that use the drive go back to fixed speed. */
export async function deleteDrive(id: string) {
  await loadDrive(id);
  await prisma.driveOption.delete({ where: { id } });
}

/** A drive id sent for a pump must be a drive in the catalog. */
export async function assertDriveChoice(id: unknown) {
  if (typeof id !== 'string') throw new ModelPartError(400, 'drive_option_id must be a drive id or null');
  await loadDrive(id);
}
