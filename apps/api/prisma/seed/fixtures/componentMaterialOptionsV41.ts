// [SAMPLE] Component-to-material options for the 16 HI types seeded from the
// v4.1 component tables (componentDefinitionsV41.ts).
//
// Writing 411 component rows by hand would not stay consistent, so the map is
// built from three small tables:
//   1. SERVICE_CLASS — what each HI type is normally built for. It decides the
//      default material set (iron/bronze water trim vs. steel/12 % Cr process trim).
//   2. ROLE_BY_KEY   — what kind of part each component key is.
//   3. ROLE_OPTIONS  — the material short-list for each role and service class.
//      The first code in each list is the default.
//
// The process lists are wide enough that API 610 material classes S-1, S-3, S-4,
// S-5, S-6, S-8, C-6, A-8, D-1 and D-2 each leave at least one option on every
// casing, impeller and wear part of the process types. I-1, I-2, S-9 and A-7 are
// not covered: the seeded materials have no cast-iron process casings, Ni-Cu
// alloy or wrought 304.
//
// Options are representative engineering practice, not a manufacturer's
// offering. Every key must resolve to a role; an unknown key throws at seed
// time so a new row in the spec cannot be silently left without materials.

import type { ComponentMaterialMapEntry } from './componentMaterialOptions.js';
import { v41ComponentDefinitions } from './componentDefinitionsV41.js';
import { sampleComponentDefinitions } from './componentDefinitions.js';
import { COMPONENT_MATERIAL_MAP } from './componentMaterialOptions.js';
import { expandedMaterialTier } from './materialsExpanded.js';

type ServiceClass = 'water' | 'process' | 'slurry';

export const SERVICE_CLASS: Record<string, ServiceClass> = {
  OH1: 'water',   // end suction, general service
  BB1: 'water',   // axially split single-stage, water and general service
  OH2: 'process', // centerline-mounted process pump
  OH3: 'water',   // in-line, HVAC and general circulation
  OH4: 'process', // rigidly coupled in-line, chemical process
  OH5: 'water',   // close-coupled in-line, HVAC
  OH6: 'process', // high-speed integral gear
  BB2: 'process',
  BB3: 'process',
  BB4: 'process', // ring-section boiler feed / RO
  BB5: 'process',
  VS1: 'water',   // vertical turbine
  VS2: 'water',
  VS3: 'water',
  VS4: 'water',   // line-shaft sump
  VS5: 'slurry',  // cantilever sump
  VS6: 'process', // can pump
  VS7: 'process',
};

const LEGACY_TIER: Record<string, number> = {
  CI_A48_CL30: 1, DI_A536_65: 2, CS_WCB: 2, SS_CF8M: 3, SS_CF8: 3, DSS_4A: 4,
  BRZ_C83600: 2, BRZ_C89833: 2, PKG_GRAPHITE: 1, PKG_FOOD_GRADE: 2,
};
const TIER: Record<string, number> = { ...LEGACY_TIER, ...expandedMaterialTier };

type Role =
  | 'pressure_casting' | 'forged_pressure' | 'bowl' | 'internal_casting'
  | 'impeller' | 'propeller'
  | 'wear_ring_stationary' | 'wear_ring_rotating' | 'liner'
  | 'sleeve' | 'shaft' | 'shaft_wetted' | 'coupling_wetted'
  | 'seal_face_rotating' | 'seal_face_stationary' | 'seal_elastomer' | 'seal_metal'
  | 'gasket' | 'fastener' | 'fastener_wetted' | 'tie_bolt'
  | 'bearing_housing' | 'bearing_rolling' | 'bearing_rolling_or_sleeve' | 'bearing_sleeve_or_rolling'
  | 'bearing_product' | 'bearing_lineshaft' | 'bearing_enclosed'
  | 'fabricated' | 'fabricated_head' | 'flange' | 'structural' | 'motor_adapter'
  | 'coupling' | 'packing' | 'packing_gland' | 'gear' | 'seal_or_packing';

