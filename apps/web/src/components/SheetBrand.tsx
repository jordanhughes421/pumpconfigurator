import { useEffect } from 'react';
import { useCompanyStore } from '../stores/companyStore';

/**
 * The company's logo, name and contact line at the top of a printable sheet
 * (data sheet, bill of materials, pump schedule, life cycle cost, quotes).
 * Set under Settings; renders nothing until something is entered.
 */
export function SheetBrand() {
  const { company, load } = useCompanyStore();
  useEffect(() => { load(); }, [load]);
  return company && <CompanyBlock logoDataUrl={company.logoDataUrl} name={company.name} contactLine={company.contactLine} />;
}

/** The same block from given values, for the customer's copy of a quote. */
export function CompanyBlock({ logoDataUrl, name, contactLine }: { logoDataUrl?: string | null; name?: string | null; contactLine?: string | null }) {
  if (!logoDataUrl && !name && !contactLine) return null;
  return (
    <div className="mb-6 flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4 print:mb-3 print:flex-row print:items-center print:justify-between print:gap-4">
      {logoDataUrl
        ? <img src={logoDataUrl} alt={name ? `${name} logo` : 'Company logo'} className="max-h-12 max-w-[220px] object-contain" />
        : <span className="text-lg font-bold">{name}</span>}
      <div className="min-w-0 text-xs leading-snug text-ink-muted sm:text-right print:text-right">
        {logoDataUrl && name && <div className="font-semibold text-ink">{name}</div>}
        {contactLine && <div className="break-words">{contactLine}</div>}
      </div>
    </div>
  );
}
