import { useState } from 'react';
import { CERTIFICATION_CODES, type CertificationCode } from '@magnum-opus/shared';
import { useProjectStore } from '../stores/projectStore';

const CERT_COLORS: Record<string, string> = {
  NSF61: 'blue', NSF372: 'blue', WRAS: 'blue',
  FM: 'red', UL448: 'red', NFPA20: 'red',
  ATEX: 'amber',
  BABA: 'green',
  API610: 'zinc', CRN: 'zinc', CE_PED: 'zinc',
  CMTR_31: 'slate', CMTR_32: 'slate', PMI: 'slate',
};

const CERT_NAMES: Record<string, string> = {
  NSF61: 'NSF/ANSI/CAN 61 — Drinking Water',
  NSF372: 'NSF/ANSI/CAN 372 — Lead Content',
  BABA: 'Build America, Buy America',
  FM: 'FM Approved — Fire Pump',
  UL448: 'UL 448 — Fire Pump',
  API610: 'API 610 — Process Pump',
  ATEX: 'ATEX — Explosive Atmospheres',
  NFPA20: 'NFPA 20 — Fire Pump',
  CRN: 'CRN — Canada Registration',
  CE_PED: 'CE/PED — Pressure Equipment',
  WRAS: 'WRAS — Water Regulations',
  CMTR_31: 'CMTR 3.1 — Inspection Cert',
  CMTR_32: 'CMTR 3.2 — Test Cert',
  PMI: 'PMI — Material Identification',
};

function chipClasses(color: string, active: boolean): string {
  if (!active) return 'bg-zinc-800 border-zinc-700 text-zinc-500 hover:border-zinc-500';
  switch (color) {
    case 'blue': return 'bg-blue-900/60 border-blue-700 text-blue-300';
    case 'red': return 'bg-red-900/60 border-red-700 text-red-300';
    case 'amber': return 'bg-amber-900/60 border-amber-700 text-amber-300';
    case 'green': return 'bg-green-900/60 border-green-700 text-green-300';
    default: return 'bg-zinc-700 border-zinc-600 text-zinc-300';
  }
}

interface Props {
  projectId: string;
  activeCerts: CertificationCode[];
}

export function CertificationBar({ projectId, activeCerts }: Props) {
  const updateProject = useProjectStore(s => s.updateProject);
  const [open, setOpen] = useState(false);

  const toggle = (code: CertificationCode) => {
    const next = activeCerts.includes(code)
      ? activeCerts.filter(c => c !== code)
      : [...activeCerts, code];
    updateProject(projectId, { certifications: next });
  };

  const active = CERTIFICATION_CODES.filter(code => activeCerts.includes(code));

  return (
    <div className="py-2">
      {/* Closed, the bar shows only what the project requires. */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-zinc-500 mr-0.5">Certifications</span>
        {active.length === 0 && <span className="text-xs text-zinc-400">none required</span>}
        {active.map(code => (
          <span
            key={code}
            title={CERT_NAMES[code] || code}
            className={`px-2 py-0.5 text-[11px] font-mono rounded border ${chipClasses(CERT_COLORS[code] || 'zinc', true)}`}
          >
            {code}
          </span>
        ))}
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
          aria-controls="certification-choices"
          className="px-2 py-0.5 text-[11px] rounded border border-zinc-700 text-zinc-300 hover:bg-zinc-800"
        >
          {open ? 'Done' : active.length === 0 ? 'Add' : 'Change'}
        </button>
      </div>
      {open && (
        <div id="certification-choices" className="mt-2 p-3 rounded-lg border border-zinc-800 bg-zinc-900">
          <p className="text-xs text-zinc-500 mb-2">
            These apply to every pump of the project. Choosing one narrows the materials and motors offered.
          </p>
          <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2 xl:grid-cols-3">
            {CERTIFICATION_CODES.map(code => {
              const on = activeCerts.includes(code);
              const [name, what] = (CERT_NAMES[code] || code).split(' — ');
              return (
                <label key={code} className="flex items-start gap-2 py-1 text-sm text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => toggle(code)}
                    className="mt-0.5 rounded border-zinc-600 bg-zinc-800"
                  />
                  <span className="min-w-0">
                    {name}
                    {what && <span className="block text-xs text-zinc-500">{what}</span>}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
