// Galvanic check — dissimilar metals in contact inside the pumped liquid.
//
// Pure functions and tables only: no database access. materialEngine annotates
// material lists with checkGalvanicRisk; validationEngine calls evaluateGalvanic.

import { standardTypeOf } from '@magnum-opus/shared';
import type { RuleMessage } from './complianceRules.js';

/**
 * Simplified nobility rank per material group, least noble first. Two groups more than
 * one rank apart are a risk.
 */
const GALVANIC_RANK: Record<string, number> = {
  aluminum: -1,
  cast_iron: 1, ductile_iron: 1, carbon_steel: 1,
  alloy_steel: 2, high_chrome_iron: 2, ss_martensitic: 2,
  bronze_tin: 2, bronze_aluminum: 2, bronze_copper_nickel: 2,
  ss_austenitic: 3, ss_duplex: 3, ss_super_duplex: 3,
  nickel_alloy: 4,
  titanium: 5,
};

/** Seal faces, elastomers, gaskets, packing: no metal-to-metal couple to check. */
const NON_METALLIC_GROUPS = new Set([
  'ceramic', 'carbon', 'tungsten_carbide', 'elastomer', 'polymer', 'gasket',
]);

/** A warning when two material groups are a galvanic risk, or null when they are not. */
export function checkGalvanicRisk(group1: string, group2: string): string | null {
  const g1 = GALVANIC_RANK[group1];
  const g2 = GALVANIC_RANK[group2];
  if (g1 === undefined || g2 === undefined || Math.abs(g1 - g2) <= 1) return null;
  return `Galvanic risk: ${group1} (group ${g1}) vs ${group2} (group ${g2})`;
}

type Pair = readonly [string, string];

// Overhung pumps with the v4.1 component keys
const OVERHUNG_WET_END: Pair[] = [
  ['casing', 'casing_cover'], ['casing', 'impeller'], ['casing', 'casing_wear_ring'], ['impeller', 'impeller_wear_ring'],
];
const SHAFT_AND_SLEEVE: Pair[] = [['shaft', 'impeller'], ['shaft', 'shaft_sleeve']];

// Between-bearings multistage rotor, the same on BB3, BB4 and BB5
const MULTISTAGE_ROTOR: Pair[] = [
  ['shaft', 'impellers'], ['impellers', 'impeller_wear_rings'], ['shaft', 'shaft_sleeves'],
  ['shaft', 'interstage_sleeves'], ['shaft', 'balance_device'],
];

// Column and lineshaft above the bowl or volute of a vertical pump
const VERTICAL_COLUMN: Pair[] = [
  ['discharge_head', 'column_flanges'], ['column_pipe', 'column_flanges'], ['lineshaft', 'ls_couplings'],
];
const BOWL_ASSEMBLY: Pair[] = [
  ['bowls', 'column_flanges'], ['bowls', 'suction_bell'], ['bowls', 'impellers'], ['bowls', 'bowl_wear_rings'],
  ['bowls', 'bowl_bearings'], ['suction_bell', 'suction_bearing'], ['impellers', 'impeller_wear_rings'],
  ['bowl_shaft', 'impellers'], ['bowl_shaft', 'bowl_shaft_coupling'], ['lineshaft', 'bowl_shaft_coupling'],
];
const VERTICAL_VOLUTE: Pair[] = [
  ['volute_casing', 'casing_cover'], ['volute_casing', 'impeller'], ['volute_casing', 'casing_wear_ring'],
  ['impeller', 'impeller_wear_ring'], ['pump_shaft', 'impeller'], ['pump_shaft', 'ls_couplings'],
  ['casing_cover', 'casing_bearing'], ['casing_cover', 'column_flanges'],
];
const SUMP_PUMP: Pair[] = [
  ['casing', 'casing_cover'], ['casing', 'impeller'], ['casing', 'casing_wear_ring'], ['impeller', 'impeller_wear_ring'],
  ['shaft', 'impeller'], ['casing_cover', 'support_column'], ['casing', 'discharge_pipe'],
  ['support_column', 'mounting_plate'], ['discharge_pipe', 'mounting_plate'],
];

