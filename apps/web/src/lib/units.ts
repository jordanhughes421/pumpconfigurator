import { create } from 'zustand';

/**
 * Display units. Everything is stored, sent to the API and computed in metric
 * (m³/h, m, kW, mm, °C); this module only converts for display and input.
 */
export type UnitSystem = 'metric' | 'us';
export type Quantity = 'flow' | 'head' | 'power' | 'length' | 'temp';

interface UnitDef { label: string; k: number; offset: number; digits: number }

const UNITS: Record<Quantity, Record<UnitSystem, UnitDef>> = {
  flow: { metric: { label: 'm³/h', k: 1, offset: 0, digits: 1 }, us: { label: 'gpm', k: 4.402868, offset: 0, digits: 0 } },
  head: { metric: { label: 'm', k: 1, offset: 0, digits: 1 }, us: { label: 'ft', k: 3.28084, offset: 0, digits: 1 } },
  power: { metric: { label: 'kW', k: 1, offset: 0, digits: 1 }, us: { label: 'hp', k: 1.34102, offset: 0, digits: 1 } },
  length: { metric: { label: 'mm', k: 1, offset: 0, digits: 0 }, us: { label: 'in', k: 1 / 25.4, offset: 0, digits: 2 } },
  temp: { metric: { label: '°C', k: 1, offset: 0, digits: 0 }, us: { label: '°F', k: 1.8, offset: 32, digits: 0 } },
};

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
  /** Multiplier from metric to the display unit (not meaningful for temperature). */
  factor: (q: Quantity) => number;
  /** Metric value to display value. */
  to: (v: number, q: Quantity) => number;
  /** Display value back to metric. */
  from: (v: number, q: Quantity) => number;
  /** Converted number as text, without the unit. */
  num: (v: number | null | undefined, q: Quantity, digits?: number) => string;
  /** Converted number with its unit, e.g. "440 gpm". */
  fmt: (v: number | null | undefined, q: Quantity, digits?: number) => string;
}

export function unitFormat(system: UnitSystem): UnitFormat {
  const def = (q: Quantity) => UNITS[q][system];
  const to = (v: number, q: Quantity) => v * def(q).k + def(q).offset;
  const from = (v: number, q: Quantity) => (v - def(q).offset) / def(q).k;
  const num = (v: number | null | undefined, q: Quantity, digits?: number) =>
    v == null || isNaN(Number(v)) ? '--' : to(Number(v), q).toFixed(digits ?? def(q).digits);
  return {
    system,
    label: (q) => def(q).label,
    factor: (q) => def(q).k,
    to, from, num,
    fmt: (v, q, digits) => {
      const n = num(v, q, digits);
      return n === '--' ? n : `${n} ${def(q).label}`;
    },
  };
}

/** Converters and labels for the unit system currently selected in the header. */
export function useUnits(): UnitFormat {
  return unitFormat(useUnitStore((s) => s.system));
}
