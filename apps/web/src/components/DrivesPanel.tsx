import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiDelete, apiGet, apiPost, apiPutEdit, isEditConflict } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useUnits } from '../lib/units';
import { count } from '../lib/labels';
import { confirmDialog } from './ConfirmDialog';
import { EmptyState } from './EmptyState';

// Catalog, Drives: the variable speed drives a pump can be quoted with. A drive is
// picked for a pump on the Motor step, where it is sized against the chosen motor.

export interface Drive {
  id: string;
  manufacturer: string | null;
  model_number: string;
  power_kw: number;
  output_current_a: number;
  voltage: string;
  phase_in: number;
  enclosure: string;
  has_bypass: boolean;
  harmonic_mitigation: string | null;
  efficiency_pct: number | null;
  weight_kg: number | null;
  ul_listed: boolean;
  domestic_manufactured: boolean;
  notes: string | null;
}

const ENCLOSURES = ['NEMA 1', 'NEMA 12', 'NEMA 3R', 'NEMA 4', 'NEMA 4X', 'IP20', 'IP21', 'IP54', 'IP55', 'IP66'];
const field = 'w-full px-3 py-1.5 bg-white border border-line-strong rounded text-sm text-ink focus:outline-none focus:border-brand';

export function DrivesPanel() {
  const u = useUnits();
  const { can } = useAuth();
  const mayEdit = can('catalog');
  const [drives, setDrives] = useState<Drive[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<string | 'new' | null>(null);

  const load = () => apiGet<Drive[]>('/api/drives').then(setDrives).catch(e => setError(e.message));
  useEffect(() => { load(); }, []);

  const save = async (id: string | null, data: Record<string, unknown>) => {
    setError(null);
    try {
      if (id) await apiPutEdit(`/api/drives/${id}`, data, drives?.find(d => d.id === id)); else await apiPost('/api/drives', data);
      setEditing(null);
      await load();
    } catch (e) {
      setError((e as Error).message);
      if (isEditConflict(e)) await load();
    }
  };
  const remove = async (d: Drive) => {
    if (!(await confirmDialog(`Delete drive ${d.model_number}? Pumps that use it go back to fixed speed.`))) return;
    try { await apiDelete(`/api/drives/${d.id}`); await load(); } catch (e) { setError((e as Error).message); }
  };

  if (!drives) return <p className="text-ink-muted text-sm">{error ?? 'Loading...'}</p>;

  const s = search.trim().toLowerCase();
  const shown = drives.filter(d => !s || [d.manufacturer, d.model_number, d.enclosure, d.voltage, String(d.output_current_a)].some(v => (v ?? '').toLowerCase().includes(s)));
  const power = (kw: number) => u.fmt(kw, 'power', u.system === 'us' ? 0 : 1);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-ink-muted">{count(shown.length, 'drive')}</p>
          <input
            value={search} onChange={e => setSearch(e.target.value)} placeholder="Search drives..." aria-label="Search drives"
            className="px-3 py-1.5 bg-white border border-line-strong rounded text-sm text-ink focus:outline-none focus:border-brand w-full sm:w-64"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/catalog?tab=import" state={{ importKind: 'drives' }} className="px-3 py-1.5 bg-tone text-ink-soft text-sm rounded hover:text-ink">
            Import from Excel
          </Link>
          {mayEdit && (
            <button onClick={() => setEditing('new')} className="px-3 py-1.5 bg-brand text-white text-sm rounded hover:bg-brand-dark">New drive</button>
          )}
        </div>
      </div>
      <p className="text-xs text-ink-muted mb-4">
        Variable speed drives (VFDs). A drive is chosen for a pump on its Motor step, where it is sized on output current against the motor's full load current.
        Their prices are under <Link to="/catalog?tab=prices" className="text-brand hover:text-brand-dark">Prices</Link>.
      </p>
      {error && <p role="alert" className="mb-3 text-sm text-bad">{error}</p>}

      {editing === 'new' && <DriveForm onSave={data => save(null, data)} onCancel={() => setEditing(null)} />}

      {drives.length === 0 && editing !== 'new' ? (
        <EmptyState title="No drives yet">Add the variable speed drives you quote, or load a list from Excel under Import.</EmptyState>
      ) : (
        <>
          <div className="md:hidden space-y-2">
            {shown.map(d => (editing === d.id ? (
              <DriveForm key={d.id} initial={d} onSave={data => save(d.id, data)} onCancel={() => setEditing(null)} />
            ) : (
              <div key={d.id} className="border border-line rounded-lg bg-white p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="tabular-nums text-sm text-ink break-all">{d.model_number}</div>
                    <div className="text-xs text-ink-muted">{d.manufacturer || '-'}</div>
                  </div>
                  <div className="shrink-0 text-right text-sm text-ink-soft">
                    {d.output_current_a} A
                    <div className="text-xs text-ink-muted">{power(d.power_kw)}</div>
                  </div>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
                  <span>{d.voltage}</span><span>{d.enclosure}</span>
                  {d.harmonic_mitigation && <span>{d.harmonic_mitigation}</span>}
                </div>
                <div className="mt-2.5 flex items-center gap-2">
                  <div className="flex gap-1 mr-auto"><Flags d={d} /></div>
                  {mayEdit && <button onClick={() => setEditing(d.id)} className="px-2.5 py-1.5 text-xs bg-tone rounded text-ink-soft">Edit</button>}
                  {mayEdit && <button onClick={() => remove(d)} className="px-2.5 py-1.5 text-xs bg-tone rounded text-bad">Delete</button>}
                </div>
              </div>
            )))}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className="max-lg:whitespace-nowrap w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-ink-muted border-b border-line">
                  <th className="pb-2 pr-4">Manufacturer</th>
                  <th className="pb-2 pr-4">Model</th>
                  <th className="pb-2 pr-4 text-right">Output current</th>
                  <th className="pb-2 pr-4 text-right">Nominal power</th>
                  <th className="pb-2 pr-4">Voltage</th>
                  <th className="pb-2 pr-4">Enclosure</th>
                  <th className="pb-2 pr-4">Harmonics</th>
                  <th className="pb-2 pr-4">Flags</th>
                  <th className="pb-2"></th>
                </tr>
              </thead>
              <tbody>
                {shown.map(d => (editing === d.id ? (
                  <tr key={d.id}><td colSpan={9} className="py-2"><DriveForm initial={d} onSave={data => save(d.id, data)} onCancel={() => setEditing(null)} /></td></tr>
                ) : (
                  <tr key={d.id} className="border-b border-line hover:bg-tone/30">
                    <td className="py-2 pr-4 text-ink-soft">{d.manufacturer || '-'}</td>
                    <td className="py-2 pr-4 tabular-nums text-ink">{d.model_number}</td>
                    <td className="py-2 pr-4 text-right tabular-nums text-ink-soft">{d.output_current_a} A</td>
                    <td className="py-2 pr-4 text-right text-ink-muted">{power(d.power_kw)}</td>
                    <td className="py-2 pr-4 text-ink-muted">{d.voltage}</td>
                    <td className="py-2 pr-4 text-ink-muted">{d.enclosure}</td>
                    <td className="py-2 pr-4 text-ink-muted">{d.harmonic_mitigation || '-'}</td>
                    <td className="py-2 pr-4"><div className="flex gap-1"><Flags d={d} /></div></td>
                    <td className="py-2 text-right">
                      {mayEdit && (
                        <div className="flex gap-2 justify-end">
                          <button onClick={() => setEditing(d.id)} className="px-2 py-1 text-xs text-ink-muted hover:text-ink-soft bg-tone rounded">Edit</button>
                          <button onClick={() => remove(d)} className="px-2 py-1 text-xs text-bad hover:text-bad bg-tone rounded">Delete</button>
                        </div>
                      )}
                    </td>
                  </tr>
                )))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function Flags({ d }: { d: Drive }) {
  const chip = 'px-1 py-0.5 text-xs bg-tone text-ink-muted rounded';
  return (
    <>
      {d.has_bypass && <span className={chip}>Bypass</span>}
      {d.ul_listed && <span className={chip}>UL</span>}
      {d.domestic_manufactured && <span className={chip}>DOM</span>}
    </>
  );
}

function DriveForm({ initial, onSave, onCancel }: { initial?: Drive; onSave: (data: Record<string, unknown>) => Promise<void>; onCancel: () => void }) {
  const [f, setF] = useState({
    manufacturer: initial?.manufacturer ?? '',
    model_number: initial?.model_number ?? '',
    power_kw: initial ? String(initial.power_kw) : '',
    output_current_a: initial ? String(initial.output_current_a) : '',
    voltage: initial?.voltage ?? '480V',
    phase_in: String(initial?.phase_in ?? 3),
    enclosure: initial?.enclosure ?? 'NEMA 1',
    harmonic_mitigation: initial?.harmonic_mitigation ?? '',
    efficiency_pct: initial?.efficiency_pct != null ? String(initial.efficiency_pct) : '',
    notes: initial?.notes ?? '',
  });
  const [flags, setFlags] = useState({
    has_bypass: initial?.has_bypass ?? false,
    ul_listed: initial?.ul_listed ?? false,
    domestic_manufactured: initial?.domestic_manufactured ?? false,
  });
  const [saving, setSaving] = useState(false);
  const set = (key: keyof typeof f) => (v: string) => setF(prev => ({ ...prev, [key]: v }));
  const ready = f.model_number.trim() && f.power_kw && f.output_current_a && f.voltage.trim() && f.enclosure.trim();
  const enclosures = ENCLOSURES.includes(f.enclosure) ? ENCLOSURES : [f.enclosure, ...ENCLOSURES];

  const submit = async () => {
    if (!ready) return;
    setSaving(true);
    try {
      await onSave({
        manufacturer: f.manufacturer.trim() || null,
        model_number: f.model_number.trim(),
        power_kw: Number(f.power_kw),
        output_current_a: Number(f.output_current_a),
        voltage: f.voltage.trim(),
        phase_in: Number(f.phase_in),
        enclosure: f.enclosure,
        harmonic_mitigation: f.harmonic_mitigation.trim() || null,
        efficiency_pct: f.efficiency_pct ? Number(f.efficiency_pct) : null,
        notes: f.notes.trim() || null,
        ...flags,
      });
    } finally { setSaving(false); }
  };

  const text = (label: string, key: keyof typeof f, opts: { type?: string; placeholder?: string; autoFocus?: boolean } = {}) => (
    <label className="block">
      <span className="text-xs text-ink-muted mb-1 block">{label}</span>
      <input type={opts.type ?? 'text'} value={f[key]} onChange={e => set(key)(e.target.value)} placeholder={opts.placeholder} autoFocus={opts.autoFocus} className={field} />
    </label>
  );

  return (
    <div data-guard className="mb-4 p-4 border border-line-strong rounded-lg bg-white space-y-3 whitespace-normal">
      <h4 className="text-sm font-medium text-ink-soft">{initial ? 'Edit drive' : 'New drive'}</h4>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {text('Manufacturer', 'manufacturer', { autoFocus: true })}
        {text('Model number', 'model_number')}
        {text('Output current, normal duty (A)', 'output_current_a', { type: 'number' })}
        {text('Nominal power (kW)', 'power_kw', { type: 'number' })}
        {text('Voltage', 'voltage', { placeholder: 'e.g. 480V' })}
        <label className="block">
          <span className="text-xs text-ink-muted mb-1 block">Input phases</span>
          <select value={f.phase_in} onChange={e => set('phase_in')(e.target.value)} className={field}><option value="3">3</option><option value="1">1</option></select>
        </label>
        <label className="block">
          <span className="text-xs text-ink-muted mb-1 block">Enclosure</span>
          <select value={f.enclosure} onChange={e => set('enclosure')(e.target.value)} className={field}>
            {enclosures.map(e => <option key={e} value={e}>{e}</option>)}
          </select>
        </label>
        {text('Harmonic mitigation', 'harmonic_mitigation', { placeholder: 'e.g. 5% line reactor' })}
        {text('Efficiency (%)', 'efficiency_pct', { type: 'number' })}
        <div className="col-span-2 md:col-span-3">{text('Notes', 'notes')}</div>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        {([['has_bypass', 'With bypass'], ['ul_listed', 'UL listed'], ['domestic_manufactured', 'Made domestically']] as const).map(([key, label]) => (
          <label key={key} className="flex items-center gap-2 text-xs text-ink-muted">
            <input type="checkbox" checked={flags[key]} onChange={e => setFlags(prev => ({ ...prev, [key]: e.target.checked }))} className="rounded bg-white border-line-strong" />
            {label}
          </label>
        ))}
      </div>
      <div className="flex gap-2">
        <button onClick={submit} disabled={saving || !ready} className="px-3 py-1.5 bg-brand text-white text-sm rounded hover:bg-brand-dark disabled:opacity-50">
          {saving ? 'Saving...' : 'Save'}
        </button>
        <button onClick={onCancel} className="px-3 py-1.5 bg-tone text-ink-soft text-sm rounded hover:bg-tone-strong">Cancel</button>
      </div>
    </div>
  );
}
