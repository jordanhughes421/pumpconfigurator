import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

export interface Crumb {
  label: ReactNode;
  /** Leave out for the page you are on. */
  to?: string;
  state?: unknown;
}

/**
 * The trail from a top-level area to the page you are on, the same on every
 * page below the header: Projects › Job › P-101A › Data sheet. The last item is
 * the current page. A crumb can be any element, such as the pump switcher.
 * Hidden when printing.
 */
export function Breadcrumbs({ items, className = '' }: { items: (Crumb | ReactNode)[]; className?: string }) {
  return (
    <nav aria-label="Breadcrumb" className={`print:hidden mb-4 ${className}`}>
      <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-ink-muted min-w-0">
        {items.map((item, i) => {
          const last = i === items.length - 1;
          const crumb = isCrumb(item) ? item : null;
          return (
            <li key={i} className="flex items-center gap-x-1.5 min-w-0">
              {i > 0 && <span aria-hidden="true" className="text-line-strong">›</span>}
              {!crumb ? (item as ReactNode)
                : crumb.to && !last
                  ? <Link to={crumb.to} state={crumb.state} className="truncate max-w-[16rem] hover:text-ink hover:underline max-sm:py-1">{crumb.label}</Link>
                  : <span aria-current={last ? 'page' : undefined} className={`truncate max-w-[16rem] ${last ? 'text-ink-soft' : ''}`}>{crumb.label}</span>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function isCrumb(x: unknown): x is Crumb {
  return !!x && typeof x === 'object' && 'label' in (x as object) && !('$$typeof' in (x as object));
}
