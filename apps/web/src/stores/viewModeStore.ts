import { create } from 'zustand';

/**
 * How much the app shows. "sales" is the guided path: pick, configure, print,
 * quote, with the engineering detail folded away. "engineering" shows it all.
 * A view preference kept on this device, not a permission: nothing is locked.
 */
export type ViewMode = 'sales' | 'engineering';

const KEY = 'magnum-opus.viewMode';

function initial(): ViewMode {
  try { return localStorage.getItem(KEY) === 'sales' ? 'sales' : 'engineering'; } catch { return 'engineering'; }
}

export const useViewMode = create<{ mode: ViewMode; setMode: (m: ViewMode) => void }>((set) => ({
  mode: initial(),
  setMode: (mode) => {
    try { localStorage.setItem(KEY, mode); } catch { /* private browsing: keep it for this visit */ }
    set({ mode });
  },
}));

/** True in the guided sales view. */
export function useSalesView(): boolean {
  return useViewMode(s => s.mode) === 'sales';
}

/** False until the person has picked a view on this device; the role then sets the starting view. */
export function hasChosenViewMode(): boolean {
  try { return localStorage.getItem(KEY) !== null; } catch { return true; }
}
