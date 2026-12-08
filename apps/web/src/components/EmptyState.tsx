import type { ReactNode } from 'react';

/**
 * The one look for "nothing here yet": what this place is for, and the next
 * step. Used wherever a list can be empty on first run.
 */
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="p-5 border border-zinc-800 rounded-lg bg-zinc-900 text-sm">
      <p className="text-zinc-200 font-medium">{title}</p>
      {children && <div className="mt-1 text-zinc-400 space-y-2">{children}</div>}
      {action && <div className="mt-4 flex flex-wrap gap-2">{action}</div>}
    </div>
  );
}

/** Button and link styles for the action of an empty state. */
export const emptyPrimary = 'inline-block px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded hover:bg-blue-500';
export const emptySecondary = 'inline-block px-4 py-2 text-sm font-medium rounded border border-zinc-700 text-zinc-200 hover:bg-zinc-800';
