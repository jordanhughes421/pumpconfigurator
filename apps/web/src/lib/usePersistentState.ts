import { useEffect, useState } from 'react';

/** useState that this browser remembers, for choices such as a list's sort order. */
export function usePersistentState<T extends string>(key: string, fallback: T, allowed?: readonly T[]): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(key) as T | null;
      return saved !== null && (!allowed || allowed.includes(saved)) ? saved : fallback;
    } catch { return fallback; }
  });
  useEffect(() => { try { localStorage.setItem(key, value); } catch { /* private mode */ } }, [key, value]);
  return [value, setValue];
}
