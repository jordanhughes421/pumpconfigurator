import { create } from 'zustand';
import { apiGet, apiPut } from '../lib/api';

/** Company details and logo shown on printed documents. */
export interface Company { name: string | null; contactLine: string | null; logoDataUrl: string | null }

interface CompanyState {
  company: Company | null;
  loaded: boolean;
  /** Loads once; later calls reuse the result. */
  load: () => Promise<void>;
  save: (patch: { name?: string | null; contact_line?: string | null; logo_data_url?: string | null }) => Promise<void>;
}

let pending: Promise<void> | null = null;

export const useCompanyStore = create<CompanyState>((set) => ({
  company: null,
  loaded: false,
  load: () => {
    if (!pending) {
      pending = apiGet<Company>('/api/settings/company')
        .then(company => set({ company, loaded: true }))
        // A sheet still prints without the company block; try again on the next page.
        .catch(() => { pending = null; set({ loaded: true }); });
    }
    return pending;
  },
  save: async (patch) => {
    const company = await apiPut<Company>('/api/settings/company', patch);
    set({ company, loaded: true });
  },
}));
