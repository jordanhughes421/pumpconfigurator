// Bulk import of motors and variable speed drives. Columns and the pure plan function;
// the handlers that read and save are in bulkImport.ts.

import { type CellValue, type ColumnDef, type ParsedRow, type PlannedRow, diffRow, markDuplicates, sameValue } from './importTable.js';

export const MOTOR_COLUMNS: ColumnDef[] = [
  { key: 'model_number', header: 'Model number', type: 'text', required: true, max: 100, help: 'The maker\'s catalog number. Rows are matched on it.', example: 'EM4115T', aliases: ['model', 'catalog number', 'part number'] },
  { key: 'manufacturer', header: 'Manufacturer', type: 'text', max: 100, help: 'Who makes the motor.', example: 'Baldor', aliases: ['maker', 'brand'] },
  { key: 'power_kw', header: 'Power (kW)', type: 'number', min: 0.01, max: 100000, help: 'Rated output in kilowatts. Fill in this or the horsepower column.', example: 37.3, aliases: ['power', 'kw', 'rated power kw'] },
  { key: 'power_hp', header: 'Power (hp)', type: 'number', min: 0.01, max: 150000, help: 'Rated output in horsepower. Used for the power in kW when that column is empty.', example: 50, aliases: ['hp', 'horsepower'] },
  { key: 'speed_rpm', header: 'Speed (rpm)', type: 'integer', min: 100, max: 40000, help: 'Full load speed.', example: 1780, aliases: ['speed', 'rpm', 'full load speed'] },
  { key: 'poles', header: 'Poles', type: 'integer', min: 2, max: 48, help: 'Worked out from speed and frequency when left empty.', example: 4 },
  { key: 'voltage', header: 'Voltage', type: 'text', max: 20, help: 'Supply voltage.', example: '460V', aliases: ['volts'] },
  { key: 'phase', header: 'Phase', type: 'integer', min: 1, max: 3, help: '1 or 3. Three phase when left empty.', example: 3 },
  { key: 'frequency_hz', header: 'Frequency (Hz)', type: 'integer', min: 25, max: 400, help: '50 or 60. 60 when left empty.', example: 60, aliases: ['frequency', 'hz'] },
  { key: 'enclosure', header: 'Enclosure', type: 'text', max: 30, help: 'TEFC, ODP, XP, TENV, ...', example: 'TEFC' },
  { key: 'frame', header: 'Frame', type: 'text', max: 20, help: 'NEMA or IEC frame size.', example: '326T', aliases: ['frame size'] },
  { key: 'efficiency_class', header: 'Efficiency class', type: 'text', max: 10, help: 'IE2, IE3, IE4 or the maker\'s term.', example: 'IE3', aliases: ['efficiency level', 'ie class'] },
  { key: 'full_load_efficiency', header: 'Full load efficiency (%)', type: 'number', min: 1, max: 100, help: 'Efficiency at full load, in percent.', example: 94.5, aliases: ['efficiency', 'full load efficiency'] },
  { key: 'full_load_amps', header: 'Full load current (A)', type: 'number', min: 0.1, max: 100000, help: 'Nameplate current at the voltage given. Drives are sized on it; it is estimated when empty.', example: 60, aliases: ['fla', 'full load amps', 'full load current', 'amps'] },
  { key: 'service_factor', header: 'Service factor', type: 'number', min: 1, max: 2, help: 'Usually 1.0 or 1.15.', example: 1.15, aliases: ['sf'] },
  { key: 'is_inverter_duty', header: 'Inverter duty', type: 'boolean', help: 'yes or no. Whether the motor is rated to run on a variable speed drive.', example: 'yes', aliases: ['vfd rated', 'inverter rated', 'vfd'] },
  { key: 'weight_kg', header: 'Weight (kg)', type: 'number', min: 0, max: 100000, help: 'Weight in kilograms.', example: 280, aliases: ['weight'] },
  { key: 'hazardous_class', header: 'Hazardous area class', type: 'text', max: 30, help: 'For explosion proof motors.', example: '', aliases: ['hazardous class'] },
  { key: 'ul_listed', header: 'UL listed', type: 'boolean', help: 'yes or no.', example: 'yes', aliases: ['ul'] },
  { key: 'fm_approved', header: 'FM approved', type: 'boolean', help: 'yes or no.', example: 'no', aliases: ['fm'] },
  { key: 'domestic_manufactured', header: 'Made domestically', type: 'boolean', help: 'yes or no. Used for BABA.', example: 'yes', aliases: ['domestic'] },
];

