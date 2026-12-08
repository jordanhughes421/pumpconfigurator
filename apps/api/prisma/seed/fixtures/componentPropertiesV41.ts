// Core dimensional property definitions for the 16 HI types seeded from the
// v4.1 component tables. Same idea as componentProperties.ts (M0 spec §3.3),
// but derived from each component's role so that every type gets the same
// properties for the same kind of part.
// Each entry: [componentKey, propertyKey, displayName, unit, dataType]

import { v41ComponentDefinitions } from './componentDefinitionsV41.js';
import { roleFor } from './componentMaterialOptionsV41.js';

type PropDef = [string, string, string, string | null, string];
type Prop = [propertyKey: string, displayName: string, unit: string | null];

const BORE_OD_LENGTH: Prop[] = [['bore_dia_mm', 'Bore Diameter', 'mm'], ['od_mm', 'O.D.', 'mm'], ['length_mm', 'Length', 'mm']];
const RING: Prop[] = [...BORE_OD_LENGTH, ['clearance_mm', 'Clearance', 'mm']];
const PIPE: Prop[] = [['bore_dia_mm', 'Bore Diameter', 'mm'], ['od_mm', 'O.D.', 'mm'], ['length_m', 'Length', 'm']];
const NOZZLES: Prop[] = [['suction_bore_mm', 'Suction Bore', 'mm'], ['discharge_bore_mm', 'Discharge Bore', 'mm']];
const MAWP: Prop = ['mawp_bar', 'MAWP', 'bar'];

/** Casing parts that carry the nozzles. */
const NOZZLE_KEYS = new Set(['casing', 'volute_casing', 'casing_lower', 'barrel']);
const PIPE_KEYS = new Set(['column_pipe', 'discharge_pipe', 'support_column', 'ls_enclosing_tube']);

function propsFor(hiTypeCode: string, key: string): Prop[] {
  if (PIPE_KEYS.has(key)) return PIPE;
  if (key === 'suction_can') return [['od_mm', 'O.D.', 'mm'], ['length_m', 'Length', 'm'], MAWP];
  if (key === 'lineshaft') return [['diameter_mm', 'Shaft Diameter', 'mm'], ['length_m', 'Length', 'm']];
  if (key === 'propeller_hub') return [['od_mm', 'Hub Diameter', 'mm']];

  switch (roleFor(hiTypeCode, key)) {
    case 'pressure_casting':
    case 'forged_pressure':
      return NOZZLE_KEYS.has(key) ? [...NOZZLES, MAWP] : [MAWP];
    case 'bowl':
      return key === 'suction_bell' ? [['od_mm', 'Bell Diameter', 'mm']] : [['od_mm', 'Bowl O.D.', 'mm'], MAWP];
    case 'impeller':
      return [['diameter_mm', 'Diameter', 'mm'], ['eye_dia_mm', 'Eye Diameter', 'mm'], ['vane_count', 'Vane Count', null]];
    case 'propeller':
      return [['diameter_mm', 'Diameter', 'mm'], ['vane_count', 'Blade Count', null]];
    case 'wear_ring_stationary':
    case 'wear_ring_rotating':
      return RING;
    case 'sleeve':
    case 'liner':
    case 'bearing_product':
    case 'bearing_lineshaft':
    case 'bearing_enclosed':
      return BORE_OD_LENGTH;
    case 'shaft':
    case 'shaft_wetted':
      return [['diameter_mm', 'Shaft Diameter', 'mm'], ['length_mm', 'Shaft Length', 'mm']];
    case 'bearing_rolling':
    case 'bearing_rolling_or_sleeve':
    case 'bearing_sleeve_or_rolling':
      return [['bore_dia_mm', 'Bore Diameter', 'mm'], ['od_mm', 'O.D.', 'mm'], ['width_mm', 'Width', 'mm']];
    case 'bearing_housing':
      return [['bore_dia_mm', 'Bore Diameter', 'mm'], ['od_mm', 'O.D.', 'mm']];
    default:
      return [];
  }
}

export const v41PropertyDefs: Record<string, PropDef[]> = {};
for (const def of v41ComponentDefinitions) {
  const list = (v41PropertyDefs[def.hiTypeCode] ??= []);
  for (const [propertyKey, displayName, unit] of propsFor(def.hiTypeCode, def.componentKey)) {
    list.push([def.componentKey, propertyKey, displayName, unit, 'number']);
  }
}