/** Material short-lists. First entry is the default. `slurry` falls back to `water`. */
const ROLE_OPTIONS: Record<Role, { water: string[]; process: string[]; slurry?: string[] }> = {
  pressure_casting: {
    water: ['CI_A48_CL30', 'DI_A536_65', 'CS_WCB', 'SS_CF8', 'SS_CF8M', 'DSS_4A', 'SDSS_5A'],
    process: ['CS_WCB', 'SS_CA6NM', 'SS_CF8M', 'DSS_4A', 'SDSS_5A'],
    slurry: ['DI_A536_65', 'HCI_A532_IIIA', 'CI_A48_CL30', 'SS_CF8M', 'DSS_4A'],
  },
  forged_pressure: {
    water: ['CS_A105', 'CS_WCB', 'SS_CF8M', 'DSS_4A', 'SDSS_5A'],
    process: ['CS_A105', 'CS_WCB', 'SS_CA6NM', 'SS_CF8M', 'DSS_4A', 'SDSS_5A'],
  },
  bowl: {
    water: ['CI_A48_CL30', 'DI_A536_65', 'NIRESIST_D2', 'BRZ_C95800', 'SS_CF8M', 'DSS_4A', 'SDSS_5A'],
    process: ['CS_WCB', 'SS_CA6NM', 'SS_CF8M', 'DSS_4A', 'SDSS_5A'],
  },
  internal_casting: {
    water: ['CI_A48_CL30', 'DI_A536_65', 'SS_CF8M', 'DSS_4A'],
    process: ['SS_CA6NM', 'SS_CA15', 'CS_WCB', 'SS_CF8M', 'DSS_4A', 'SDSS_5A'],
  },
  impeller: {
    water: ['BRZ_C89833', 'BRZ_C83600', 'BRZ_C87600', 'CI_A48_CL30', 'BRZ_C95800', 'SS_CF8M', 'SS_CA6NM', 'DSS_4A', 'SDSS_5A'],
    process: ['SS_CA6NM', 'SS_CA15', 'CS_WCB', 'CI_A48_CL30', 'NIRESIST_D2', 'SS_CF8M', 'DSS_4A', 'SDSS_5A'],
    slurry: ['HCI_A532_IIIA', 'DI_A536_65', 'SS_CF8M', 'DSS_4A'],
  },
  propeller: {
    water: ['BRZ_C95400', 'BRZ_C95800', 'SS_CF8M', 'SS_CA6NM', 'DSS_4A', 'SDSS_5A'],
    process: ['SS_CA6NM', 'SS_CF8M', 'DSS_4A', 'SDSS_5A'],
  },
  wear_ring_stationary: {
    water: ['BRZ_C89833', 'BRZ_C83600', 'BRZ_C87600', 'CI_A48_CL30', 'BRZ_C95400', 'NITRONIC_60', 'SS_CF8M', 'DSS_4A'],
    process: ['SS_CA15', 'SS_410', 'CS_1045', 'CI_A48_CL30', 'NIRESIST_D2', 'NITRONIC_60', 'SS_CF8M', 'DSS_4A', 'SDSS_5A'],
    slurry: ['HCI_A532_IIIA', 'NITRONIC_60', 'SS_CF8M', 'DSS_4A'],
  },
  wear_ring_rotating: {
    water: ['BRZ_C89833', 'BRZ_C83600', 'BRZ_C87600', 'CI_A48_CL30', 'BRZ_C95400', 'NITRONIC_60', 'SS_CF8M', 'DSS_4A'],
    process: ['SS_410', 'SS_CA15', 'CS_1045', 'CI_A48_CL30', 'NIRESIST_D2', 'NITRONIC_60', 'SS_CF8M', 'DSS_4A', 'SDSS_5A'],
    slurry: ['HCI_A532_IIIA', 'NITRONIC_60', 'SS_CF8M', 'DSS_4A'],
  },
  liner: {
    water: ['SS_316', 'BRZ_C95400', 'NIRESIST_D2', 'DSS_2205'],
    process: ['SS_316', 'DSS_2205', 'SDSS_2507'],
  },
  sleeve: {
    water: ['SS_316', 'SS_410', 'NITRONIC_60', 'DSS_2205', 'SDSS_2507'],
    process: ['SS_410', 'SS_316', 'SS_17_4PH', 'NITRONIC_60', 'DSS_2205', 'SDSS_2507', 'NI_C276'],
  },
  shaft: {
    water: ['CS_1045', 'AS_4140', 'SS_410', 'SS_316', 'SS_17_4PH', 'NITRONIC_50', 'DSS_2205'],
    process: ['AS_4140', 'AS_4340', 'SS_410', 'SS_316', 'SS_17_4PH', 'NITRONIC_50', 'DSS_2205', 'SDSS_2507'],
  },
  shaft_wetted: {
    water: ['SS_416', 'SS_410', 'CS_1045', 'SS_316', 'SS_17_4PH', 'NITRONIC_50', 'DSS_2205', 'SDSS_2507'],
    process: ['SS_410', 'AS_4140', 'SS_316', 'SS_17_4PH', 'NITRONIC_50', 'DSS_2205', 'SDSS_2507'],
  },
  coupling_wetted: {
    water: ['SS_416', 'SS_410', 'CS_1045', 'SS_316', 'DSS_2205', 'SDSS_2507'],
    process: ['SS_410', 'AS_4140', 'SS_316', 'DSS_2205', 'SDSS_2507'],
  },
  seal_face_rotating: {
    water: ['SIC_SINTERED', 'SIC_REACTION_BONDED', 'TC_NI', 'TC_CO'],
    process: ['SIC_SINTERED', 'SIC_REACTION_BONDED', 'TC_NI', 'TC_CO'],
    slurry: ['TC_NI', 'TC_CO', 'SIC_SINTERED'],
  },
  seal_face_stationary: {
    water: ['CARBON_RESIN', 'CARBON_ANTIMONY', 'SIC_SINTERED', 'SIC_REACTION_BONDED', 'TC_NI'],
    process: ['CARBON_ANTIMONY', 'CARBON_RESIN', 'SIC_SINTERED', 'SIC_REACTION_BONDED', 'TC_NI'],
    slurry: ['SIC_SINTERED', 'TC_NI', 'TC_CO'],
  },
  seal_elastomer: {
    water: ['EPDM', 'FKM_A', 'NBR', 'PTFE', 'FFKM'],
    process: ['FKM_A', 'FFKM', 'PTFE', 'EPDM', 'NBR'],
  },
  seal_metal: {
    water: ['SS_316', 'DSS_2205', 'SDSS_2507', 'NI_C276'],
    process: ['SS_316', 'DSS_2205', 'SDSS_2507', 'NI_C276'],
  },
  gasket: {
    water: ['GSK_COMPRESSED_FIBER', 'GSK_PTFE_ENVELOPE', 'GSK_SPIRAL_316_GRAPH', 'GSK_GRAPHITE_SHEET'],
    process: ['GSK_SPIRAL_316_GRAPH', 'GSK_SPIRAL_316_PTFE', 'GSK_GRAPHITE_SHEET', 'GSK_PTFE_ENVELOPE'],
  },
  fastener: {
    water: ['AS_A193_B7', 'SS_316', 'DSS_2205', 'SDSS_2507'],
    process: ['AS_A193_B7', 'SS_316', 'DSS_2205', 'SDSS_2507'],
  },
  fastener_wetted: {
    water: ['SS_316', 'AS_A193_B7', 'DSS_2205', 'SDSS_2507'],
    process: ['SS_316', 'AS_A193_B7', 'DSS_2205', 'SDSS_2507'],
  },
  tie_bolt: {
    water: ['AS_4140', 'AS_A193_B7', 'SS_17_4PH'],
    process: ['AS_4140', 'AS_A193_B7', 'SS_17_4PH'],
  },
  bearing_housing: {
    water: ['CI_A48_CL30', 'DI_A536_65', 'CS_WCB', 'SS_CF8M'],
    process: ['CS_WCB', 'DI_A536_65', 'SS_CF8M'],
  },
  bearing_rolling: {
    water: ['BRG_STEEL_52100'],
    process: ['BRG_STEEL_52100'],
  },
  bearing_rolling_or_sleeve: {
    water: ['BRG_STEEL_52100', 'BRG_BABBITT_STEEL'],
    process: ['BRG_STEEL_52100', 'BRG_BABBITT_STEEL'],
  },
  bearing_sleeve_or_rolling: {
    water: ['BRG_BABBITT_STEEL', 'BRG_STEEL_52100'],
    process: ['BRG_BABBITT_STEEL', 'BRG_STEEL_52100'],
  },
  bearing_product: {
    water: ['BRZ_C89833', 'BRZ_C93200', 'BRZ_C87600', 'RUBBER_CUTLASS', 'UHMWPE', 'PTFE_CARBON_FILLED', 'CARBON_RESIN'],
    process: ['CARBON_ANTIMONY', 'CARBON_RESIN', 'PTFE_CARBON_FILLED', 'BRZ_C93200', 'BRZ_C89833'],
  },
  bearing_lineshaft: {
    water: ['RUBBER_CUTLASS', 'BRZ_C93200', 'BRZ_C89833', 'UHMWPE', 'PTFE_CARBON_FILLED', 'CARBON_RESIN'],
    process: ['CARBON_ANTIMONY', 'CARBON_RESIN', 'PTFE_CARBON_FILLED', 'BRZ_C93200', 'BRZ_C89833'],
  },
  bearing_enclosed: {
    water: ['BRZ_C93200', 'BRZ_C89833'],
    process: ['BRZ_C93200', 'BRZ_C89833'],
  },
  fabricated: {
    water: ['CS_A36', 'SS_316', 'DSS_2205', 'CUNI_C70600', 'SDSS_2507'],
    process: ['CS_A36', 'SS_410', 'SS_316', 'DSS_2205', 'SDSS_2507'],
  },
  fabricated_head: {
    water: ['CS_A36', 'CI_A48_CL30', 'DI_A536_65', 'SS_316', 'DSS_2205'],
    process: ['CS_A36', 'SS_410', 'SS_316', 'DSS_2205', 'SDSS_2507'],
  },
  flange: {
    water: ['CS_A105', 'SS_316', 'DSS_2205', 'CUNI_C70600', 'SDSS_2507'],
    process: ['CS_A105', 'SS_410', 'SS_316', 'DSS_2205', 'SDSS_2507'],
  },
  structural: {
    water: ['CS_A36', 'SS_316'],
    process: ['CS_A36', 'SS_316'],
  },
  motor_adapter: {
    water: ['CI_A48_CL30', 'DI_A536_65', 'CS_A36', 'SS_316'],
    process: ['CS_A36', 'DI_A536_65', 'SS_316'],
  },
  coupling: {
    water: ['CS_1045', 'AS_4140', 'SS_316'],
    process: ['CS_1045', 'AS_4140', 'SS_316'],
  },
  packing: {
    water: ['PKG_GRAPHITE', 'PKG_FOOD_GRADE'],
    process: ['PKG_GRAPHITE', 'PKG_FOOD_GRADE'],
  },
  packing_gland: {
    water: ['BRZ_C89833', 'BRZ_C83600', 'CI_A48_CL30', 'SS_CF8M'],
    process: ['SS_CF8M', 'CS_WCB', 'DSS_4A'],
  },
  // Legacy OH1/BB1 seal rows: the UI shows packing materials when the seal type is packed.
  seal_or_packing: {
    water: ['SS_316', 'DSS_2205', 'SDSS_2507', 'NI_C276', 'PKG_GRAPHITE', 'PKG_FOOD_GRADE'],
    process: ['SS_316', 'DSS_2205', 'SDSS_2507', 'NI_C276', 'PKG_GRAPHITE', 'PKG_FOOD_GRADE'],
  },
  gear: {
    water: ['AS_4340', 'AS_4140'],
    process: ['AS_4340', 'AS_4140'],
  },
};

