import { useNetStatus } from '../lib/netStatus';

/** Slow-server banner and error notices; mounted once in the app shell. */
export function NetStatus() {
  const { slow, notices, dismiss } = useNetStatus();
  if (!slow && notices.length === 0) return null;
  return (
    <div className="print:hidden fixed bottom-3 inset-x-3 sm:inset-x-auto sm:right-4 sm:w-96 z-40 space-y-2" aria-live="polite">
      {slow && (
        <div className="anim-sheet flex items-start gap-2 rounded-lg border border-line bg-white p-3 text-sm text-ink shadow-xl">
          <span className="mt-1 inline-block w-2 h-2 rounded-full bg-brand animate-pulse shrink-0" aria-hidden="true" />
          <span>
            Still working. The server may be waking up, which can take up to a minute.
          </span>
        </div>
      )}
      {notices.map((n) => (
        <div key={n.id} role="alert" className="anim-sheet flex items-start gap-2 rounded-lg border border-bad-line bg-bad-soft p-3 text-sm text-bad shadow-lg">
          <span className="min-w-0 flex-1 break-words">{n.text}</span>
          <button type="button" onClick={() => dismiss(n.id)} className="-my-1.5 -mr-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded text-bad hover:bg-white" aria-label="Dismiss">
            {'✕'}
          </button>
        </div>
      ))}
    </div>
  );
}
