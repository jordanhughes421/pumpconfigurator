import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { HI_TYPE_CODES, PUMP_TYPE_CODE_MAX } from '@magnum-opus/shared';
import { apiDelete, apiGet, apiPost, apiPut } from '../lib/api';
import { useAuth } from '../lib/auth';
import { count } from '../lib/labels';
import { refreshPumpTypes, usePumpTypes, type CustomPumpType } from '../lib/pumpTypes';
import { confirmDialog } from './ConfirmDialog';
import { PumpTypeBadge } from './PumpTypeBadge';

// Catalog, Pump types: the 18 standard HI types (locked) and custom types made from
// them. A custom type copies its base type's parts with their allowed materials; parts
// can then be added, renamed or removed. Data sheet formats, DOE class and the other
// type rules follow the base type.

interface TypePart {
  id: string; component_key: string; display_name: string;
  is_wetted: boolean; is_pressure_boundary: boolean; is_per_stage: boolean; is_required: boolean;
  models_using: number;
  materials: { id: string; code: string; name: string; is_default: boolean }[];
}
interface TypeDetail { code: string; custom: boolean; name: string | null; base_type_code: string; description: string | null; parts: TypePart[] }
interface MaterialRow { id: string; materialCode: string; commonName: string }

const field = 'w-full px-3 py-1.5 bg-white border border-line-strong rounded text-sm text-ink focus:outline-none focus:border-brand';
const FLAG_LABELS: [keyof TypePart & `is_${string}`, string][] = [
  ['is_wetted', 'Wetted'], ['is_pressure_boundary', 'Pressure boundary'], ['is_per_stage', 'Per stage'], ['is_required', 'Required'],
];

export function PumpTypesPanel() {
  const { can } = useAuth();
  const mayEdit = can('catalog');
  const types = usePumpTypes();
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-sm text-ink-muted max-w-2xl">
          A custom type starts from a standard HI type and copies its parts and allowed materials. Add, rename or remove parts
          for a magnetic drive, self-priming, sanitary or in-house design. Data sheet formats, the DOE class and the API 610 and
          NFPA 20 rules follow the standard type it is based on. The standard types cannot be changed.
        </p>
        {mayEdit && !creating && (
          <button onClick={() => setCreating(true)} className="px-3 py-1.5 bg-brand text-white text-sm rounded hover:bg-brand-dark">
            New custom type
          </button>
        )}
      </div>

      {creating && <NewTypeForm onDone={code => { setCreating(false); if (code) setOpen(code); }} />}

      <section>
        <h3 className="text-sm font-medium text-ink-soft mb-2">Custom types</h3>
        {!types ? <p className="text-sm text-ink-muted">Loading...</p>
          : types.custom.length === 0 ? <p className="text-sm text-ink-muted">No custom types yet.</p>
          : (
            <div className="space-y-2">
              {types.custom.map(t => (
                <TypeCard key={t.code} code={t.code} summary={t} open={open === t.code} onToggle={() => setOpen(open === t.code ? null : t.code)} mayEdit={mayEdit} />
              ))}
            </div>
          )}
      </section>

      <section>
        <h3 className="text-sm font-medium text-ink-soft mb-2">Standard HI types</h3>
        <div className="space-y-2">
          {(types?.standard ?? []).map(t => (
            <TypeCard key={t.code} code={t.code} summary={t} open={open === t.code} onToggle={() => setOpen(open === t.code ? null : t.code)} mayEdit={false} />
          ))}
        </div>
      </section>
    </div>
  );
}

