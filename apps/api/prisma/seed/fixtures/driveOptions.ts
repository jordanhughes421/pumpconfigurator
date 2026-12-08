// [SAMPLE] A motor range and a drive range, so motor and drive sizing can be tried on
// every sample pump. NEMA frames, NEMA Premium (IE3) efficiencies and typical full load
// currents at 460 V; drive currents are typical normal duty ratings at 480 V.
// The same rows are inserted by the add_drives migration for databases seeded earlier.

const KW_PER_HP = 0.746;

export interface SampleMotor {
  manufacturer: string; modelNumber: string; powerKw: number; powerHp: number; speedRpm: number; poles: number;
  voltage: string; phase: number; frequencyHz: number; enclosure: string; frame: string; efficiencyClass: string;
  fullLoadEfficiency: number; fullLoadAmps: number | null; serviceFactor: number; isInverterDuty: boolean; domesticManufactured: boolean;
}

// hp, frame, efficiency %, full load amps
const FOUR_POLE: Array<[number, string, number, number]> = [
  [1, '143T', 85.5, 1.5], [1.5, '145T', 86.5, 2.2], [2, '145T', 86.5, 2.9], [3, '182T', 89.5, 4.2], [5, '184T', 89.5, 6.7],
  [7.5, '213T', 91.7, 9.7], [10, '215T', 91.7, 12.6], [15, '254T', 92.4, 18.7], [20, '256T', 93.0, 24.8], [25, '284T', 93.6, 30.5],
  [30, '286T', 93.6, 36.5], [40, '324T', 94.1, 48], [50, '326T', 94.5, 60], [60, '364T', 95.0, 71], [75, '365T', 95.4, 88],
  [100, '405T', 95.4, 118], [125, '444T', 95.4, 147], [150, '445T', 95.8, 174], [200, '447T', 96.2, 230], [250, '449T', 96.2, 288],
];
// hp, frame, efficiency %; the current is left to the estimate
const TWO_POLE: Array<[number, string, number]> = [
  [5, '184T', 88.5], [7.5, '213T', 89.5], [10, '215T', 90.2], [15, '254T', 91.0], [20, '256T', 91.0], [25, '284TS', 91.7],
  [30, '286TS', 91.7], [40, '324TS', 92.4], [50, '326TS', 93.0], [60, '364TS', 93.6], [75, '365TS', 93.6], [100, '405TS', 94.1],
];
const SIX_POLE: Array<[number, string, number]> = [
  [5, '215T', 89.5], [7.5, '254T', 91.0], [10, '256T', 91.0], [15, '284T', 91.7], [20, '286T', 91.7], [25, '324T', 93.0],
  [30, '326T', 93.0], [40, '364T', 94.1], [50, '365T', 94.1], [60, '404T', 94.5], [75, '405T', 94.5], [100, '444T', 95.0],
];

const motor = (hp: number, poles: number, speedRpm: number, frame: string, eff: number, amps: number | null): SampleMotor => ({
  manufacturer: '[SAMPLE] Motors Inc',
  modelNumber: `SM-${hp}HP-${poles}P-PE`,
  powerKw: Math.round(hp * KW_PER_HP * 100) / 100,
  powerHp: hp,
  speedRpm, poles, voltage: '460V', phase: 3, frequencyHz: 60, enclosure: 'TEFC', frame,
  efficiencyClass: 'IE3', fullLoadEfficiency: eff, fullLoadAmps: amps, serviceFactor: 1.15, isInverterDuty: true, domesticManufactured: true,
});

/** Offered on every model: they are not linked to particular models. */
export const sampleMotorRange: SampleMotor[] = [
  ...FOUR_POLE.map(([hp, frame, eff, amps]) => motor(hp, 4, 1780, frame, eff, amps)),
  ...TWO_POLE.map(([hp, frame, eff]) => motor(hp, 2, 3560, frame, eff, null)),
  ...SIX_POLE.map(([hp, frame, eff]) => motor(hp, 6, 1180, frame, eff, null)),
];

export interface SampleDrive {
  manufacturer: string; modelNumber: string; powerKw: number; outputCurrentA: number; voltage: string; phaseIn: number;
  enclosure: string; hasBypass: boolean; harmonicMitigation: string | null; efficiencyPct: number; ulListed: boolean; domesticManufactured: boolean;
}

// hp, normal duty output amps
const DRIVE_SIZES: Array<[number, number]> = [
  [1, 2.1], [2, 3.4], [3, 4.8], [5, 7.6], [7.5, 11], [10, 14], [15, 21], [20, 27], [25, 34], [30, 40], [40, 52], [50, 65],
  [60, 77], [75, 96], [100, 124], [125, 156], [150, 180], [200, 240], [250, 302],
];

const drive = (hp: number, amps: number, bypass: boolean): SampleDrive => ({
  manufacturer: '[SAMPLE] Drives Co',
  modelNumber: `SD-${hp}HP-480${bypass ? '-N12B' : '-N1'}`,
  powerKw: Math.round(hp * KW_PER_HP * 100) / 100,
  outputCurrentA: amps, voltage: '480V', phaseIn: 3,
  enclosure: bypass ? 'NEMA 12' : 'NEMA 1',
  hasBypass: bypass,
  harmonicMitigation: hp >= 10 ? '5% line reactor' : null,
  efficiencyPct: hp >= 25 ? 97.5 : 97,
  ulListed: true, domesticManufactured: true,
});

export const sampleDriveOptions: SampleDrive[] = [
  ...DRIVE_SIZES.map(([hp, amps]) => drive(hp, amps, false)),
  ...DRIVE_SIZES.filter(([hp]) => hp >= 10 && hp <= 100).map(([hp, amps]) => drive(hp, amps, true)),
];
