import { useMemo } from 'react';
import { create } from 'zustand';

/**
 * Display units. Everything is stored, sent to the API and computed in metric
 * (m³/h, m, kW, mm, °C, bar, kg/m³, mm², kg); this module only converts for display and input.
 */
export type UnitSystem = 'metric' | 'us';
export type Quantity = 'flow' | 'head' | 'power' | 'length' | 'temp' | 'pressure' | 'density' | 'area' | 'mass' | 'energy' | 'viscosity' | 'velocity' | 'surface';

interface UnitDef { label: string; k: number; offset: number; digits: number }

const UNITS: Record<Quantity, Record<UnitSystem, UnitDef>> = {
  flow: { metric: { label: 'm³/h', k: 1, offset: 0, digits: 1 }, us: { label: 'gpm', k: 4.402868, offset: 0, digits: 0 } },
  head: { metric: { label: 'm', k: 1, offset: 0, digits: 1 }, us: { label: 'ft', k: 3.28084, offset: 0, digits: 1 } },
  power: { metric: { label: 'kW', k: 1, offset: 0, digits: 1 }, us: { label: 'hp', k: 1.34102, offset: 0, digits: 1 } },
  length: { metric: { label: 'mm', k: 1, offset: 0, digits: 0 }, us: { label: 'in', k: 1 / 25.4, offset: 0, digits: 2 } },
  temp: { metric: { label: '°C', k: 1, offset: 0, digits: 0 }, us: { label: '°F', k: 1.8, offset: 32, digits: 0 } },
  pressure: { metric: { label: 'bar', k: 1, offset: 0, digits: 1 }, us: { label: 'psi', k: 14.50377, offset: 0, digits: 0 } },
  density: { metric: { label: 'kg/m³', k: 1, offset: 0, digits: 0 }, us: { label: 'lb/ft³', k: 0.0624280, offset: 0, digits: 1 } },
  area: { metric: { label: 'mm²', k: 1, offset: 0, digits: 0 }, us: { label: 'in²', k: 1 / 645.16, offset: 0, digits: 2 } },
  // Wetted surface of a part: too large for mm²
  surface: { metric: { label: 'cm²', k: 1, offset: 0, digits: 0 }, us: { label: 'in²', k: 1 / 6.4516, offset: 0, digits: 1 } },
  // Electrical energy is billed in kWh in both systems
  energy: { metric: { label: 'kWh', k: 1, offset: 0, digits: 0 }, us: { label: 'kWh', k: 1, offset: 0, digits: 0 } },
  // Kinematic viscosity is given in centistokes in both systems
  viscosity: { metric: { label: 'cSt', k: 1, offset: 0, digits: 1 }, us: { label: 'cSt', k: 1, offset: 0, digits: 1 } },
  velocity: { metric: { label: 'm/s', k: 1, offset: 0, digits: 1 }, us: { label: 'ft/s', k: 3.28084, offset: 0, digits: 1 } },
  mass: { metric: { label: 'kg', k: 1, offset: 0, digits: 0 }, us: { label: 'lb', k: 2.204623, offset: 0, digits: 0 } },
};

/**
 * The quantity behind a free-text metric unit, for admin-defined properties
 * ("mm", "bar", "C"). Unknown units return null and are shown as entered.
 */
export function quantityForUnit(unit: string | null | undefined): Quantity | null {
  const key = (unit ?? '').trim().toLowerCase().replace(/\s/g, '').replace('^', '').replace('3', '³').replace('2', '²').replace('°', '').replace('deg', '');
  const map: Record<string, Quantity> = {
    mm: 'length', m: 'head', kw: 'power', bar: 'pressure', c: 'temp', 'm³/h': 'flow', 'kg/m³': 'density', 'mm²': 'area', kg: 'mass',
  };
  return map[key] ?? null;
}

const STORAGE_KEY = 'magnum-opus.units';

function initialSystem(): UnitSystem {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'us' ? 'us' : 'metric';
  } catch {
    return 'metric';
  }
}

export const useUnitStore = create<{ system: UnitSystem; setSystem: (s: UnitSystem) => void }>((set) => ({
  system: initialSystem(),
  setSystem: (system) => {
    try { localStorage.setItem(STORAGE_KEY, system); } catch { /* private mode: keep in memory only */ }
    set({ system });
  },
}));

export interface UnitFormat {
  system: UnitSystem;
  /** Unit label, e.g. "gpm". */
  label: (q: Quantity) => string;
  /** Multiplier from metric to the display unit (not meaningful for temperature); 1 for 'none'. */
  factor: (q: Quantity | 'none') => number;
  /** Metric value to display value. */
  to: (v: number, q: Quantity) => number;
  /** Display value back to metric. */
  from: (v: number, q: Quantity) => number;
  /** Converted number as text, without the unit. */
  num: (v: number | null | undefined, q: Quantity, digits?: number) => string;
  /** Converted number with its unit, e.g. "440 gpm". */
  fmt: (v: number | null | undefined, q: Quantity, digits?: number) => string;
  /**
   * A stored value as text without forced decimals: unchanged in metric, four
   * significant figures in US units. For catalog and geometry values whose
   * precision varies (4.5 mm, 15660 mm²).
   */
  plain: (v: number | string | null | undefined, q: Quantity) => string;
  /** `plain` with the unit, e.g. "7.087 in"; "--" when there is no value. */
  val: (v: number | string | null | undefined, q: Quantity) => string;
}

export function unitFormat(system: UnitSystem): UnitFormat {
  const def = (q: Quantity) => UNITS[q][system];
  const to = (v: number, q: Quantity) => v * def(q).k + def(q).offset;
  const from = (v: number, q: Quantity) => (v - def(q).offset) / def(q).k;
  const num = (v: number | null | undefined, q: Quantity, digits?: number) =>
    v == null || isNaN(Number(v)) ? '--' : to(Number(v), q).toFixed(digits ?? def(q).digits);
  const plain = (v: number | string | null | undefined, q: Quantity) => {
    if (v == null || v === '' || isNaN(Number(v))) return '';
    return system === 'metric' ? String(Number(v)) : String(Number(to(Number(v), q).toPrecision(4)));
  };
  return {
    system,
    plain,
    val: (v, q) => { const t = plain(v, q); return t === '' ? '--' : `${t} ${def(q).label}`; },
    label: (q) => def(q).label,
    factor: (q) => (q === 'none' ? 1 : def(q).k),
    to, from, num,
    fmt: (v, q, digits) => {
      const n = num(v, q, digits);
      return n === '--' ? n : `${n} ${def(q).label}`;
    },
  };
}

/** Converters and labels for the unit system currently selected in the header. */
export function useUnits(): UnitFormat {
  const system = useUnitStore((s) => s.system);
  return useMemo(() => unitFormat(system), [system]);
}
