import { create } from 'zustand';
import { apiPost } from '../lib/api';
import type { DutyPoint, SiteConstraints, PumpCandidate, CertificationCode } from '@magnum-opus/shared';

interface SelectionState {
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

  setDutyPoint: (duty: Partial<DutyPoint>) => void;
  setConstraints: (constraints: Partial<SiteConstraints>) => void;
  searchPumps: (certifications: CertificationCode[]) => Promise<void>;
  selectPump: (sizeId: string) => void;
  clearSelection: () => void;
}

export const useSelectionStore = create<SelectionState>((set, get) => ({
  dutyPoint: { flow_m3h: 100, head_m: 50, npsha_m: 8, fluid_sg: 1.0, fluid_viscosity_cst: 1.0, fluid_temperature_c: 20, fluid_type: 'water' },
  constraints: { hi_type_codes: [], vfd: false },
  candidates: [],
  selectedSizeId: null,
  isSearching: false,
  searchedDuty: null,
  searchedConstraints: null,
  error: null,

  setDutyPoint: (duty) => set({ dutyPoint: { ...get().dutyPoint, ...duty } }),
  setConstraints: (constraints) => set({ constraints: { ...get().constraints, ...constraints } }),

  searchPumps: async (certifications) => {
    const duty = { ...get().dutyPoint };
    const constraints = { ...get().constraints };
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
        },
      });
      set({ candidates, isSearching: false, searchedDuty: duty, searchedConstraints: constraints });
    } catch (err: any) {
      set({ error: err.message, isSearching: false });
    }
  },

  selectPump: (sizeId) => set({ selectedSizeId: sizeId }),
  clearSelection: () => set({ candidates: [], selectedSizeId: null, searchedDuty: null, searchedConstraints: null }),
}));
