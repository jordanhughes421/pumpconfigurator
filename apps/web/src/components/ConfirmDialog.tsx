import { useEffect, useRef } from 'react';
import { create } from 'zustand';

interface Pending {
  message: string;
  confirmLabel: string;
  resolve: (ok: boolean) => void;
}

const useConfirmStore = create<{ pending: Pending | null }>(() => ({ pending: null }));

/**
 * In-app replacement for window.confirm. Resolves true when the person
 * confirms, false on cancel, Escape or a click outside the dialog.
 */
export function confirmDialog(message: string, confirmLabel = 'Delete'): Promise<boolean> {
  return new Promise((resolve) => {
    // A second request while one is open cancels the first.
    useConfirmStore.getState().pending?.resolve(false);
    useConfirmStore.setState({ pending: { message, confirmLabel, resolve } });
  });
}

/** Mount once near the app root. */
export function ConfirmHost() {
  const pending = useConfirmStore((s) => s.pending);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<Element | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const close = (ok: boolean) => {
    pending?.resolve(ok);
    useConfirmStore.setState({ pending: null });
    if (previousFocus.current instanceof HTMLElement) previousFocus.current.focus();
  };

  useEffect(() => {
    if (!pending) return;
    previousFocus.current = document.activeElement;
    // Focus the safe choice so Enter does not delete by accident.
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close(false);
      // Keep Tab inside the dialog while it is open.
      if (e.key === 'Tab') {
        const buttons = Array.from(dialogRef.current?.querySelectorAll('button') ?? []);
        if (buttons.length === 0) return;
        const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
        e.preventDefault();
        buttons[(i + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending]);

  if (!pending) return null;
  return (
    <div
      className="anim-fade fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-3"
      onClick={() => close(false)}
    >
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-describedby="confirm-dialog-message"
        onClick={(e) => e.stopPropagation()}
        className="anim-sheet w-full max-w-sm rounded-lg border border-zinc-700 bg-zinc-900 p-4 shadow-xl"
      >
        <p id="confirm-dialog-message" className="text-sm text-zinc-100 break-words">{pending.message}</p>
        <p className="mt-1 text-xs text-zinc-500">This cannot be undone.</p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={() => close(false)}
            className="px-3 py-2 text-sm rounded bg-zinc-800 text-zinc-200 hover:bg-zinc-700 focus:outline-none focus:ring-2 focus:ring-zinc-500"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => close(true)}
            className="px-3 py-2 text-sm rounded bg-red-600 text-white hover:bg-red-500 focus:outline-none focus:ring-2 focus:ring-red-400"
          >
            {pending.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