export const DRIVE_COLUMNS: ColumnDef[] = [
  { key: 'model_number', header: 'Model number', type: 'text', required: true, max: 100, help: 'The maker\'s catalog number. Rows are matched on it.', example: 'ACQ580-01-065A-4', aliases: ['model', 'catalog number', 'part number'] },
  { key: 'manufacturer', header: 'Manufacturer', type: 'text', max: 100, help: 'Who makes the drive.', example: 'ABB', aliases: ['maker', 'brand'] },
  { key: 'power_kw', header: 'Power (kW)', type: 'number', min: 0.01, max: 100000, help: 'Nominal motor power at normal duty, in kilowatts.', example: 37, aliases: ['power', 'kw'] },
  { key: 'output_current_a', header: 'Output current (A)', type: 'number', min: 0.1, max: 100000, help: 'Continuous output current at normal (variable torque) duty. Drives are sized on it.', example: 65, aliases: ['output current', 'amps', 'rated current', 'normal duty current'] },
  { key: 'voltage', header: 'Voltage', type: 'text', max: 20, help: 'Supply and motor voltage.', example: '480V', aliases: ['volts'] },
  { key: 'phase_in', header: 'Input phases', type: 'integer', min: 1, max: 3, help: '1 or 3. Three phase when left empty.', example: 3, aliases: ['phase', 'input phase'] },
  { key: 'enclosure', header: 'Enclosure', type: 'text', max: 30, help: 'NEMA 1, NEMA 12, NEMA 4X, IP20, IP55, ...', example: 'NEMA 1' },
  { key: 'has_bypass', header: 'Bypass', type: 'boolean', help: 'yes or no. Whether it has a bypass to run the motor across the line.', example: 'no', aliases: ['has bypass', 'with bypass'] },
  { key: 'harmonic_mitigation', header: 'Harmonic mitigation', type: 'text', max: 50, help: 'Line reactor, filter, 18 pulse, active front end, ...', example: '5% line reactor', aliases: ['harmonics'] },
  { key: 'efficiency_pct', header: 'Efficiency (%)', type: 'number', min: 50, max: 100, help: 'Drive efficiency at full load, in percent.', example: 97.5, aliases: ['efficiency'] },
  { key: 'weight_kg', header: 'Weight (kg)', type: 'number', min: 0, max: 100000, help: 'Weight in kilograms.', example: 26, aliases: ['weight'] },
  { key: 'ul_listed', header: 'UL listed', type: 'boolean', help: 'yes or no.', example: 'yes', aliases: ['ul'] },
  { key: 'domestic_manufactured', header: 'Made domestically', type: 'boolean', help: 'yes or no. Used for BABA.', example: 'yes', aliases: ['domestic'] },
  { key: 'notes', header: 'Notes', type: 'text', max: 2000, help: 'Anything else worth recording.', example: '' },
];

export const KW_PER_HP = 0.746;

export type DriverRecord = Record<string, CellValue> & { model_number: string };

const REQUIRED_NEW = {
  motor: ['speed_rpm', 'voltage', 'enclosure', 'frame'],
  drive: ['power_kw', 'output_current_a', 'voltage', 'enclosure'],
} as const;

