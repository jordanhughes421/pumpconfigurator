import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiDelete, apiGet, apiPost, apiPutEdit, isEditConflict } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useUnits } from '../lib/units';
import { count } from '../lib/labels';
import { confirmDialog } from './ConfirmDialog';
import { EmptyState } from './EmptyState';
import { useSalesView } from '../stores/viewModeStore';
import { Check, Facts, FormPanel, HEAD, ListBar, ROW, ROW_ACTION, ROW_DELETE, TABLE } from './catalog/fields';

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
const field = 'field';

export function DrivesPanel() {
  const u = useUnits();
  const simple = useSalesView();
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

  const actions = (d: Drive) => mayEdit && (
    <>
      <button onClick={() => setEditing(d.id)} className={ROW_ACTION}>Edit</button>
      <button onClick={() => remove(d)} className={ROW_DELETE}>Delete</button>
    </>
  );

  return (
    <div>
      <ListBar note={count(shown.length, 'drive')} search={search} onSearch={setSearch} label="Search drives" placeholder="Search drives...">
        <Link to="/catalog?tab=import" state={{ importKind: 'drives' }} className="btn">Import from Excel</Link>
        {mayEdit && <button onClick={() => setEditing('new')} className="btn btn-primary">New drive</button>}
      </ListBar>
      <p className="mb-4 max-w-3xl text-sm text-ink-soft">
        Variable speed drives (VFDs). A drive is chosen on a pump's Motor step, sized on output current against the motor's full load current.
        Their prices are under <Link to="/catalog?tab=prices" className="link">Prices</Link>.
      </p>
      {error && <p role="alert" className="mb-3 text-sm text-bad">{error}</p>}

      {editing === 'new' && <DriveForm onSave={data => save(null, data)} onCancel={() => setEditing(null)} />}

      {drives.length === 0 && editing !== 'new' ? (
        <EmptyState title="No drives yet">Add the variable speed drives you quote, or load a list from Excel under Import.</EmptyState>
      ) : (
        <>
          <div className="card divide-y divide-line md:hidden">
            {shown.map(d => (editing === d.id ? (
              <div key={d.id} className="p-2 pb-0"><DriveForm initial={d} onSave={data => save(d.id, data)} onCancel={() => setEditing(null)} /></div>
            ) : (
              <div key={d.id} className="px-4 pb-1.5 pt-3 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0 break-all font-medium text-ink">{d.model_number}</span>
                  <span className="shrink-0 text-ink">{d.output_current_a} A, {power(d.power_kw)}</span>
                </div>
                <p className="mt-0.5 text-ink-soft">{[d.manufacturer, d.voltage, d.enclosure, d.harmonic_mitigation].filter(Boolean).join(', ')}</p>
                <div className="flex min-h-[2rem] items-center gap-5">
                  <span className="mr-auto text-xs text-ink-muted"><Facts items={features(d)} /></span>
                  {actions(d)}
                </div>
              </div>
            )))}
          </div>
          <div className="card hidden overflow-x-auto md:block">
            <table className={TABLE}>
              <thead>
                <tr className={HEAD}>
                  <th>Model</th>
                  <th>Manufacturer</th>
                  <th className="text-right">Output current</th>
                  <th className="text-right">Nominal power</th>
                  <th className="text-right">Voltage</th>
                  <th>Enclosure</th>
                  {!simple && <th>Harmonics</th>}
                  <th>Features</th>
                  <th><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {shown.map(d => (editing === d.id ? (
                  <tr key={d.id}><td colSpan={9} className="p-3 pb-0"><DriveForm initial={d} onSave={data => save(d.id, data)} onCancel={() => setEditing(null)} /></td></tr>
                ) : (
                  <tr key={d.id} className={ROW}>
                    <td className="whitespace-nowrap font-medium text-ink">{d.model_number}</td>
                    <td className="text-ink-soft">{d.manufacturer || '-'}</td>
                    <td className="text-right text-ink">{d.output_current_a} A</td>
                    <td className="text-right text-ink-soft">{power(d.power_kw)}</td>
                    <td className="text-right text-ink-soft">{d.voltage}</td>
                    <td className="text-ink-soft">{d.enclosure}</td>
                    {!simple && <td className="text-ink-soft">{d.harmonic_mitigation || '-'}</td>}
                    <td className="text-ink-soft"><Facts items={features(d)} /></td>
                    <td><div className="flex justify-end gap-4">{actions(d)}</div></td>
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

const features = (d: Drive) => [d.has_bypass && 'Bypass', d.ul_listed && 'UL', d.domestic_manufactured && 'domestic'];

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
      <span className="field-label">{label}</span>
      <input type={opts.type ?? 'text'} value={f[key]} onChange={e => set(key)(e.target.value)} placeholder={opts.placeholder} autoFocus={opts.autoFocus} className={field} />
    </label>
  );

  return (
    <FormPanel title={initial ? 'Edit drive' : 'New drive'}>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {text('Manufacturer', 'manufacturer', { autoFocus: true })}
        {text('Model number', 'model_number')}
        {text('Output current, normal duty (A)', 'output_current_a', { type: 'number' })}
        {text('Nominal power (kW)', 'power_kw', { type: 'number' })}
        {text('Voltage', 'voltage', { placeholder: 'e.g. 480V' })}
        <label className="block">
          <span className="field-label">Input phases</span>
          <select value={f.phase_in} onChange={e => set('phase_in')(e.target.value)} className={field}><option value="3">3</option><option value="1">1</option></select>
        </label>
        <label className="block">
          <span className="field-label">Enclosure</span>
          <select value={f.enclosure} onChange={e => set('enclosure')(e.target.value)} className={field}>
            {enclosures.map(e => <option key={e} value={e}>{e}</option>)}
          </select>
        </label>
        {text('Harmonic mitigation', 'harmonic_mitigation', { placeholder: 'e.g. 5% line reactor' })}
        {text('Efficiency (%)', 'efficiency_pct', { type: 'number' })}
        <div className="col-span-2 md:col-span-3">{text('Notes', 'notes')}</div>
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
        {([['has_bypass', 'With bypass'], ['ul_listed', 'UL listed'], ['domestic_manufactured', 'Made domestically']] as const).map(([key, label]) => (
          <Check key={key} label={label} checked={flags[key]} onChange={v => setFlags(prev => ({ ...prev, [key]: v }))} />
        ))}
      </div>
      <div className="flex gap-2">
        <button onClick={submit} disabled={saving || !ready} className="btn btn-primary">
          {saving ? 'Saving...' : 'Save'}
        </button>
        <button onClick={onCancel} className="btn">Cancel</button>
      </div>
    </FormPanel>
  );
}
