import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { HI_TYPE_CODES, PUMP_TYPE_CODE_MAX } from '@magnum-opus/shared';
import { apiDelete, apiGet, apiPost, apiPut } from '../lib/api';
import { useAuth } from '../lib/auth';
import { count } from '../lib/labels';
import { refreshPumpTypes, usePumpTypes, type CustomPumpType } from '../lib/pumpTypes';
import { confirmDialog } from './ConfirmDialog';
import { PumpTypeBadge } from './PumpTypeBadge';
import { useSalesView } from '../stores/viewModeStore';
import { Check, Facts, ROW_ACTION, ROW_DELETE } from './catalog/fields';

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

const field = 'field';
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
        <p className="max-w-3xl text-sm text-ink-soft">
          Make your own type for a magnetic drive, self-priming, sanitary or in-house design. It copies the parts and allowed materials
          of a standard HI type, which you can then change. Data sheet formats, the DOE class and the API 610 and NFPA 20 rules follow
          the standard type. The standard types themselves cannot be changed.
        </p>
        {mayEdit && !creating && (
          <button onClick={() => setCreating(true)} className="btn btn-primary">
            New custom type
          </button>
        )}
      </div>

      {creating && <NewTypeForm onDone={code => { setCreating(false); if (code) setOpen(code); }} />}

      <section>
        <h2 className="mb-2 text-base font-semibold text-ink">Custom types</h2>
        {!types ? <p className="text-sm text-ink-muted">Loading...</p>
          : types.custom.length === 0 ? <p className="text-sm text-ink-muted">No custom types yet.</p>
          : (
            <div className="card divide-y divide-line">
              {types.custom.map(t => (
                <TypeCard key={t.code} code={t.code} summary={t} open={open === t.code} onToggle={() => setOpen(open === t.code ? null : t.code)} mayEdit={mayEdit} />
              ))}
            </div>
          )}
      </section>

      <section>
        <h2 className="mb-2 text-base font-semibold text-ink">Standard HI types</h2>
        <div className="card divide-y divide-line">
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
    <div className="space-y-4 rounded-lg border border-line-strong bg-white p-4 sm:p-5">
      <h2 className="text-base font-semibold text-ink">New custom pump type</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="field-label">Based on</span>
          <select value={base} onChange={e => setBase(e.target.value)} className={field}>
            {HI_TYPE_CODES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <span className="text-xs text-ink-muted mt-1 block">Its parts are copied, and data sheets and checks follow it.</span>
        </label>
        <label className="block">
          <span className="field-label">Short code</span>
          <input value={suffix} onChange={e => setSuffix(e.target.value.replace(/[^a-zA-Z0-9]/g, '').slice(0, room))} placeholder="MAG" className={`${field} tabular-nums `} />
          <span className="text-xs text-ink-muted mt-1 block">The type's code will be <span className="tabular-nums text-ink-soft">{code}</span>. Up to {room} letters or digits.</span>
        </label>
        <label className="block">
          <span className="field-label">Name</span>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Magnetic drive end suction" className={field} />
        </label>
        <label className="block">
          <span className="field-label">Description</span>
          <input value={description} onChange={e => setDescription(e.target.value)} className={field} />
        </label>
      </div>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      <div className="flex gap-2">
        <button onClick={save} disabled={saving} className="btn btn-primary">
          {saving ? 'Creating...' : 'Create type'}
        </button>
        <button onClick={() => onDone(null)} className="btn">Cancel</button>
      </div>
    </div>
  );
}

