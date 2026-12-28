import type { ReactNode } from 'react';

export function Input({ label, value, onChange, type = 'text', placeholder, autoFocus }: {
  label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string; autoFocus?: boolean;
}) {
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      <input
        type={type}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        autoFocus={autoFocus}
        className="field"
      />
    </label>
  );
}

export function Select({ label, value, onChange, options, labels }: {
  label: string; value: string; onChange: (v: string) => void; options: string[]; labels?: string[];
}) {
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      <select value={value} onChange={e => onChange(e.target.value)} className="field">
        {options.map((opt, i) => (
          <option key={opt} value={opt}>{labels ? labels[i] : opt}</option>
        ))}
      </select>
    </label>
  );
}

/** A tick box with its text beside it. */
export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 py-1 text-sm text-ink">
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** One choice of several that can be on together. */
export function Pick({ on, onClick, children }: { on: boolean; onClick: () => void; children: string }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={`rounded border px-3 py-1.5 text-sm ${on ? 'border-brand bg-brand-soft font-medium text-brand' : 'border-line-strong bg-white text-ink-soft hover:border-ink-muted'}`}>
      {on && <span aria-hidden="true">✓ </span>}{children}
    </button>
  );
}

/** The panel a form opens in, above or inside a list. */
export function FormPanel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div data-guard className="mb-5 space-y-4 whitespace-normal rounded-lg border border-line-strong bg-white p-4 sm:p-5">
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {children}
    </div>
  );
}

/** Above a list: how many there are, the search, and what can be done with the list. */
export function ListBar({ note, search, onSearch, label, placeholder, children }: {
  note: ReactNode; search: string; onSearch: (v: string) => void; label: string; placeholder: string; children?: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-3">
      <input type="search" value={search} onChange={e => onSearch(e.target.value)} placeholder={placeholder} aria-label={label} className="field sm:w-80" />
      <p className="text-sm text-ink-muted">{note}</p>
      <div className="flex flex-wrap items-center gap-2 sm:ml-auto">{children}</div>
    </div>
  );
}

/** Shared look of the catalog's tables. */
export const TABLE = 'w-full text-left text-sm max-lg:whitespace-nowrap';
export const HEAD = 'border-b border-line text-xs text-ink-muted [&_th]:px-3 [&_th]:py-2.5 [&_th]:font-medium first:[&_th]:pl-4';
export const ROW = 'border-b border-line last:border-0 hover:bg-ground [&_td]:px-3 [&_td]:py-2.5 first:[&_td]:pl-4';

/** A quiet action at the end of a row. */
export const ROW_ACTION = 'text-sm text-brand hover:text-brand-dark hover:underline max-md:py-2';
export const ROW_DELETE = 'text-sm text-ink-muted hover:text-bad hover:underline max-md:py-2';

/** Short facts of a row, one after another with commas. */
export function Facts({ items }: { items: (string | false | null | undefined)[] }) {
  const shown = items.filter(Boolean) as string[];
  if (shown.length === 0) return <span aria-label="None">-</span>;
  return <span className="inline-block first-letter:uppercase">{shown.map((t, i) => <span key={t}>{i > 0 && ', '}<span>{t}</span></span>)}</span>;
}
