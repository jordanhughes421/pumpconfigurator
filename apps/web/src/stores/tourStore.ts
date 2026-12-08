import { create } from 'zustand';
import type { TourDemo } from '@magnum-opus/shared';
import { apiDelete, apiPost } from '../lib/api';

// The guided tour of demo mode. Starting it asks the server for the sample project
// (built once, reused after that); the step is kept for the browser tab, so a reload
// or a wander through the app does not lose the place.

const KEY = 'magnum-opus.tour';

interface Saved { index: number; demo: TourDemo }

function saved(): Saved | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch { return null; }
}
function save(s: Saved | null) {
  try { if (s) sessionStorage.setItem(KEY, JSON.stringify(s)); else sessionStorage.removeItem(KEY); } catch { /* private mode: the tour lasts until a reload */ }
}

interface TourState {
  /** The sample data the tour walks through; null while no tour is running */
  demo: TourDemo | null;
  index: number;
  starting: boolean;
  start: () => Promise<void>;
  go: (index: number) => void;
  /** Close the tour and keep the sample data */
  end: () => void;
  /** Close the tour and remove the sample project and everything made for it */
  removeData: () => Promise<void>;
}

const initial = saved();

export const useTourStore = create<TourState>((set, get) => ({
  demo: initial?.demo ?? null,
  index: initial?.index ?? 0,
  starting: false,
  start: async () => {
    if (get().starting) return;
    set({ starting: true });
    try {
      const demo = await apiPost<TourDemo>('/api/demo', {});
      save({ index: 0, demo });
      set({ demo, index: 0 });
    } finally {
      set({ starting: false });
    }
  },
  go: (index) => {
    const { demo } = get();
    if (!demo) return;
    save({ index, demo });
    set({ index });
  },
  end: () => {
    save(null);
    set({ demo: null, index: 0 });
  },
  removeData: async () => {
    await apiDelete('/api/demo');
    get().end();
  },
}));