function TypeCard({ code, summary, open, onToggle, mayEdit }: {
  code: string; summary: { parts: number; families: number } & Partial<CustomPumpType>; open: boolean; onToggle: () => void; mayEdit: boolean;
}) {
  return (
    <div data-testid={`pump-type-${code}`}>
      <button onClick={onToggle} aria-expanded={open} className="flex w-full flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-2.5 text-left text-sm hover:bg-ground">
        <span aria-hidden="true" className={`text-ink-muted transition-transform ${open ? 'rotate-90' : ''}`}>{'\u203A'}</span>
        <span className={summary.name ? '' : 'w-20'}><PumpTypeBadge code={code} /></span>
        {summary.name && <span className="font-medium text-ink">{summary.name}</span>}
        {summary.base_type_code && <span className="text-ink-soft">based on {summary.base_type_code}</span>}
        <span className="ml-auto text-ink-soft">{count(summary.parts, 'part')}</span>
        <span className="w-20 text-right text-ink-soft">{count(summary.families, 'family', 'families')}</span>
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
    <div className="space-y-4 border-t border-line px-4 pb-5 pt-3 sm:pl-10">
      {detail.custom ? (
        editable ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="field-label">Name</span>
              <input defaultValue={detail.name ?? ''} className={field}
                onBlur={e => { if (e.target.value.trim() !== detail.name) act(() => apiPut<TypeDetail>(base, { name: e.target.value })); }} />
            </label>
            <label className="block">
              <span className="field-label">Description</span>
              <input defaultValue={detail.description ?? ''} className={field}
                onBlur={e => { if (e.target.value.trim() !== (detail.description ?? '')) act(() => apiPut<TypeDetail>(base, { description: e.target.value })); }} />
            </label>
          </div>
        ) : detail.description && <p className="text-sm text-ink-muted">{detail.description}</p>
      ) : (
        <p className="text-sm text-ink-soft">Standard HI type: its parts list is fixed. To change parts, make a custom type based on {detail.code}.</p>
      )}
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}

      <div className="divide-y divide-line border-y border-line">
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
            <span className="field-label">Add a part</span>
            <input value={newPart} onChange={e => setNewPart(e.target.value)} placeholder="Containment shell" className={field} />
          </label>
          <label className="block min-w-[12rem]">
            <span className="field-label">Like (flags and materials)</span>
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
            className="btn"
          >
            Add part
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Link to="/catalog?tab=pumps" className="link">Families in the catalog</Link>
        {editable && (
          <button
            onClick={async () => {
              if (await confirmDialog(`Delete the custom type ${detail.code} and its parts list?`)) {
                act(async () => { await apiDelete(base); await refreshPumpTypes(); });
              }
            }}
            className="ml-auto text-ink-muted hover:text-bad hover:underline"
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
  const simple = useSalesView();
  const [showMaterials, setShowMaterials] = useState(false);
  const [adding, setAdding] = useState('');
  const ids = part.materials.map(m => m.id);
  const addable = useMemo(() => materials.filter(m => !ids.includes(m.id)), [materials, ids]);

  return (
    <div className="py-2 text-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {editable ? (
          <input defaultValue={part.display_name} aria-label="Part name" className="field py-1.5 sm:w-64 sm:flex-none"
            onBlur={e => { if (e.target.value.trim() && e.target.value.trim() !== part.display_name) onSave({ display_name: e.target.value }); }} />
        ) : <span className="text-ink max-sm:basis-full sm:w-64">{part.display_name}</span>}
        {!simple && <span className="hidden w-48 truncate text-ink-muted lg:block">{part.component_key}</span>}
        {editable ? (
          <div className="flex flex-wrap gap-x-4">
            {FLAG_LABELS.map(([k, label]) => <Check key={k} label={label} checked={part[k] as boolean} onChange={v => onSave({ [k]: v })} />)}
          </div>
        ) : <span className="text-ink-soft"><Facts items={FLAG_LABELS.map(([k, label]) => part[k] && label.toLowerCase())} /></span>}
        <span className="ml-auto flex gap-4">
          <button onClick={() => setShowMaterials(!showMaterials)} aria-expanded={showMaterials} className={ROW_ACTION}>
            {count(part.materials.length, 'material')}
          </button>
          {editable && <button onClick={onRemove} className={ROW_DELETE}>Remove</button>}
        </span>
      </div>
      {showMaterials && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {part.materials.length === 0 && <span className="text-xs text-ink-muted">No materials allowed yet.</span>}
          {part.materials.map(m => (
            <span key={m.id} className="tag gap-1" title={m.name}>
              {m.code}
              {editable && (
                <button aria-label={`Remove ${m.code}`} onClick={() => onMaterials(ids.filter(i => i !== m.id))} className="text-ink-muted hover:text-bad">×</button>
              )}
            </span>
          ))}
          {editable && addable.length > 0 && (
            <select value={adding} aria-label="Add a material"
              onChange={e => { const v = e.target.value; setAdding(''); if (v) onMaterials([...ids, v]); }}
              className="field w-auto py-1">
              <option value="">Add material...</option>
              {addable.map(m => <option key={m.id} value={m.id}>{m.materialCode}, {m.commonName}</option>)}
            </select>
          )}
        </div>
      )}
    </div>
  );
}
