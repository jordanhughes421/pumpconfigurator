import { useEffect } from 'react';
import { create } from 'zustand';
import { apiGet } from '../lib/api';

/** How many special requests wait for engineering, shown on the Engineering tabs. */
const useCount = create<{ inReview: number; load: () => void }>(set => ({
  inReview: 0,
  load: () => { apiGet<{ pending: number }>('/api/special-requests?status=pending').then(d => set({ inReview: d.pending })).catch(() => {}); },
}));

/** The count, read again whenever `at` (the page) changes. Not asked for while `show` is false. */
export function useRequestsInReview(show: boolean, at: string): number {
  const { inReview, load } = useCount();
  useEffect(() => { if (show) load(); }, [show, at, load]);
  return inReview;
}

/** Call after a request was made, withdrawn or answered. */
export const refreshRequestCount = () => useCount.getState().load();
