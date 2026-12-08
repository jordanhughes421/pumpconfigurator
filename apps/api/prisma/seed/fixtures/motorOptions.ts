import { Prisma } from '@prisma/client';

// [SAMPLE] Motor options spanning the power range of sample pump sizes.
export const sampleMotorOptions: Prisma.MotorOptionCreateInput[] = [
  // 7.5kW 4-pole 1450rpm TEFC
  { manufacturer: '[SAMPLE] Motors Inc', modelNumber: 'SM-7.5-4P-TEFC', powerKw: 7.5, powerHp: 10, speedRpm: 1450, poles: 4, voltage: '460V', phase: 3, frequencyHz: 60, enclosure: 'TEFC', frame: '213T', efficiencyClass: 'IE3', fullLoadEfficiency: 91.7, serviceFactor: 1.15, isInverterDuty: false, domesticManufactured: true },
  // 7.5kW 2-pole 2900rpm TEFC
  { manufacturer: '[SAMPLE] Motors Inc', modelNumber: 'SM-7.5-2P-TEFC', powerKw: 7.5, powerHp: 10, speedRpm: 2900, poles: 2, voltage: '460V', phase: 3, frequencyHz: 60, enclosure: 'TEFC', frame: '213T', efficiencyClass: 'IE3', fullLoadEfficiency: 91.0, serviceFactor: 1.15, isInverterDuty: false, domesticManufactured: true },
  // 15kW 4-pole TEFC
  { manufacturer: '[SAMPLE] Motors Inc', modelNumber: 'SM-15-4P-TEFC', powerKw: 15, powerHp: 20, speedRpm: 1450, poles: 4, voltage: '460V', phase: 3, frequencyHz: 60, enclosure: 'TEFC', frame: '254T', efficiencyClass: 'IE3', fullLoadEfficiency: 93.0, serviceFactor: 1.15, isInverterDuty: false, domesticManufactured: true, fmApproved: true, ulListed: true },
  // 15kW 4-pole VFD-rated
  { manufacturer: '[SAMPLE] Motors Inc', modelNumber: 'SM-15-4P-VFD', powerKw: 15, powerHp: 20, speedRpm: 1450, poles: 4, voltage: '460V', phase: 3, frequencyHz: 60, enclosure: 'TEFC', frame: '254T', efficiencyClass: 'IE3', fullLoadEfficiency: 93.0, serviceFactor: 1.0, isInverterDuty: true, domesticManufactured: true },
  // 30kW 4-pole TEFC
  { manufacturer: '[SAMPLE] Motors Inc', modelNumber: 'SM-30-4P-TEFC', powerKw: 30, powerHp: 40, speedRpm: 1450, poles: 4, voltage: '460V', phase: 3, frequencyHz: 60, enclosure: 'TEFC', frame: '286T', efficiencyClass: 'IE3', fullLoadEfficiency: 94.1, serviceFactor: 1.15, isInverterDuty: false, domesticManufactured: true, fmApproved: true, ulListed: true },
  // 30kW 2-pole TEFC
  { manufacturer: '[SAMPLE] Motors Inc', modelNumber: 'SM-30-2P-TEFC', powerKw: 30, powerHp: 40, speedRpm: 2900, poles: 2, voltage: '460V', phase: 3, frequencyHz: 60, enclosure: 'TEFC', frame: '286T', efficiencyClass: 'IE3', fullLoadEfficiency: 93.6, serviceFactor: 1.15, isInverterDuty: false, domesticManufactured: true },
  // 55kW 4-pole TEFC
  { manufacturer: '[SAMPLE] Motors Inc', modelNumber: 'SM-55-4P-TEFC', powerKw: 55, powerHp: 75, speedRpm: 1450, poles: 4, voltage: '460V', phase: 3, frequencyHz: 60, enclosure: 'TEFC', frame: '326T', efficiencyClass: 'IE3', fullLoadEfficiency: 95.0, serviceFactor: 1.15, isInverterDuty: false, domesticManufactured: true, fmApproved: true, ulListed: true },
  // 55kW XP (explosion-proof)
  { manufacturer: '[SAMPLE] Motors Inc', modelNumber: 'SM-55-4P-XP', powerKw: 55, powerHp: 75, speedRpm: 1450, poles: 4, voltage: '460V', phase: 3, frequencyHz: 60, enclosure: 'XP', frame: '326T', efficiencyClass: 'IE3', fullLoadEfficiency: 94.5, serviceFactor: 1.0, isInverterDuty: false, hazardousClass: 'Class I Div 1', domesticManufactured: true },
  // 75kW 4-pole TEFC (for larger pumps)
  { manufacturer: '[SAMPLE] Motors Inc', modelNumber: 'SM-75-4P-TEFC', powerKw: 75, powerHp: 100, speedRpm: 1450, poles: 4, voltage: '460V', phase: 3, frequencyHz: 60, enclosure: 'TEFC', frame: '365T', efficiencyClass: 'IE3', fullLoadEfficiency: 95.4, serviceFactor: 1.15, isInverterDuty: false, domesticManufactured: true, fmApproved: true, ulListed: true },
  // 15kW non-domestic (for BABA testing)
  { manufacturer: '[SAMPLE] Import Motors', modelNumber: 'IM-15-4P-TEFC', powerKw: 15, powerHp: 20, speedRpm: 1450, poles: 4, voltage: '460V', phase: 3, frequencyHz: 60, enclosure: 'TEFC', frame: '254T', efficiencyClass: 'IE2', fullLoadEfficiency: 91.0, serviceFactor: 1.15, isInverterDuty: false, domesticManufactured: false },

  // --- Larger horizontal and vertical motors for the OH2-OH6, BB2-BB5 and VS2-VS7 sample models ---
  // 110kW 4-pole TEFC
  { manufacturer: '[SAMPLE] Motors Inc', modelNumber: 'SM-110-4P-TEFC', powerKw: 110, powerHp: 150, speedRpm: 1780, poles: 4, voltage: '460V', phase: 3, frequencyHz: 60, enclosure: 'TEFC', frame: '444T', efficiencyClass: 'IE3', fullLoadEfficiency: 95.8, serviceFactor: 1.15, isInverterDuty: true, domesticManufactured: true },
  // 160kW 2-pole TEFC
  { manufacturer: '[SAMPLE] Motors Inc', modelNumber: 'SM-160-2P-TEFC', powerKw: 160, powerHp: 215, speedRpm: 3560, poles: 2, voltage: '460V', phase: 3, frequencyHz: 60, enclosure: 'TEFC', frame: '447TS', efficiencyClass: 'IE3', fullLoadEfficiency: 95.8, serviceFactor: 1.15, isInverterDuty: true, domesticManufactured: true },
  // 250kW 4-pole TEFC
  { manufacturer: '[SAMPLE] Motors Inc', modelNumber: 'SM-250-4P-TEFC', powerKw: 250, powerHp: 335, speedRpm: 1780, poles: 4, voltage: '460V', phase: 3, frequencyHz: 60, enclosure: 'TEFC', frame: '449T', efficiencyClass: 'IE3', fullLoadEfficiency: 96.2, serviceFactor: 1.15, isInverterDuty: true, domesticManufactured: true },
  // 400kW 2-pole medium-voltage
  { manufacturer: '[SAMPLE] Motors Inc', modelNumber: 'SM-400-2P-TEFC', powerKw: 400, powerHp: 535, speedRpm: 3560, poles: 2, voltage: '4160V', phase: 3, frequencyHz: 60, enclosure: 'TEFC', frame: '5010S', efficiencyClass: 'IE3', fullLoadEfficiency: 96.2, serviceFactor: 1.15, isInverterDuty: true, domesticManufactured: true },
  // 400kW 6-pole open (WP II in practice; enclosure list has no WP code)
  { manufacturer: '[SAMPLE] Motors Inc', modelNumber: 'SM-400-6P-ODP', powerKw: 400, powerHp: 535, speedRpm: 1185, poles: 6, voltage: '4160V', phase: 3, frequencyHz: 60, enclosure: 'ODP', frame: '5012', efficiencyClass: 'IE3', fullLoadEfficiency: 96.0, serviceFactor: 1.15, isInverterDuty: true, domesticManufactured: true },
  // 630kW 2-pole open (WP II in practice)
  { manufacturer: '[SAMPLE] Motors Inc', modelNumber: 'SM-630-2P-ODP', powerKw: 630, powerHp: 845, speedRpm: 3570, poles: 2, voltage: '4160V', phase: 3, frequencyHz: 60, enclosure: 'ODP', frame: '5812S', efficiencyClass: 'IE3', fullLoadEfficiency: 96.5, serviceFactor: 1.15, isInverterDuty: true, domesticManufactured: true },
  // 1250kW 2-pole enclosed (TEWAC in practice)
  { manufacturer: '[SAMPLE] Motors Inc', modelNumber: 'SM-1250-2P-TEFC', powerKw: 1250, powerHp: 1675, speedRpm: 3575, poles: 2, voltage: '4160V', phase: 3, frequencyHz: 60, enclosure: 'TEFC', frame: '6812S', efficiencyClass: 'IE3', fullLoadEfficiency: 97.0, serviceFactor: 1.15, isInverterDuty: true, domesticManufactured: true },
  // 2800kW 2-pole enclosed (TEWAC in practice); barrel pump driver
  { manufacturer: '[SAMPLE] Motors Inc', modelNumber: 'SM-2800-2P-TEFC', powerKw: 2800, powerHp: 3755, speedRpm: 3580, poles: 2, voltage: '13200V', phase: 3, frequencyHz: 60, enclosure: 'TEFC', frame: '8010S', efficiencyClass: 'IE3', fullLoadEfficiency: 97.4, serviceFactor: 1.15, isInverterDuty: true, domesticManufactured: true },
  // 15kW vertical solid-shaft (sump and in-line pumps)
  { manufacturer: '[SAMPLE] Motors Inc', modelNumber: 'SM-15-4P-VSS', powerKw: 15, powerHp: 20, speedRpm: 1770, poles: 4, voltage: '460V', phase: 3, frequencyHz: 60, enclosure: 'TEFC', frame: '254TP', efficiencyClass: 'IE3', fullLoadEfficiency: 93.0, serviceFactor: 1.15, isInverterDuty: true, isVertical: true, mounting: 'P-base', domesticManufactured: true },
  // 55kW vertical hollow-shaft, high thrust
  { manufacturer: '[SAMPLE] Motors Inc', modelNumber: 'SM-55-4P-VHS', powerKw: 55, powerHp: 75, speedRpm: 1780, poles: 4, voltage: '460V', phase: 3, frequencyHz: 60, enclosure: 'ODP', frame: '365TP', efficiencyClass: 'IE3', fullLoadEfficiency: 95.0, serviceFactor: 1.15, isInverterDuty: true, isVertical: true, mounting: 'P-base', isHollowShaft: true, domesticManufactured: true },
  // 110kW vertical hollow-shaft, high thrust
  { manufacturer: '[SAMPLE] Motors Inc', modelNumber: 'SM-110-4P-VHS', powerKw: 110, powerHp: 150, speedRpm: 1780, poles: 4, voltage: '460V', phase: 3, frequencyHz: 60, enclosure: 'ODP', frame: '444TP', efficiencyClass: 'IE3', fullLoadEfficiency: 95.8, serviceFactor: 1.15, isInverterDuty: true, isVertical: true, mounting: 'P-base', isHollowShaft: true, domesticManufactured: true },
  // 200kW 2-pole vertical solid-shaft (can pumps)
  { manufacturer: '[SAMPLE] Motors Inc', modelNumber: 'SM-200-2P-VSS', powerKw: 200, powerHp: 270, speedRpm: 3560, poles: 2, voltage: '460V', phase: 3, frequencyHz: 60, enclosure: 'TEFC', frame: '449TP', efficiencyClass: 'IE3', fullLoadEfficiency: 95.8, serviceFactor: 1.15, isInverterDuty: true, isVertical: true, mounting: 'P-base', domesticManufactured: true },
  // 400kW 4-pole vertical solid-shaft
  { manufacturer: '[SAMPLE] Motors Inc', modelNumber: 'SM-400-4P-VSS', powerKw: 400, powerHp: 535, speedRpm: 1785, poles: 4, voltage: '4160V', phase: 3, frequencyHz: 60, enclosure: 'ODP', frame: '5008P', efficiencyClass: 'IE3', fullLoadEfficiency: 96.2, serviceFactor: 1.15, isInverterDuty: true, isVertical: true, mounting: 'P-base', domesticManufactured: true },
  // 450kW 8-pole vertical solid-shaft (large wet-pit pumps)
  { manufacturer: '[SAMPLE] Motors Inc', modelNumber: 'SM-450-8P-VSS', powerKw: 450, powerHp: 605, speedRpm: 885, poles: 8, voltage: '4160V', phase: 3, frequencyHz: 60, enclosure: 'ODP', frame: '5810P', efficiencyClass: 'IE3', fullLoadEfficiency: 95.8, serviceFactor: 1.15, isInverterDuty: true, isVertical: true, mounting: 'P-base', domesticManufactured: true },
  // 400kW 12-pole vertical solid-shaft (axial flow pumps)
  { manufacturer: '[SAMPLE] Motors Inc', modelNumber: 'SM-400-12P-VSS', powerKw: 400, powerHp: 535, speedRpm: 590, poles: 12, voltage: '4160V', phase: 3, frequencyHz: 60, enclosure: 'ODP', frame: '6808P', efficiencyClass: 'IE3', fullLoadEfficiency: 95.4, serviceFactor: 1.15, isInverterDuty: true, isVertical: true, mounting: 'P-base', domesticManufactured: true },
];