const ROLE_BY_KEY: Record<string, Role> = {
  // Pressure casings
  casing: 'pressure_casting', casing_cover: 'pressure_casting', casing_cover_de: 'pressure_casting',
  casing_cover_nde: 'pressure_casting', casing_lower: 'pressure_casting', casing_upper: 'pressure_casting',
  volute_casing: 'pressure_casting', suction_casing: 'pressure_casting', discharge_casing: 'pressure_casting',
  stage_casings: 'pressure_casting',
  barrel: 'forged_pressure', suction_head: 'forged_pressure',
  // Bowls and stationary hydraulic internals
  bowls: 'bowl', suction_bell: 'bowl', propeller_casing: 'bowl', diffuser_bowl: 'bowl',
  inner_bundle: 'internal_casting', stage_pieces: 'internal_casting', diffusers: 'internal_casting',
  return_vanes: 'internal_casting',
  // Rotating hydraulics
  impeller: 'impeller', impellers: 'impeller', propeller: 'propeller', propeller_hub: 'propeller',
  // Clearance parts
  casing_wear_ring: 'wear_ring_stationary', casing_wear_rings: 'wear_ring_stationary',
  bowl_wear_rings: 'wear_ring_stationary', interstage_bushing: 'wear_ring_stationary',
  interstage_bushings: 'wear_ring_stationary', balance_bushing: 'wear_ring_stationary',
  impeller_wear_ring: 'wear_ring_rotating', impeller_wear_rings: 'wear_ring_rotating',
  casing_liner: 'liner',
  shaft_sleeve: 'sleeve', shaft_sleeves: 'sleeve', interstage_sleeves: 'sleeve', balance_device: 'sleeve',
  // Shafting
  shaft: 'shaft', high_speed_shaft: 'shaft',
  bowl_shaft: 'shaft_wetted', pump_shaft: 'shaft_wetted', lineshaft: 'shaft_wetted',
  ls_couplings: 'coupling_wetted', bowl_shaft_coupling: 'coupling_wetted',
  // Seals
  seal_rotating_face: 'seal_face_rotating', seal_rotating_face_de: 'seal_face_rotating', seal_rotating_face_nde: 'seal_face_rotating',
  seal_stationary_face: 'seal_face_stationary', seal_stationary_face_de: 'seal_face_stationary', seal_stationary_face_nde: 'seal_face_stationary',
  seal_elastomers: 'seal_elastomer', seal_elastomers_de: 'seal_elastomer', seal_elastomers_nde: 'seal_elastomer',
  interstage_seals: 'seal_elastomer',
  seal_metal_parts: 'seal_metal', seal_metal_parts_de: 'seal_metal', seal_metal_parts_nde: 'seal_metal',
  packing: 'packing', packing_gland: 'packing_gland',
  // Gaskets and bolting
  casing_gasket: 'gasket', casing_gaskets: 'gasket', splitline_gasket: 'gasket', barrel_gaskets: 'gasket',
  dh_gaskets: 'gasket', can_gasket: 'gasket', mounting_plate_gasket: 'gasket',
  casing_fasteners: 'fastener', splitline_fasteners: 'fastener', barrel_fasteners: 'fastener',
  bearing_fasteners: 'fastener', motor_adapter_fasteners: 'fastener', dh_fasteners: 'fastener',
  can_fasteners: 'fastener', mounting_plate_fasteners: 'fastener',
  column_fasteners: 'fastener_wetted', discharge_pipe_fittings: 'fastener_wetted',
  tie_bolts: 'tie_bolt',
  // Bearings
  bearing_housing: 'bearing_housing', bearing_housings: 'bearing_housing', bearing_bracket: 'bearing_housing',
  gearbox_housing: 'bearing_housing',
  bearings_radial: 'bearing_rolling', bearings_thrust: 'bearing_rolling',
  radial_bearings: 'bearing_rolling_or_sleeve', thrust_bearing: 'bearing_rolling_or_sleeve',
  gearbox_bearings_radial: 'bearing_rolling_or_sleeve', gearbox_bearings_thrust: 'bearing_rolling_or_sleeve',
  bowl_bearings: 'bearing_product', suction_bearing: 'bearing_product', dh_bearing: 'bearing_product',
  casing_bearing: 'bearing_product',
  ls_bearings: 'bearing_lineshaft', et_bearings: 'bearing_enclosed',
  // Fabricated and structural
  discharge_head: 'fabricated_head',
  column_pipe: 'fabricated', suction_can: 'fabricated', support_column: 'fabricated', discharge_pipe: 'fabricated',
  mounting_plate: 'fabricated', ls_enclosing_tube: 'fabricated', suction_strainer: 'fabricated',
  bearing_flush_lines: 'fabricated', balance_return_line: 'fabricated', lube_system: 'fabricated',
  column_flanges: 'flange',
  baseplate: 'structural', foundation: 'structural', motor_support: 'structural', casing_support: 'structural',
  coupling_guard: 'structural', cartridge_retention: 'structural',
  motor_adapter: 'motor_adapter',
  coupling: 'coupling', rigid_coupling: 'coupling',
  gear_set: 'gear',
  // Legacy OH1/BB1 keys (componentDefinitions.ts)
  mechanical_seal: 'seal_or_packing', mechanical_seal_de: 'seal_or_packing', mechanical_seal_nde: 'seal_or_packing',
  center_sleeve: 'sleeve', sleeve_nuts: 'fastener_wetted', impeller_key: 'fastener_wetted',
  casing_drain_plug: 'fastener_wetted', casing_vent_plug: 'fastener_wetted',
  bearing_radial: 'bearing_rolling', bearing_thrust: 'bearing_rolling',
};

