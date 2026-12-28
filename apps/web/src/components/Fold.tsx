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
    <details open={open ?? !simple} className={`fold group rounded-lg border border-line bg-white print:hidden ${className}`}>
      <summary className="flex cursor-pointer select-none list-none flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <h2 className="text-sm font-semibold text-ink">
          <span aria-hidden="true" className="mr-2 inline-block text-ink-muted transition-transform group-open:rotate-90">{'\u203A'}</span>
          {title}
        </h2>
        {note && <span className="min-w-0 text-xs text-ink-muted">{note}</span>}
      </summary>
      <div className="px-4 pb-4">{children}</div>
    </details>
  );
}
