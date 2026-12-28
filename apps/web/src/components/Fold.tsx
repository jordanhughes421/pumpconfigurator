import type { ReactNode } from 'react';
import { useSalesView } from '../stores/viewModeStore';

/**
 * A section most people do not need, behind its title. Closed in the Simple
 * view and open in Full detail. `note` says what is inside, or what is chosen,
 * so nobody has to open it to find out. `open` overrides the view, for a
 * section that needs attention.
 */
export function Fold({ title, note, open, className = '', children }: {
  title: string; note?: ReactNode; open?: boolean; className?: string; children: ReactNode;
}) {
  const simple = useSalesView();
  return (
    <details open={open ?? !simple} className={`fold group card print:hidden ${className}`}>
      <summary className="flex cursor-pointer select-none list-none flex-wrap items-baseline gap-x-3 gap-y-0.5 rounded-lg px-4 py-3 sm:px-5 [&::-webkit-details-marker]:hidden">
        <h2 className="text-base font-semibold text-ink">
          <svg aria-hidden="true" viewBox="0 0 8 12" className="mr-2.5 inline-block h-3 w-2 text-ink-muted transition-transform group-open:rotate-90">
            <path d="M1.5 1.5 6 6l-4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {title}
        </h2>
        {note && <span className="min-w-0 text-sm text-ink-muted">{note}</span>}
      </summary>
      <div className="px-4 pb-4 sm:px-5 sm:pb-5">{children}</div>
    </details>
  );
}
