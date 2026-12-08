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
  if (!company || (!company.logoDataUrl && !company.name && !company.contactLine)) return null;
  return (
    <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4 print:flex-row print:items-center print:justify-between print:gap-4 pb-3 mb-3 border-b border-zinc-200">
      {company.logoDataUrl
        ? <img src={company.logoDataUrl} alt={company.name ? `${company.name} logo` : 'Company logo'} className="max-h-12 max-w-[220px] object-contain" />
        : <span className="text-base font-semibold text-zinc-900">{company.name}</span>}
      <div className="min-w-0 sm:text-right print:text-right text-[11px] leading-snug text-zinc-600">
        {company.logoDataUrl && company.name && <div className="text-[12px] font-medium text-zinc-900">{company.name}</div>}
        {company.contactLine && <div className="break-words">{company.contactLine}</div>}
      </div>
    </div>
  );
}