export const sampleBaseplateOptions: Prisma.BaseplateOptionCreateInput[] = [
  { type: 'fabricated_steel', material: 'Carbon Steel', applicableHiTypes: ['OH1', 'OH2', 'OH6', 'BB1', 'BB2', 'BB3', 'BB4'], hasDripRim: true, hasDrain: true, groutType: 'epoxy', domesticManufactured: true, description: 'Standard fabricated steel baseplate with drip rim and drain' },
  { type: 'cast_iron', material: 'Gray Cast Iron', applicableHiTypes: ['OH1', 'OH2'], hasDripRim: false, hasDrain: false, groutType: 'cementitious', domesticManufactured: true, description: 'Cast iron baseplate for small OH pumps' },
  { type: 'ss_fabricated', material: '316 Stainless Steel', applicableHiTypes: ['OH1', 'OH2', 'OH6', 'BB1', 'BB2', 'BB3', 'BB4'], hasDripRim: true, hasDrain: true, groutType: 'epoxy', domesticManufactured: true, description: 'Stainless steel baseplate for corrosive environments' },
  { type: 'spring_mounted', material: 'Carbon Steel', applicableHiTypes: ['OH1', 'OH2', 'BB1'], hasDripRim: true, hasDrain: true, groutType: 'none', domesticManufactured: false, description: 'Spring-isolated baseplate for vibration-sensitive installations' },
  { type: 'soleplate', material: 'Carbon Steel', applicableHiTypes: ['BB1', 'BB2', 'BB3', 'BB4', 'BB5', 'VS1', 'VS2', 'VS3', 'VS4', 'VS5', 'VS6', 'VS7'], hasDripRim: false, hasDrain: false, groutType: 'epoxy', domesticManufactured: true, description: 'Soleplate for large between-bearings pumps and for vertically suspended pump discharge heads and mounting plates' },
];
