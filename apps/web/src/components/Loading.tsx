import type { ReactNode } from 'react';
import { ImpellerSpinner } from './Impeller';

/**
 * A page or section on its way: a turning impeller with a word on what is loading,
 * and blocks where the content will be. It waits a moment, so a quick answer never
 * flashes it. `blocks={0}` leaves out the blocks for a small spot.
 */
export function Loading({ children, blocks = 3 }: { children: ReactNode; blocks?: number }) {
  return (
    <div role="status" className="anim-late">
      <p className="flex items-center gap-2 text-sm text-ink-muted"><ImpellerSpinner />{children}</p>
      {blocks > 0 && (
        <div aria-hidden="true" className="mt-4 space-y-3">
          {Array.from({ length: blocks }, (_, i) => <div key={i} className="skeleton h-16 rounded-lg" style={{ opacity: 1 - i / (blocks + 1) }} />)}
        </div>
      )}
    </div>
  );
}
