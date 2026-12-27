import { create } from 'zustand';
import { apiPost } from '../lib/api';
import type { DutyPoint, SiteConstraints, PumpCandidate, CertificationCode } from '@magnum-opus/shared';

interface SelectionState {
  /** The project the form and results belong to; each project keeps its own. */
  projectId: string | null;
  dutyPoint: Partial<DutyPoint>;
  constraints: Partial<SiteConstraints>;
  candidates: PumpCandidate[];
  selectedSizeId: string | null;
  isSearching: boolean;
  /** The duty point of the last completed search; null until one has run. */
  searchedDuty: Partial<DutyPoint> | null;
  /** The constraints of that search, to tell when the form no longer matches the results. */
  searchedConstraints: Partial<SiteConstraints> | null;
  error: string | null;

  /** Switch to a project's own duty point and results (saved in this browser). */
  openProject: (projectId: string) => void;
  setDutyPoint: (duty: Partial<DutyPoint>) => void;
  setConstraints: (constraints: Partial<SiteConstraints>) => void;
  searchPumps: (certifications: CertificationCode[], api610MaterialClass?: string | null) => Promise<void>;
  selectPump: (sizeId: string) => void;
  clearSelection: () => void;
}

const DEFAULT_DUTY: Partial<DutyPoint> = { flow_m3h: 100, head_m: 50, npsha_m: 8, fluid_sg: 1.0, fluid_viscosity_cst: 1.0, fluid_temperature_c: 20, fluid_type: 'water' };
const DEFAULT_CONSTRAINTS: Partial<SiteConstraints> = { hi_type_codes: [], vfd: false };

// The form is kept for good in this browser; the results only for this tab,
// since the catalog may change and a new search is cheap.
const formKey = (projectId: string) => `mo.select.form.${projectId}`;
const resultsKey = (projectId: string) => `mo.select.results.${projectId}`;

interface SavedForm {
  dutyPoint: Partial<DutyPoint>;
  constraints: Partial<SiteConstraints>;
  searchedDuty: Partial<DutyPoint> | null;
  searchedConstraints: Partial<SiteConstraints> | null;
}

function readJson<T>(storage: () => Storage, key: string): T | null {
  try { const raw = storage().getItem(key); return raw ? JSON.parse(raw) as T : null; } catch { return null; }
}

function saveForm(s: SelectionState) {
  if (!s.projectId) return;
  const form: SavedForm = { dutyPoint: s.dutyPoint, constraints: s.constraints, searchedDuty: s.searchedDuty, searchedConstraints: s.searchedConstraints };
  try { localStorage.setItem(formKey(s.projectId), JSON.stringify(form)); } catch { /* private mode or full: kept in memory */ }
}

function saveResults(s: SelectionState) {
  if (!s.projectId) return;
  try { sessionStorage.setItem(resultsKey(s.projectId), JSON.stringify(s.candidates)); } catch { /* too large or private mode */ }
}

export const useSelectionStore = create<SelectionState>((set, get) => ({
  projectId: null,
  dutyPoint: DEFAULT_DUTY,
  constraints: DEFAULT_CONSTRAINTS,
  candidates: [],
  selectedSizeId: null,
  isSearching: false,
  searchedDuty: null,
  searchedConstraints: null,
  error: null,

  openProject: (projectId) => {
    if (get().projectId === projectId) return;
    const form = readJson<SavedForm>(() => localStorage, formKey(projectId));
    const results = readJson<PumpCandidate[]>(() => sessionStorage, resultsKey(projectId));
    const hasResults = !!results && results.length > 0 && !!form?.searchedDuty;
    set({
      projectId,
      dutyPoint: { ...DEFAULT_DUTY, ...form?.dutyPoint },
      constraints: { ...DEFAULT_CONSTRAINTS, ...form?.constraints },
      candidates: hasResults ? results! : [],
      searchedDuty: hasResults ? form!.searchedDuty : null,
      searchedConstraints: hasResults ? form!.searchedConstraints : null,
      selectedSizeId: null,
      isSearching: false,
      error: null,
    });
  },
  setDutyPoint: (duty) => { set({ dutyPoint: { ...get().dutyPoint, ...duty } }); saveForm(get()); },
  setConstraints: (constraints) => { set({ constraints: { ...get().constraints, ...constraints } }); saveForm(get()); },

  searchPumps: async (certifications, api610MaterialClass) => {
    const duty = { ...get().dutyPoint };
    const constraints = { ...get().constraints };
    const projectId = get().projectId;
    set({ isSearching: true, error: null, candidates: [] });
    try {
      const candidates = await apiPost<PumpCandidate[]>('/api/pumps/search', {
        duty,
        // Fixed speed sends the one speed, a drive sends the range; never both.
        constraints: {
          ...constraints,
          driver_speed_rpm: constraints.vfd ? undefined : constraints.driver_speed_rpm,
          speed_min_rpm: constraints.vfd ? constraints.speed_min_rpm : undefined,
          speed_max_rpm: constraints.vfd ? constraints.speed_max_rpm : undefined,
          certifications,
          api610_material_class: api610MaterialClass ?? null,
        },
      });
      // The person may have opened another project while this ran
      if (get().projectId !== projectId) return;
      set({ candidates, isSearching: false, searchedDuty: duty, searchedConstraints: constraints });
      saveForm(get());
      saveResults(get());
    } catch (err: any) {
      if (get().projectId !== projectId) return;
      set({ error: err.message, isSearching: false });
    }
  },

  selectPump: (sizeId) => set({ selectedSizeId: sizeId }),
  clearSelection: () => set({ candidates: [], selectedSizeId: null, searchedDuty: null, searchedConstraints: null }),
}));