/**
 * Wetted metal parts that touch, or face each other across a running clearance, per HI
 * type. Bolting is left out (a small noble bolt in a large casing is normal practice),
 * and so are mechanical seals, which are bought complete.
 */
export const TOUCHING_PARTS: Record<string, Pair[]> = {
  OH1: [
    ['casing', 'impeller'], ['casing', 'wear_ring_casing'], ['casing', 'seal_plate'],
    ['impeller', 'wear_ring_impeller'], ['shaft', 'impeller'], ['shaft', 'shaft_sleeve'],
  ],
  OH2: [...OVERHUNG_WET_END, ...SHAFT_AND_SLEEVE],
  OH3: [...OVERHUNG_WET_END, ...SHAFT_AND_SLEEVE],
  OH4: [...OVERHUNG_WET_END, ...SHAFT_AND_SLEEVE],
  OH5: OVERHUNG_WET_END, // the impeller sits on the motor shaft, which is not a pump part
  OH6: [...OVERHUNG_WET_END, ['high_speed_shaft', 'impeller'], ['high_speed_shaft', 'shaft_sleeve']],
  BB1: [
    ['upper_casing', 'lower_casing'], ['upper_casing', 'impeller'], ['lower_casing', 'impeller'],
    ['upper_casing', 'wear_ring_casing'], ['lower_casing', 'wear_ring_casing'], ['impeller', 'wear_ring_impeller'],
    ['shaft', 'impeller'], ['shaft', 'shaft_sleeve'], ['shaft', 'center_sleeve'], ['impeller', 'shaft_sleeve'],
  ],
  BB2: [
    ['casing', 'casing_cover_de'], ['casing', 'casing_cover_nde'], ['casing', 'impeller'], ['casing', 'casing_wear_rings'],
    ['casing', 'interstage_bushing'], ['impeller', 'impeller_wear_rings'], ['shaft', 'impeller'], ['shaft', 'shaft_sleeves'],
  ],
  BB3: [
    ['casing_upper', 'casing_lower'], ['casing_upper', 'impellers'], ['casing_lower', 'impellers'],
    ['casing_upper', 'casing_wear_rings'], ['casing_lower', 'casing_wear_rings'],
    ['casing_lower', 'interstage_bushings'], ['casing_lower', 'balance_bushing'], ['casing_lower', 'balance_return_line'],
    ...MULTISTAGE_ROTOR,
  ],
  BB4: [
    ['suction_casing', 'stage_casings'], ['stage_casings', 'discharge_casing'], ['stage_casings', 'diffusers'],
    ['stage_casings', 'return_vanes'], ['stage_casings', 'impellers'], ['stage_casings', 'casing_wear_rings'],
    ['diffusers', 'interstage_bushings'], ['discharge_casing', 'balance_bushing'],
    ...MULTISTAGE_ROTOR,
  ],
  BB5: [
    ['barrel', 'suction_head'], ['barrel', 'discharge_head'], ['barrel', 'inner_bundle'], ['inner_bundle', 'stage_pieces'],
    ['stage_pieces', 'impellers'], ['stage_pieces', 'casing_wear_rings'], ['stage_pieces', 'interstage_bushings'],
    ['discharge_head', 'balance_bushing'],
    ...MULTISTAGE_ROTOR,
  ],
  VS1: [...VERTICAL_COLUMN, ...BOWL_ASSEMBLY],
  VS2: [...VERTICAL_COLUMN, ...VERTICAL_VOLUTE, ['volute_casing', 'suction_bell'], ['lineshaft', 'pump_shaft']],
  VS3: [
    ...VERTICAL_COLUMN,
    ['diffuser_bowl', 'column_flanges'], ['diffuser_bowl', 'propeller_casing'], ['propeller_casing', 'suction_bell'],
    ['propeller_casing', 'propeller'], ['propeller_casing', 'casing_liner'], ['propeller', 'propeller_hub'],
    ['propeller_hub', 'bowl_shaft'], ['bowl_shaft', 'ls_couplings'], ['suction_bell', 'suction_bearing'],
  ],
  VS4: [...SUMP_PUMP, ['shaft', 'ls_couplings'], ['casing', 'suction_strainer']],
  VS5: SUMP_PUMP,
  VS6: [...VERTICAL_COLUMN, ...BOWL_ASSEMBLY, ['discharge_head', 'suction_can']],
  VS7: [...VERTICAL_COLUMN, ...VERTICAL_VOLUTE, ['discharge_head', 'suction_can'], ['lineshaft', 'pump_shaft']],
};

