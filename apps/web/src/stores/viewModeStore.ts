import { create } from 'zustand';

/**
 * How much the app shows. "sales" is the Simple view, and the default: the
 * guided path (pick, configure, print, quote) with engineering detail folded
 * away. "engineering" is Full detail: every check, curve tool and catalog tab.
 * A view preference kept on this device, not a permission: nothing is locked.
 */
export type ViewMode = 'sales' | 'engineering';

/** What the views are called on screen. */
export const VIEW_LABELS: Record<ViewMode, string> = { sales: 'Simple', engineering: 'Full detail' };

// A new key: when Simple became the default everyone started there once, whatever they had picked before.
const KEY = 'magnum-opus.view';

function initial(): ViewMode {
  try { return localStorage.getItem(KEY) === 'engineering' ? 'engineering' : 'sales'; } catch { return 'sales'; }
}

export const useViewMode = create<{ mode: ViewMode; setMode: (m: ViewMode) => void }>((set) => ({
  mode: initial(),
  setMode: (mode) => {
    try { localStorage.setItem(KEY, mode); } catch { /* private browsing: keep it for this visit */ }
    set({ mode });
  },
}));

/** True in the Simple view. */
export function useSalesView(): boolean {
  return useViewMode(s => s.mode) === 'sales';
}