/** Per-type exceptions to ROLE_BY_KEY. */
const ROLE_OVERRIDE: Record<string, Record<string, Role>> = {
  // On a barrel pump the discharge head is the forged end cover, not a fabricated VS head.
  BB5: { discharge_head: 'forged_pressure', radial_bearings: 'bearing_sleeve_or_rolling', thrust_bearing: 'bearing_sleeve_or_rolling' },
  // Sleeve journals are the norm on large axially split multistage pumps.
  BB3: { radial_bearings: 'bearing_sleeve_or_rolling', thrust_bearing: 'bearing_sleeve_or_rolling' },
};

export function roleFor(hiTypeCode: string, componentKey: string): Role {
  const role = ROLE_OVERRIDE[hiTypeCode]?.[componentKey] ?? ROLE_BY_KEY[componentKey];
  if (!role) throw new Error(`No material role defined for ${hiTypeCode}/${componentKey}`);
  return role;
}

function optionsFor(hiTypeCode: string, componentKey: string): ComponentMaterialMapEntry {
  const serviceClass = SERVICE_CLASS[hiTypeCode];
  if (!serviceClass) throw new Error(`No service class defined for ${hiTypeCode}`);
  const lists = ROLE_OPTIONS[roleFor(hiTypeCode, componentKey)];
  const codes = lists[serviceClass] ?? lists.water;
  return {
    materials: codes.map((code, i) => {
      const costTier = TIER[code];
      if (costTier === undefined) throw new Error(`No cost tier for material ${code}`);
      return { code, isDefault: i === 0, costTier };
    }),
  };
}

export const COMPONENT_MATERIAL_MAP_V41: Record<string, Record<string, ComponentMaterialMapEntry>> = {};
for (const def of v41ComponentDefinitions) {
  (COMPONENT_MATERIAL_MAP_V41[def.hiTypeCode] ??= {})[def.componentKey] = optionsFor(def.hiTypeCode, def.componentKey);
}

/**
 * OH1 and BB1 rows that have no hand-written list in COMPONENT_MATERIAL_MAP get
 * the role lists. Lubrication accessories (oil rings, oilers) carry no material.
 */
export const COMPONENT_MATERIAL_MAP_LEGACY_ADDED: Record<string, Record<string, ComponentMaterialMapEntry>> = {};
for (const def of sampleComponentDefinitions) {
  if (def.lubricationAdded) continue;
  if (COMPONENT_MATERIAL_MAP[def.hiTypeCode]?.[def.componentKey]) continue;
  (COMPONENT_MATERIAL_MAP_LEGACY_ADDED[def.hiTypeCode] ??= {})[def.componentKey] = optionsFor(def.hiTypeCode, def.componentKey);
}
