import type { ReactNode } from 'react';

/**
 * The one look for "nothing here yet": what this place is for, and the next
 * step. Used wherever a list can be empty on first run.
 */
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="card p-5 text-sm sm:p-6">
      <p className="text-lg font-semibold text-ink">{title}</p>
      {children && <div className="mt-1.5 max-w-2xl space-y-2 text-ink-soft">{children}</div>}
      {action && <div className="mt-5 flex flex-wrap gap-2">{action}</div>}
    </div>
  );
}

/** Button and link styles for the action of an empty state. */
export const emptyPrimary = 'btn btn-primary';
export const emptySecondary = 'btn';