export interface GalvanicComponent {
  componentKey: string;
  isRequired: boolean;
}
export interface GalvanicMaterial {
  common_name: string;
  material_group: string;
}

const names = (keys: Iterable<string>) => [...new Set(keys)].map(k => k.replace(/_/g, ' ')).join(', ');

/**
 * Compare the materials of every pair of touching parts. A pair that cannot be compared
 * is reported as "not checked" in one advisory, never passed over in silence.
 *
 * `components` are the parts this pump has: a part the type or model does not use has no
 * pair to check. An optional part without a material is not fitted.
 */
export function evaluateGalvanic(
  hiTypeCode: string,
  components: GalvanicComponent[],
  materialByComponent: Map<string, GalvanicMaterial>
): RuleMessage[] {
  const table = TOUCHING_PARTS[standardTypeOf(hiTypeCode) ?? hiTypeCode] ?? [];
  const byKey = new Map(components.map(c => [c.componentKey, c]));
  const fitted = (key: string) => {
    const comp = byKey.get(key);
    return comp !== undefined && (comp.isRequired || materialByComponent.has(key));
  };
  const pairs = table.filter(([a, b]) => fitted(a) && fitted(b));
  if (pairs.length === 0) {
    return [{
      tier: 'advisory',
      code: 'GALVANIC_NOT_CHECKED',
      message: 'Galvanic compatibility was not checked: no touching parts are defined for this pump',
    }];
  }

  const messages: RuleMessage[] = [];
  const noMaterial: string[] = [];
  const unranked: string[] = [];
  for (const [a, b] of pairs) {
    const matA = materialByComponent.get(a);
    const matB = materialByComponent.get(b);
    if (!matA) noMaterial.push(a);
    if (!matB) noMaterial.push(b);
    if (!matA || !matB) continue;
    if (NON_METALLIC_GROUPS.has(matA.material_group) || NON_METALLIC_GROUPS.has(matB.material_group)) continue;

    const unknown = [[a, matA] as const, [b, matB] as const].filter(([, m]) => GALVANIC_RANK[m.material_group] === undefined);
    if (unknown.length > 0) {
      unranked.push(...unknown.map(([key]) => key));
      continue;
    }
    if (checkGalvanicRisk(matA.material_group, matB.material_group)) {
      messages.push({
        tier: 'warning',
        code: 'GALVANIC_RISK',
        message: `Galvanic risk between ${a} (${matA.common_name}) and ${b} (${matB.common_name})`,
        component_key: a,
      });
    }
  }

  const reasons: string[] = [];
  if (noMaterial.length > 0) reasons.push(`no material for ${names(noMaterial)}`);
  if (unranked.length > 0) reasons.push(`no galvanic data for the material of ${names(unranked)}`);
  if (reasons.length > 0) {
    messages.push({
      tier: 'advisory',
      code: 'GALVANIC_NOT_CHECKED',
      message: `Galvanic compatibility was not checked for some touching parts: ${reasons.join('; ')}`,
    });
  }
  return messages;
}
