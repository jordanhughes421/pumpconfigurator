import type { ReactNode } from 'react';
import { humanize } from '../lib/labels';
import type { UnitFormat } from '../lib/units';
import { SheetBrand } from './SheetBrand';

// The pieces every printable sheet is made of: data sheet, bill of materials,
// quotation, system, test, life cycle cost, pump schedule and order pack.
// Their look on screen and paper is in the "Printable sheets" part of index.css.

const EMPTY = new Set(['', '—', '--', 'Not selected', 'Not given']);

/** One fact of the title block. An empty one shows as "Not set" on screen and is left out in print. */
export type SheetFact = [label: string, value: string | null | undefined];

/** Company, what the sheet is, what it is about, and a ruled row of facts. */
export function SheetHead({ kind, title, sub, facts, brand = <SheetBrand /> }: {
  kind: string; title: string; sub?: ReactNode; facts: SheetFact[]; brand?: ReactNode;
}) {
  return (
    <>
      {brand}
      <header>
        <p className="text-sm font-semibold text-brand">{kind}</p>
        <h1 className="break-words text-xl font-bold sm:text-2xl print:text-2xl">{title}</h1>
        {sub && <div className="mt-0.5 break-words text-ink-soft">{sub}</div>}
        <div className="mt-3 overflow-hidden border-b border-t-[3px] border-b-line-strong border-t-brand-dark print:mt-2">
          <dl className="sheet-facts">
            {facts.map(([label, value]) => {
              const empty = !value || EMPTY.has(value);
              return (
                <div key={label} className={empty ? 'print:hidden' : value.length > 22 ? 'sheet-fact-long' : ''}>
                  <dt className="text-xs text-ink-muted">{label}</dt>
                  <dd className={`${value && value.length < 14 ? 'whitespace-nowrap' : 'break-words'} ${empty ? 'text-ink-muted' : 'font-semibold'}`}>{empty ? 'Not set' : value}</dd>
                </div>
              );
            })}
          </dl>
        </div>
      </header>
    </>
  );
}

export function SheetSection({ title, className = '', children }: { title: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`sheet-section break-inside-avoid ${className}`}>
      <h2 className="sheet-heading">{title}</h2>
      {children}
    </section>
  );
}

/** A label and its value. `wrap` lets a long label wrap and keeps the value on one line. */
export function SheetRow({ label, value, wrap }: { label: string; value: string; wrap?: boolean }) {
  return (
    <div className="sheet-row">
      <span className={`text-ink-muted ${wrap || label.length > 28 ? 'min-w-0' : 'shrink-0'}`}>{label}</span>
      <span className={`text-right ${wrap || value.length <= 14 ? 'shrink-0' : 'min-w-0 break-words'} ${EMPTY.has(value) ? 'text-ink-muted' : 'font-semibold'}`}>{value}</span>
    </div>
  );
}

/** Something the reader must know, said in the sheet without a box: a bold lead, then the rest. */
export function SheetNotice({ lead, children }: { lead?: string; children?: ReactNode }) {
  return (
    <div className="mt-3 text-ink-soft">
      {lead && <strong className="font-semibold text-warn">{lead}</strong>}{lead && children ? ' ' : ''}{children}
    </div>
  );
}

/** The figure a sheet adds up to. */
export function SheetTotal({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mt-1.5 flex items-baseline justify-between gap-4 border-y-2 border-brand-dark py-1.5 text-lg font-bold print:py-1">
      <dt>{label}</dt>
      {children}
    </div>
  );
}

export function SheetSubtotal({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 py-0.5">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

/** What is offered on one line of a quotation, for the seller's and the customer's copy alike. */
export function QuotedPump({ line: l, u, children }: {
  line: {
    tag: string | null; service: string | null; model_code: string; size: string; hi_type_code: string;
    duty_flow_m3h: number; duty_head_m: number; impeller_trim_mm: number | null; speed_rpm: number | null;
    motor: string | null; motor_power_kw: number | null; drive?: string | null; construction: string | null;
    seal_type: string | null; lead_time_weeks?: number | null;
  };
  u: UnitFormat;
  children?: ReactNode;
}) {
  // A short fact shares its line with the next; a long one has its own
  const facts: [string, string | null | false | undefined, long?: true][] = [
    ['Duty', `${u.fmt(l.duty_flow_m3h, 'flow')} at ${u.fmt(l.duty_head_m, 'head')}`],
    ['Impeller', [l.impeller_trim_mm ? u.fmt(l.impeller_trim_mm, 'length') : null, l.speed_rpm ? `${l.speed_rpm} rpm` : null].filter(Boolean).join(', ')],
    ['Construction', l.construction, true],
    ['Motor', l.motor_power_kw != null && `${u.fmt(l.motor_power_kw, 'power', u.system === 'us' ? 0 : 1)}${l.motor ? `, ${l.motor}` : ''}`, true],
    ['Drive', l.drive && `Variable speed drive ${l.drive}`, true],
    ['Seal', l.seal_type && humanize(l.seal_type)],
    ['Lead time', l.lead_time_weeks != null && `${l.lead_time_weeks} week${l.lead_time_weeks === 1 ? '' : 's'}`],
  ];
  return (
    <>
      <div className="font-bold">{l.tag ? `${l.tag}, ` : ''}{l.model_code}</div>
      <div className="text-ink-soft">{[l.service, `size ${l.size}`, `type ${l.hi_type_code}`].filter(Boolean).join(', ')}</div>
      <dl className="mt-1.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 sm:grid-cols-[auto_auto_auto_minmax(0,1fr)] print:mt-1 print:grid-cols-[auto_auto_auto_minmax(0,1fr)] print:gap-y-0">
        {facts.filter(([, v]) => v).map(([k, v, long]) => (
          <div key={k} className="contents">
            <dt className="text-ink-muted">{k}</dt>
            <dd className={`break-words ${long ? 'sm:col-span-3 print:col-span-3' : 'sm:whitespace-nowrap sm:pr-3 print:whitespace-nowrap'}`}>{v}</dd>
          </div>
        ))}
      </dl>
      {children}
    </>
  );
}