function NewTypeForm({ onDone }: { onDone: (code: string | null) => void }) {
  const [base, setBase] = useState('OH1');
  const [suffix, setSuffix] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const room = PUMP_TYPE_CODE_MAX - base.length - 1;
  const code = `${base}-${suffix.trim().toUpperCase() || '...'}`;

  const save = async () => {
    setSaving(true); setError('');
    try {
      const made = await apiPost<TypeDetail>('/api/pump-types', { base_type_code: base, suffix, name, description });
      await refreshPumpTypes();
      onDone(made.code);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create the type');
    } finally { setSaving(false); }
  };

  return (
    <div className="p-4 border border-line-strong rounded-lg bg-white space-y-3">
      <h4 className="text-sm font-medium text-ink-soft">New custom pump type</h4>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="text-xs text-ink-muted mb-1 block">Based on</span>
          <select value={base} onChange={e => setBase(e.target.value)} className={field}>
            {HI_TYPE_CODES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <span className="text-xs text-ink-muted mt-1 block">Its parts are copied, and data sheets and checks follow it.</span>
        </label>
        <label className="block">
          <span className="text-xs text-ink-muted mb-1 block">Short code</span>
          <input value={suffix} onChange={e => setSuffix(e.target.value.replace(/[^a-zA-Z0-9]/g, '').slice(0, room))} placeholder="MAG" className={`${field} tabular-nums `} />
          <span className="text-xs text-ink-muted mt-1 block">The type's code will be <span className="tabular-nums text-ink-soft">{code}</span>. Up to {room} letters or digits.</span>
        </label>
        <label className="block">
          <span className="text-xs text-ink-muted mb-1 block">Name</span>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Magnetic drive end suction" className={field} />
        </label>
        <label className="block">
          <span className="text-xs text-ink-muted mb-1 block">Description</span>
          <input value={description} onChange={e => setDescription(e.target.value)} className={field} />
        </label>
      </div>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      <div className="flex gap-2">
        <button onClick={save} disabled={saving} className="px-3 py-1.5 bg-brand text-white text-sm rounded hover:bg-brand-dark disabled:opacity-50">
          {saving ? 'Creating...' : 'Create type'}
        </button>
        <button onClick={() => onDone(null)} className="px-3 py-1.5 bg-tone text-ink-soft text-sm rounded hover:bg-tone-strong">Cancel</button>
      </div>
    </div>
  );
}

function TypeCard({ code, summary, open, onToggle, mayEdit }: {
  code: string; summary: { parts: number; families: number } & Partial<CustomPumpType>; open: boolean; onToggle: () => void; mayEdit: boolean;
}) {
  return (
    <div className="border border-line rounded-lg bg-white" data-testid={`pump-type-${code}`}>
      <button onClick={onToggle} aria-expanded={open} className="w-full flex flex-wrap items-center gap-3 px-4 py-2.5 text-left hover:bg-tone/50">
        <PumpTypeBadge code={code} />
        {summary.name && <span className="text-sm text-ink">{summary.name}</span>}
        {summary.base_type_code && <span className="text-xs text-ink-muted">based on {summary.base_type_code}</span>}
        <span className="text-xs text-ink-muted ml-auto">{count(summary.parts, 'part')} · {count(summary.families, 'family', 'families')}</span>
        <span className="text-ink-muted text-xs">{open ? '▲' : '▼'}</span>
      </button>
      {open && <TypeDetailView code={code} mayEdit={mayEdit} />}
    </div>
  );
}

function TypeDetailView({ code, mayEdit }: { code: string; mayEdit: boolean }) {
  const [detail, setDetail] = useState<TypeDetail | null>(null);
  const [error, setError] = useState('');
  const [materials, setMaterials] = useState<MaterialRow[]>([]);
  const [newPart, setNewPart] = useState('');
  const [copyFrom, setCopyFrom] = useState('');

  useEffect(() => {
    apiGet<TypeDetail>(`/api/pump-types/${encodeURIComponent(code)}`).then(setDetail).catch(e => setError(e.message));
  }, [code]);
  useEffect(() => {
    if (mayEdit) apiGet<MaterialRow[]>('/api/materials').then(setMaterials).catch(() => setMaterials([]));
  }, [mayEdit]);

  const act = async (fn: () => Promise<TypeDetail | void>) => {
    setError('');
    try {
      const next = await fn();
      if (next) setDetail(next);
      refreshPumpTypes().catch(() => {});
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save'); }
  };
  const base = `/api/pump-types/${encodeURIComponent(code)}`;

  if (!detail) return <div className="px-4 py-3 text-sm text-ink-muted">{error || 'Loading...'}</div>;
  const editable = mayEdit && detail.custom;

  return (
    <div className="px-4 py-3 border-t border-line space-y-3">
      {detail.custom ? (
        editable ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs text-ink-muted mb-1 block">Name</span>
              <input defaultValue={detail.name ?? ''} className={field}
                onBlur={e => { if (e.target.value.trim() !== detail.name) act(() => apiPut<TypeDetail>(base, { name: e.target.value })); }} />
            </label>
            <label className="block">
              <span className="text-xs text-ink-muted mb-1 block">Description</span>
              <input defaultValue={detail.description ?? ''} className={field}
                onBlur={e => { if (e.target.value.trim() !== (detail.description ?? '')) act(() => apiPut<TypeDetail>(base, { description: e.target.value })); }} />
            </label>
          </div>
        ) : detail.description && <p className="text-sm text-ink-muted">{detail.description}</p>
      ) : (
        <p className="text-xs text-ink-muted">Standard HI type: its parts list is fixed. To change parts, make a custom type based on {detail.code}.</p>
      )}
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}

      <div className="divide-y divide-line border border-line rounded">
        {detail.parts.map(p => (
          <PartRow key={p.id} part={p} editable={editable} materials={materials}
            onSave={data => act(() => apiPut<TypeDetail>(`${base}/parts/${p.id}`, data))}
            onMaterials={ids => act(() => apiPut<TypeDetail>(`${base}/parts/${p.id}/materials`, { material_ids: ids }))}
            onRemove={async () => {
              if (await confirmDialog(`Remove ${p.display_name} from ${detail.code}?`, 'Remove')) {
                act(() => apiDelete(`${base}/parts/${p.id}`).then(() => apiGet<TypeDetail>(base)));
              }
            }}
          />
        ))}
      </div>

      {editable && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="block flex-1 min-w-[12rem]">
            <span className="text-xs text-ink-muted mb-1 block">Add a part</span>
            <input value={newPart} onChange={e => setNewPart(e.target.value)} placeholder="Containment shell" className={field} />
          </label>
          <label className="block min-w-[12rem]">
            <span className="text-xs text-ink-muted mb-1 block">Like (flags and materials)</span>
            <select value={copyFrom} onChange={e => setCopyFrom(e.target.value)} className={field}>
              <option value="">A blank part</option>
              {detail.parts.map(p => <option key={p.id} value={p.id}>{p.display_name}</option>)}
            </select>
          </label>
          <button
            disabled={!newPart.trim()}
            onClick={() => act(async () => {
              const next = await apiPost<TypeDetail>(`${base}/parts`, { display_name: newPart, copy_from_id: copyFrom || undefined });
              setNewPart(''); setCopyFrom('');
              return next;
            })}
            className="px-3 py-1.5 bg-brand text-white text-sm rounded hover:bg-brand-dark disabled:opacity-50"
          >
            Add part
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 text-xs">
        <Link to="/catalog?tab=pumps" className="text-brand hover:text-brand-dark">Families in the catalog</Link>
        {editable && (
          <button
            onClick={async () => {
              if (await confirmDialog(`Delete the custom type ${detail.code} and its parts list?`)) {
                act(async () => { await apiDelete(base); await refreshPumpTypes(); });
              }
            }}
            className="ml-auto text-bad hover:text-bad"
          >
            Delete type
          </button>
        )}
      </div>
    </div>
  );
}

function PartRow({ part, editable, materials, onSave, onMaterials, onRemove }: {
  part: TypePart; editable: boolean; materials: MaterialRow[];
  onSave: (data: Record<string, unknown>) => void; onMaterials: (ids: string[]) => void; onRemove: () => void;
}) {
  const [showMaterials, setShowMaterials] = useState(false);
  const [adding, setAdding] = useState('');
  const ids = part.materials.map(m => m.id);
  const addable = useMemo(() => materials.filter(m => !ids.includes(m.id)), [materials, ids]);

  return (
    <div className="px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        {editable ? (
          <input defaultValue={part.display_name} aria-label="Part name" className="w-56 flex-none px-2 py-1 bg-white border border-line-strong rounded text-sm text-ink focus:outline-none focus:border-brand"
            onBlur={e => { if (e.target.value.trim() && e.target.value.trim() !== part.display_name) onSave({ display_name: e.target.value }); }} />
        ) : <span className="text-ink w-56">{part.display_name}</span>}
        <span className="text-xs text-ink-muted tabular-nums">{part.component_key}</span>
        <div className="flex flex-wrap gap-1.5 text-xs">
          {FLAG_LABELS.map(([k, label]) => editable ? (
            <label key={k} className="flex items-center gap-1 text-ink-muted">
              <input type="checkbox" checked={part[k] as boolean} onChange={e => onSave({ [k]: e.target.checked })} />
              {label}
            </label>
          ) : part[k] ? <span key={k} className="px-1.5 py-0.5 rounded border border-line-strong text-ink-muted">{label.toLowerCase()}</span> : null)}
        </div>
        <button onClick={() => setShowMaterials(!showMaterials)} className="ml-auto text-xs text-ink-muted hover:text-ink-soft">
          {count(part.materials.length, 'material')} {showMaterials ? '▲' : '▼'}
        </button>
        {editable && <button onClick={onRemove} className="text-xs text-bad hover:text-bad">Remove</button>}
      </div>
      {showMaterials && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {part.materials.length === 0 && <span className="text-xs text-ink-muted">No materials allowed yet.</span>}
          {part.materials.map(m => (
            <span key={m.id} className="inline-flex items-center gap-1 px-1.5 py-0.5 text-xs rounded border border-line-strong bg-tone text-ink-soft" title={m.name}>
              {m.code}
              {editable && (
                <button aria-label={`Remove ${m.code}`} onClick={() => onMaterials(ids.filter(i => i !== m.id))} className="text-ink-muted hover:text-bad">×</button>
              )}
            </span>
          ))}
          {editable && addable.length > 0 && (
            <select value={adding} aria-label="Add a material"
              onChange={e => { const v = e.target.value; setAdding(''); if (v) onMaterials([...ids, v]); }}
              className="px-2 py-0.5 bg-white border border-line-strong rounded text-xs text-ink-soft">
              <option value="">Add material...</option>
              {addable.map(m => <option key={m.id} value={m.id}>{m.materialCode} · {m.commonName}</option>)}
            </select>
          )}
        </div>
      )}
    </div>
  );
}
