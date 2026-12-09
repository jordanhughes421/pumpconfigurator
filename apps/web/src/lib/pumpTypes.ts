import { useEffect, useState } from 'react';
import { apiGet } from './api';

// Pump types for pickers and badges: the 18 standard HI types and the custom types
// made from them (Catalog, Pump types). Loaded once per page load; call
// refreshPumpTypes() after a change.

export interface StandardPumpType { code: string; parts: number; families: number }
export interface CustomPumpType { code: string; name: string; base_type_code: string; description: string | null; parts: number; families: number }
export interface PumpTypeList { standard: StandardPumpType[]; custom: CustomPumpType[] }

let cache: PumpTypeList | null = null;
let pending: Promise<PumpTypeList> | null = null;
const listeners = new Set<(l: PumpTypeList) => void>();

export function refreshPumpTypes(): Promise<PumpTypeList> {
  pending = apiGet<PumpTypeList>('/api/pump-types').then(l => {
    cache = l;
    listeners.forEach(fn => fn(l));
    return l;
  }).finally(() => { pending = null; });
  return pending;
}

export function usePumpTypes(): PumpTypeList | null {
  const [list, setList] = useState<PumpTypeList | null>(cache);
  useEffect(() => {
    listeners.add(setList);
    if (!cache && !pending) refreshPumpTypes().catch(() => {});
    return () => { listeners.delete(setList); };
  }, []);
  return list;
}
