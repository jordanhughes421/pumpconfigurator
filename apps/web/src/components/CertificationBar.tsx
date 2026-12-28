import { useState } from 'react';
import { CERTIFICATION_CODES, type CertificationCode } from '@magnum-opus/shared';
import { useProjectStore } from '../stores/projectStore';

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

/** Every certification as a checkbox with its name, for the project page and a new project. */
export function CertificationChoices({ chosen, onToggle }: { chosen: CertificationCode[]; onToggle: (code: CertificationCode) => void }) {
  return (
    <div className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
      {CERTIFICATION_CODES.map(code => {
        const [name, what] = (CERT_NAMES[code] || code).split(' — ');
        return (
          <label key={code} className="flex cursor-pointer items-start gap-2.5 py-1.5 text-sm text-ink">
            <input type="checkbox" checked={chosen.includes(code)} onChange={() => onToggle(code)} className="mt-[3px] h-4 w-4 shrink-0" />
            <span className="min-w-0">
              {name}
              {what && <span className="block text-xs text-ink-muted">{what}</span>}
            </span>
          </label>
        );
      })}
    </div>
  );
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
    <div>
      {/* Closed, the bar shows only what the project requires. */}
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm text-ink-soft">
        <span>Certifications:</span>
        {active.length === 0 && <span>none required</span>}
        {active.map((code, i) => (
          <span key={code} title={CERT_NAMES[code] || code} className="font-semibold text-ink">
            {code}{i < active.length - 1 ? ',' : ''}
          </span>
        ))}
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
          aria-controls="certification-choices"
          className="link px-1 max-sm:py-2"
        >
          {open ? 'Done' : active.length === 0 ? 'Add' : 'Change'}
        </button>
      </p>
      {open && (
        <div id="certification-choices" className="card mt-2 p-4 sm:p-5">
          <p className="mb-2 text-sm text-ink-soft">
            These apply to every pump of the project. Choosing one narrows the materials and motors offered.
          </p>
          <CertificationChoices chosen={activeCerts} onToggle={toggle} />
        </div>
      )}
    </div>
  );
}