/**
 * Decide, row by row, whether a motor or drive is new, changed or the same. Rows are
 * matched on the model number, capitals ignored. The values to save (with the motor
 * power worked out from horsepower, or the other way round) come back by line.
 */
export function planDrivers(what: 'motor' | 'drive', rows: ParsedRow[], existing: DriverRecord[]): { plan: PlannedRow[]; values: Map<number, Record<string, CellValue>> } {
  const columns = what === 'motor' ? MOTOR_COLUMNS : DRIVE_COLUMNS;
  const header = (key: string) => columns.find(c => c.key === key)!.header;
  const byNumber = new Map(existing.map(m => [m.model_number.toUpperCase(), m]));
  markDuplicates(rows, r => (typeof r.values.model_number === 'string' ? r.values.model_number.toUpperCase() : null), 'model number');
  const dataKeys = columns.map(c => c.key).filter(k => k !== 'model_number');
  const values = new Map<number, Record<string, CellValue>>();

  const plan = rows.map((row): PlannedRow => {
    const issues = [...row.issues];
    const v: Record<string, CellValue> = { ...row.values };
    const number = v.model_number as string | null;
    const label = [v.manufacturer, number].filter(Boolean).join(' ') || `Row ${row.line}`;
    if (!number && !issues.some(i => i.column === 'model_number')) issues.push({ column: 'model_number', message: 'Model number is required' });

    const current = number ? byNumber.get(number.toUpperCase()) : undefined;
    if (what === 'motor') {
      // One power column is enough; the other follows from it. On a motor already in the
      // catalog it follows only when the typed power is a change, so rounding never shows as one.
      const kw = typeof v.power_kw === 'number' ? v.power_kw : null;
      const hp = typeof v.power_hp === 'number' ? v.power_hp : null;
      const changed = (key: string, to: number) => !current || !sameValue(current[key] ?? null, to);
      if (kw === null && hp !== null && changed('power_hp', hp)) v.power_kw = Math.round(hp * KW_PER_HP * 100) / 100;
      if (hp === null && kw !== null && changed('power_kw', kw)) v.power_hp = Math.round((kw / KW_PER_HP) * 100) / 100;
      if (v.phase !== null && v.phase !== undefined && v.phase !== 1 && v.phase !== 3) issues.push({ column: 'phase', message: 'Phase must be 1 or 3' });
    } else if (v.phase_in !== null && v.phase_in !== undefined && v.phase_in !== 1 && v.phase_in !== 3) {
      issues.push({ column: 'phase_in', message: 'Input phases must be 1 or 3' });
    }

    if (!current) {
      if (what === 'motor' && (v.power_kw === null || v.power_kw === undefined) && !issues.some(i => i.column === 'power_kw' || i.column === 'power_hp')) {
        issues.push({ column: 'power_kw', message: 'Power is required for a new motor, in kW or hp' });
      }
      for (const key of REQUIRED_NEW[what]) {
        if ((v[key] === null || v[key] === undefined) && !issues.some(i => i.column === key)) {
          issues.push({ column: key, message: `${header(key)} is required for a new ${what}` });
        }
      }
      if (what === 'motor' && issues.length === 0) {
        if (v.frequency_hz === null || v.frequency_hz === undefined) v.frequency_hz = 60;
        if (v.poles === null || v.poles === undefined) v.poles = Math.max(2, Math.round((120 * (v.frequency_hz as number)) / (v.speed_rpm as number) / 2) * 2);
      }
    }
    if (issues.length > 0) return { line: row.line, action: 'error', label, changes: [], issues };
    values.set(row.line, v);
    if (!current) {
      const changes = dataKeys.filter(k => v[k] !== null && v[k] !== undefined).map(k => ({ column: k, from: null, to: v[k] }));
      return { line: row.line, action: 'create', label, changes, issues };
    }
    const changes = diffRow(v, current, dataKeys);
    return { line: row.line, action: changes.length > 0 ? 'update' : 'unchanged', label, changes, issues };
  });
  return { plan, values };
}
