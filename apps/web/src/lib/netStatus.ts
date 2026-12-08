import { create } from 'zustand';

/** Requests still pending after this long are reported as slow (cold server start). */
const SLOW_AFTER_MS = 3000;
const NOTICE_MS = 7000;

export interface Notice { id: number; text: string }

interface NetState {
  /** At least one request has been pending longer than SLOW_AFTER_MS. */
  slow: boolean;
  notices: Notice[];
  dismiss: (id: number) => void;
}

export const useNetStatus = create<NetState>((set) => ({
  slow: false,
  notices: [],
  dismiss: (id) => set((s) => ({ notices: s.notices.filter((n) => n.id !== id) })),
}));

const pending = new Set<number>();
let nextId = 1;

/** Call when a request starts; call the returned function when it settles. */
export function trackRequest(): () => void {
  const id = nextId++;
  const timer = setTimeout(() => {
    pending.add(id);
    useNetStatus.setState({ slow: true });
  }, SLOW_AFTER_MS);
  return () => {
    clearTimeout(timer);
    if (pending.delete(id) && pending.size === 0) useNetStatus.setState({ slow: false });
  };
}

/** Show a short-lived error message. Identical messages are not stacked. */
export function notifyError(text: string): void {
  const { notices } = useNetStatus.getState();
  if (notices.some((n) => n.text === text)) return;
  const id = nextId++;
  useNetStatus.setState({ notices: [...notices, { id, text }].slice(-3) });
  setTimeout(() => useNetStatus.getState().dismiss(id), NOTICE_MS);
}
