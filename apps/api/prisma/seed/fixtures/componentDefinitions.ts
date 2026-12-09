import { Prisma } from '@prisma/client';

// OH1 and BB1 component definitions, on the legacy keys (wear_ring_casing,
// mechanical_seal, upper_casing, ...) that the UI and the validation engine use.
// The other 16 HI types are in componentDefinitionsV41.ts.
//
// A row added here also reaches the live database through a migration
// (see prisma/migrations/20261209130000_complete_oh1_bb1_components): the seed
// is not run on every deploy. Materials for rows not in COMPONENT_MATERIAL_MAP
// come from the role tables in componentMaterialOptionsV41.ts.
export const sampleComponentDefinitions: Prisma.ComponentDefinitionCreateInput[] = [
  // --- OH1: End Suction, Foot-Mounted (19 components) ---
  { hiTypeCode: 'OH1', componentKey: 'casing',              displayName: 'Casing (Volute)',           displayOrder: 1,  isWetted: true,  isPressureBoundary: true,  isPerStage: false, isRequired: true },
  { hiTypeCode: 'OH1', componentKey: 'impeller',            displayName: 'Impeller',                  displayOrder: 2,  isWetted: true,  isPressureBoundary: false, isPerStage: false, isRequired: true },
  { hiTypeCode: 'OH1', componentKey: 'wear_ring_casing',    displayName: 'Casing Wear Ring',          displayOrder: 3,  isWetted: true,  isPressureBoundary: false, isPerStage: false, isRequired: true },
  { hiTypeCode: 'OH1', componentKey: 'wear_ring_impeller',  displayName: 'Impeller Wear Ring',        displayOrder: 4,  isWetted: true,  isPressureBoundary: false, isPerStage: false, isRequired: true },
  { hiTypeCode: 'OH1', componentKey: 'shaft',               displayName: 'Shaft',                     displayOrder: 5,  isWetted: true,  isPressureBoundary: false, isPerStage: false, isRequired: true },
  { hiTypeCode: 'OH1', componentKey: 'shaft_sleeve',        displayName: 'Shaft Sleeve',              displayOrder: 6,  isWetted: true,  isPressureBoundary: false, isPerStage: false, isRequired: false, notes: 'Required when packed; optional with mechanical seal' },
  { hiTypeCode: 'OH1', componentKey: 'bearing_radial_de',   displayName: 'Radial Bearing (Drive End)', displayOrder: 7,  isWetted: false, isPressureBoundary: false, isPerStage: false, isRequired: true },
  { hiTypeCode: 'OH1', componentKey: 'bearing_radial_nde',  displayName: 'Radial Bearing (Non-Drive End)', displayOrder: 8,  isWetted: false, isPressureBoundary: false, isPerStage: false, isRequired: true },
  { hiTypeCode: 'OH1', componentKey: 'bearing_thrust',      displayName: 'Thrust Bearing',            displayOrder: 9,  isWetted: false, isPressureBoundary: false, isPerStage: false, isRequired: true },
  { hiTypeCode: 'OH1', componentKey: 'bearing_housing',     displayName: 'Bearing Housing / Frame',   displayOrder: 10, isWetted: false, isPressureBoundary: false, isPerStage: false, isRequired: true },
  { hiTypeCode: 'OH1', componentKey: 'mechanical_seal',     displayName: 'Mechanical Seal',           displayOrder: 11, isWetted: true,  isPressureBoundary: true,  isPerStage: false, isRequired: true },
  { hiTypeCode: 'OH1', componentKey: 'seal_plate',          displayName: 'Seal Plate / Stuffing Box Cover', displayOrder: 12, isWetted: true, isPressureBoundary: true, isPerStage: false, isRequired: true },
  { hiTypeCode: 'OH1', componentKey: 'casing_gasket',       displayName: 'Casing Gasket',             displayOrder: 13, isWetted: true,  isPressureBoundary: true,  isPerStage: false, isRequired: true },
  { hiTypeCode: 'OH1', componentKey: 'impeller_key',        displayName: 'Impeller Key',              displayOrder: 14, isWetted: true,  isPressureBoundary: false, isPerStage: false, isRequired: true },
  { hiTypeCode: 'OH1', componentKey: 'impeller_nut',        displayName: 'Impeller Nut / Bolt',       displayOrder: 15, isWetted: true,  isPressureBoundary: false, isPerStage: false, isRequired: true },
  { hiTypeCode: 'OH1', componentKey: 'casing_drain_plug',   displayName: 'Casing Drain Plug',         displayOrder: 16, isWetted: true,  isPressureBoundary: true,  isPerStage: false, isRequired: true },
  { hiTypeCode: 'OH1', componentKey: 'casing_vent_plug',    displayName: 'Casing Vent Plug',          displayOrder: 17, isWetted: true,  isPressureBoundary: true,  isPerStage: false, isRequired: true },
  { hiTypeCode: 'OH1', componentKey: 'coupling',            displayName: 'Coupling',                  displayOrder: 18, isWetted: false, isPressureBoundary: false, isPerStage: false, isRequired: true },
  { hiTypeCode: 'OH1', componentKey: 'coupling_guard',      displayName: 'Coupling Guard',            displayOrder: 19, isWetted: false, isPressureBoundary: false, isPerStage: false, isRequired: true },

  // --- OH1: Lubrication-dependent components ---
  { hiTypeCode: 'OH1', componentKey: 'oil_flinger',         displayName: 'Oil Flinger',               displayOrder: 20, isWetted: false, isPressureBoundary: false, isPerStage: false, isRequired: false, lubricationTypes: ['oil_ring', 'oil_bath'], lubricationAdded: true },
  { hiTypeCode: 'OH1', componentKey: 'oil_ring',            displayName: 'Oil Ring',                  displayOrder: 21, isWetted: false, isPressureBoundary: false, isPerStage: false, isRequired: false, lubricationTypes: ['oil_ring'], lubricationAdded: true },
  { hiTypeCode: 'OH1', componentKey: 'constant_level_oiler', displayName: 'Constant Level Oiler',     displayOrder: 22, isWetted: false, isPressureBoundary: false, isPerStage: false, isRequired: false, lubricationTypes: ['oil_bath'], lubricationAdded: true },

  // --- OH1: added to complete the list (display order after the lubrication parts) ---
  { hiTypeCode: 'OH1', componentKey: 'casing_fasteners',    displayName: 'Casing Fasteners',          displayOrder: 23, isWetted: false, isPressureBoundary: false, isPerStage: false, isRequired: true, notes: 'Casing to seal plate / frame adapter bolting; pressure-retaining' },
  { hiTypeCode: 'OH1', componentKey: 'packing_gland',       displayName: 'Packing Gland',             displayOrder: 24, isWetted: true,  isPressureBoundary: false, isPerStage: false, isRequired: false, notes: 'Packed pumps only; split gland compressing the packing rings' },
  { hiTypeCode: 'OH1', componentKey: 'baseplate',           displayName: 'Baseplate',                 displayOrder: 25, isWetted: false, isPressureBoundary: false, isPerStage: false, isRequired: true, notes: 'Common base for pump and driver; see the Baseplate step' },

  // --- BB1: axially split, single- or two-stage, between bearings ---
  // The first six keep their original keys and order so saved pumps still match.
  { hiTypeCode: 'BB1', componentKey: 'upper_casing',        displayName: 'Upper Casing Half',         displayOrder: 1,  isWetted: true,  isPressureBoundary: true,  isPerStage: false, isRequired: true, notes: 'Removable for rotor access without disturbing the piping' },
  { hiTypeCode: 'BB1', componentKey: 'lower_casing',        displayName: 'Lower Casing Half',         displayOrder: 2,  isWetted: true,  isPressureBoundary: true,  isPerStage: false, isRequired: true, notes: 'Carries the suction and discharge nozzles and the feet' },
  { hiTypeCode: 'BB1', componentKey: 'impeller',            displayName: 'Impeller(s)',               displayOrder: 3,  isWetted: true,  isPressureBoundary: false, isPerStage: false, isRequired: true, notes: 'Usually double suction; two impellers on two-stage designs' },
  { hiTypeCode: 'BB1', componentKey: 'shaft',               displayName: 'Shaft',                     displayOrder: 4,  isWetted: true,  isPressureBoundary: false, isPerStage: false, isRequired: true, notes: 'Partially wetted. Wetted where not covered by sleeves' },
  { hiTypeCode: 'BB1', componentKey: 'wear_ring_casing',    displayName: 'Casing Wear Rings',         displayOrder: 5,  isWetted: true,  isPressureBoundary: false, isPerStage: false, isRequired: true, notes: 'Two per double-suction impeller; pinned against rotation' },
  { hiTypeCode: 'BB1', componentKey: 'wear_ring_impeller',  displayName: 'Impeller Wear Rings',       displayOrder: 6,  isWetted: true,  isPressureBoundary: false, isPerStage: false, isRequired: true, notes: 'Renewable rotating clearance surface on the impeller hubs' },
  { hiTypeCode: 'BB1', componentKey: 'center_sleeve',       displayName: 'Inter-stage Sleeve and Bushing', displayOrder: 7, isWetted: true, isPressureBoundary: false, isPerStage: false, isRequired: false, notes: 'Two-stage designs only; breakdown between the stages' },
  { hiTypeCode: 'BB1', componentKey: 'shaft_sleeve',        displayName: 'Shaft Sleeves (DE and NDE)', displayOrder: 8, isWetted: true,  isPressureBoundary: false, isPerStage: false, isRequired: true, notes: 'Protect the shaft through the seal chambers; locate the impeller' },
  { hiTypeCode: 'BB1', componentKey: 'sleeve_nuts',         displayName: 'Shaft Sleeve Nuts',         displayOrder: 9,  isWetted: true,  isPressureBoundary: false, isPerStage: false, isRequired: true, notes: 'Threaded nuts holding sleeves and impeller in axial position' },
  { hiTypeCode: 'BB1', componentKey: 'impeller_key',        displayName: 'Impeller Key',              displayOrder: 10, isWetted: true,  isPressureBoundary: false, isPerStage: false, isRequired: true },
  { hiTypeCode: 'BB1', componentKey: 'mechanical_seal_de',  displayName: 'Mechanical Seal (DE)',      displayOrder: 11, isWetted: true,  isPressureBoundary: true,  isPerStage: false, isRequired: true, notes: 'Becomes the packing of the drive-end stuffing box on packed pumps' },
  { hiTypeCode: 'BB1', componentKey: 'mechanical_seal_nde', displayName: 'Mechanical Seal (NDE)',     displayOrder: 12, isWetted: true,  isPressureBoundary: true,  isPerStage: false, isRequired: true, notes: 'Becomes the packing of the non-drive-end stuffing box on packed pumps' },
  { hiTypeCode: 'BB1', componentKey: 'packing_gland',       displayName: 'Seal / Packing Glands (DE and NDE)', displayOrder: 13, isWetted: true, isPressureBoundary: false, isPerStage: false, isRequired: true },
  { hiTypeCode: 'BB1', componentKey: 'splitline_gasket',    displayName: 'Split-line Gasket',         displayOrder: 14, isWetted: true,  isPressureBoundary: true,  isPerStage: false, isRequired: true, notes: 'Thin sheet gasket between the casing halves' },
  { hiTypeCode: 'BB1', componentKey: 'splitline_fasteners', displayName: 'Split-line Studs and Nuts', displayOrder: 15, isWetted: false, isPressureBoundary: false, isPerStage: false, isRequired: true, notes: 'Pressure-retaining bolting; dowel pins locate the halves' },
  { hiTypeCode: 'BB1', componentKey: 'casing_drain_plug',   displayName: 'Casing Drain Plug',         displayOrder: 16, isWetted: true,  isPressureBoundary: true,  isPerStage: false, isRequired: true },
  { hiTypeCode: 'BB1', componentKey: 'casing_vent_plug',    displayName: 'Casing Vent Plug',          displayOrder: 17, isWetted: true,  isPressureBoundary: true,  isPerStage: false, isRequired: true },
  { hiTypeCode: 'BB1', componentKey: 'bearing_housing',     displayName: 'Bearing Housings (DE and NDE)', displayOrder: 18, isWetted: false, isPressureBoundary: false, isPerStage: false, isRequired: true, notes: 'Bolted and doweled to the lower casing half' },
  { hiTypeCode: 'BB1', componentKey: 'bearing_radial',      displayName: 'Radial Bearing (DE)',       displayOrder: 19, isWetted: false, isPressureBoundary: false, isPerStage: false, isRequired: true, notes: 'Single-row deep-groove ball bearing' },
  { hiTypeCode: 'BB1', componentKey: 'bearing_thrust',      displayName: 'Thrust Bearing (NDE)',      displayOrder: 20, isWetted: false, isPressureBoundary: false, isPerStage: false, isRequired: true, notes: 'Double-row or paired angular-contact ball bearing; also carries radial load' },
  { hiTypeCode: 'BB1', componentKey: 'bearing_fasteners',   displayName: 'Bearing Housing Fasteners', displayOrder: 21, isWetted: false, isPressureBoundary: false, isPerStage: false, isRequired: true },
  { hiTypeCode: 'BB1', componentKey: 'coupling',            displayName: 'Coupling',                  displayOrder: 22, isWetted: false, isPressureBoundary: false, isPerStage: false, isRequired: true, notes: 'Flexible; spacer type lets the seals be changed without moving the driver' },
  { hiTypeCode: 'BB1', componentKey: 'coupling_guard',      displayName: 'Coupling Guard',            displayOrder: 23, isWetted: false, isPressureBoundary: false, isPerStage: false, isRequired: true, notes: 'Non-sparking material where an Ex zone applies' },
  { hiTypeCode: 'BB1', componentKey: 'baseplate',           displayName: 'Baseplate',                 displayOrder: 24, isWetted: false, isPressureBoundary: false, isPerStage: false, isRequired: true, notes: 'Common base for pump and driver; see the Baseplate step' },

  // --- BB1: lubrication-dependent components ---
  { hiTypeCode: 'BB1', componentKey: 'oil_ring',            displayName: 'Oil Rings',                 displayOrder: 25, isWetted: false, isPressureBoundary: false, isPerStage: false, isRequired: false, lubricationTypes: ['oil_ring'], lubricationAdded: true },
  { hiTypeCode: 'BB1', componentKey: 'constant_level_oiler', displayName: 'Constant Level Oilers',    displayOrder: 26, isWetted: false, isPressureBoundary: false, isPerStage: false, isRequired: false, lubricationTypes: ['oil_ring', 'oil_bath'], lubricationAdded: true },
];
