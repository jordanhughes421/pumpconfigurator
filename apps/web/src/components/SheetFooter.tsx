import type { ReactNode } from 'react';
import { useCompanyStore } from '../stores/companyStore';

/**
 * The closing block of every printable sheet: the sheet's own note, then one
 * line naming the document and who issued it. Page numbers come from the
 * print styles in index.css.
 */
export function SheetFooter({ document: doc, reference, children }: {
  /** What the sheet is, e.g. "Pump data sheet". */
  document: string;
  /** What it is about, e.g. the model code and tag. */
  reference?: string | null;
  children?: ReactNode;
}) {
  const company = useCompanyStore(s => s.company);
  const date = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  return (
    <footer className="mt-5 pt-2 border-t border-line-strong text-xs leading-snug text-ink-muted">
      {children && <p>{children}</p>}
      <p className="mt-1.5 flex flex-wrap justify-between gap-x-4 text-ink-muted print:text-ink-muted">
        <span className="min-w-0 break-words">{[company?.name, doc, reference].filter(Boolean).join(' · ')}</span>
        <span>{date}</span>
      </p>
    </footer>
  );
}
