import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { apiDelete, apiGet, apiPost, apiPut } from '../lib/api';
import { humanize } from '../lib/labels';
import { confirmDialog } from '../components/ConfirmDialog';
import { HydraulicsSection } from '../components/HydraulicsSection';
import { ConstructionsSection } from '../components/ConstructionsSection';
import { MiscItemsSection } from '../components/MiscItems';

// Parts list of one pump model: which part types of its pump type the model uses,
// how many, and which materials are allowed for each part.

interface PartMaterial {
  material_id: string;
  material_code: string;
  common_name: string;
  material_group: string;
  is_default: boolean;
  is_standard: boolean;
  part_id?: string | null;
  part_number?: string | null;
  generated_number?: string | null;
  external_number?: string | null;
  pattern_number?: string | null;
  revision?: string | null;
}

interface ModelPart {
  id: string;
  component_def_id: string;
  component_key: string;
  display_name: string;
  is_wetted: boolean;
  is_per_stage: boolean;
  is_required: boolean;
  usage: 'standard' | 'optional' | 'not_used';
  quantity: number;
  spare_class: string | null;
  materials_source: 'hi_type' | 'model';
  materials: PartMaterial[];
  hi_type_materials: PartMaterial[];
}

interface PartsList {
  model: { id: string; model_code: string; hi_type_code: string };
  built: boolean;
  parts: ModelPart[];
  missing_part_types: { component_def_id: string; component_key: string; display_name: string }[];
}

interface CatalogMaterial {
  id: string;
  materialCode: string;
  commonName: string;
  materialGroup: string;
}

const USAGE_LABELS: Record<ModelPart['usage'], string> = {
  standard: 'Standard',
  optional: 'Optional',
  not_used: 'Not used',
};

const SPARE_LABELS: Record<string, string> = {
  '': 'Not a spare',
  commissioning: 'Start-up',
  operating: 'Two-year operating',
  capital: 'Capital',
};

const selectClass = 'bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-200';

export function ModelSetupPage() {
  const { modelId } = useParams<{ modelId: string }>();
  const base = `/api/pumps/models/${modelId}/parts`;
  const [list, setList] = useState<PartsList | null>(null);
  const [allMaterials, setAllMaterials] = useState<CatalogMaterial[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openPart, setOpenPart] = useState<string | null>(null);
  const [openNumbers, setOpenNumbers] = useState<string | null>(null);
  // Links from the configurator and the BOM open the tab they are about
  const requested = (useLocation().state as { view?: string } | null)?.view;
  const [view, setView] = useState<'parts' | 'constructions' | 'hydraulics' | 'misc'>(
    requested === 'constructions' || requested === 'hydraulics' || requested === 'misc' ? requested : 'parts',
  );

  useEffect(() => {
    setList(null);
    setError(null);
    apiGet<PartsList>(base).then(setList).catch((e: Error) => setError(e.message));
    apiGet<CatalogMaterial[]>('/api/materials').then(setAllMaterials).catch(() => setAllMaterials([]));
  }, [base]);

  // Every change returns the fresh parts list
  const run = useCallback(async (action: () => Promise<PartsList>) => {
    setBusy(true);
    setError(null);
    try {
      setList(await action());
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  const build = () => run(() => apiPost<PartsList>(`${base}/build`, {}));
  const updatePart = (partId: string, change: Record<string, unknown>) =>
    run(() => apiPut<PartsList>(`${base}/${partId}`, change));

  if (error && !list) {
    return (
      <div>
        <BackLink />
        <p className="text-sm text-red-400 mt-4">Could not load this model: {error}</p>
      </div>
    );
  }
  if (!list) return <p className="text-sm text-zinc-500">Loading parts list...</p>;

  const customized = list.parts.filter(p => p.materials_source === 'model').length;
  const usedMaterials = list.parts.filter(p => p.usage !== 'not_used').flatMap(p => p.materials);
  const unnumbered = usedMaterials.filter(m => !m.part_number).length;
  const generateNumbers = () => run(() => apiPost<PartsList>(`${base}/numbers`, {}));
  const updateNumber = (partId: string, change: Record<string, unknown>) =>
    run(() => apiPut<PartsList>(`/api/pumps/parts/${partId}`, change));

  return (
    <div>
      <BackLink />
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mt-2 mb-1">
        <h2 className="text-xl font-semibold text-zinc-100 font-mono">{list.model.model_code}</h2>
        <span className="text-sm text-zinc-400">Model setup</span>
        <span className="text-xs px-2 py-0.5 rounded bg-zinc-800 text-zinc-400">{list.model.hi_type_code}</span>
      </div>
      <div className="flex overflow-x-auto border-b border-zinc-800 mb-4" role="tablist">
        {([['parts', 'Parts and materials'], ['constructions', 'Constructions'], ['hydraulics', 'Impellers and volutes'], ['misc', 'Miscellaneous']] as const).map(([key, text]) => (
          <button
            key={key}
            role="tab"
            aria-selected={view === key}
            onClick={() => setView(key)}
            className={`px-3 sm:px-4 py-2 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
              view === key ? 'border-blue-500 text-blue-400' : 'border-transparent text-zinc-500 hover:text-zinc-300'
            }`}
          >
            {text}
          </button>
        ))}
      </div>

      {view === 'hydraulics' && modelId && <HydraulicsSection modelId={modelId} />}
      {view === 'misc' && modelId && <MiscItemsSection modelId={modelId} />}
      {view === 'constructions' && modelId && <ConstructionsSection modelId={modelId} onGoToParts={() => setView('parts')} />}

      {view === 'parts' && (
        <p className="text-sm text-zinc-500 mb-4 max-w-3xl">
          The parts this model uses, and the materials allowed for each one. A part offers the
          materials of its pump type until you give it a list of its own.
        </p>
      )}

      {view === 'parts' && error && <p className="text-sm text-red-400 mb-3" role="alert">{error}</p>}

      {view !== 'parts' ? null : !list.built ? (
        <div className="border border-zinc-800 rounded bg-zinc-900 p-4 sm:p-6 max-w-2xl">
          <p className="text-sm text-zinc-300 mb-1">This model has no parts list yet.</p>
          <p className="text-sm text-zinc-500 mb-4">
            Building it adds the {list.missing_part_types.length} part types of pump type {list.model.hi_type_code}.
            You can then switch off parts the model does not use and set quantities and materials.
          </p>
          <button
            onClick={build}
            disabled={busy}
            className="px-4 py-2 text-sm font-medium rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50"
          >
            {busy ? 'Building...' : 'Build parts list'}
          </button>
        </div>
      ) : (
        <>
          {list.missing_part_types.length > 0 && (
            <div className="border border-amber-900/60 bg-amber-950/30 rounded p-3 mb-4 flex flex-wrap items-center gap-3">
              <p className="text-sm text-amber-200 flex-1 min-w-[14rem]">
                {list.missing_part_types.length} part type{list.missing_part_types.length === 1 ? ' has' : 's have'} been
                added to pump type {list.model.hi_type_code} since this list was built:{' '}
                {list.missing_part_types.map(m => m.display_name).join(', ')}.
              </p>
              <button onClick={build} disabled={busy} className="px-3 py-1.5 text-xs rounded bg-amber-700 hover:bg-amber-600 text-white disabled:opacity-50">
                Add to this model
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-3">
            <p className="text-xs text-zinc-500">
              {list.parts.length} parts. {customized === 0
                ? 'All use the materials of the pump type.'
                : `${customized} ${customized === 1 ? 'has its' : 'have their'} own material list.`}{' '}
              {unnumbered === 0
                ? `All ${usedMaterials.length} part and material combinations have a part number.`
                : `${unnumbered} of ${usedMaterials.length} part and material combinations have no part number yet.`}
            </p>
            {unnumbered > 0 && (
              <button
                onClick={generateNumbers}
                disabled={busy}
                className="px-3 py-1.5 text-xs font-medium rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50"
              >
                Generate {unnumbered} part number{unnumbered === 1 ? '' : 's'}
              </button>
            )}
            <Link to="/catalog" state={{ tab: 'Part numbers' }} className="text-xs text-zinc-500 hover:text-zinc-300 underline">
              Numbering pattern is set under Catalog, Part numbers
            </Link>
          </div>

          <div className="space-y-2">
            {list.parts.map(part => (
              <PartRow
                key={part.id}
                part={part}
                busy={busy}
                open={openPart === part.id}
                onToggle={() => { setOpenPart(openPart === part.id ? null : part.id); setOpenNumbers(null); }}
                numbersOpen={openNumbers === part.id}
                onToggleNumbers={() => { setOpenNumbers(openNumbers === part.id ? null : part.id); setOpenPart(null); }}
                onUpdateNumber={updateNumber}
                onUpdate={change => updatePart(part.id, change)}
                allMaterials={allMaterials}
                onSaveMaterials={async materials => {
                  const ok = await run(() => apiPut<PartsList>(`${base}/${part.id}/materials`, { materials }));
                  if (ok) setOpenPart(null);
                }}
                onResetMaterials={async () => {
                  const yes = await confirmDialog(
                    `Go back to the pump type's material list for ${part.display_name}? The model's own list is discarded.`,
                    'Reset'
                  );
                  if (!yes) return;
                  // apiDelete returns nothing, so reload the list afterwards
                  const ok = await run(async () => {
                    await apiDelete(`${base}/${part.id}/materials`);
                    return apiGet<PartsList>(base);
                  });
                  if (ok) setOpenPart(null);
                }}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function BackLink() {
  return <Link to="/catalog" className="text-xs text-zinc-500 hover:text-zinc-300">&larr; Catalog</Link>;
}

function PartRow({
  part, busy, open, onToggle, numbersOpen, onToggleNumbers, onUpdateNumber, onUpdate, allMaterials, onSaveMaterials, onResetMaterials,
}: {
  part: ModelPart;
  busy: boolean;
  open: boolean;
  onToggle: () => void;
  numbersOpen: boolean;
  onToggleNumbers: () => void;
  onUpdateNumber: (partId: string, change: Record<string, unknown>) => void;
  onUpdate: (change: Record<string, unknown>) => void;
  allMaterials: CatalogMaterial[];
  onSaveMaterials: (materials: { material_id: string; is_default: boolean; is_standard: boolean }[]) => void;
  onResetMaterials: () => void;
}) {
  const notUsed = part.usage === 'not_used';
  const defaultMaterial = part.materials.find(m => m.is_default);

  return (
    <div className={`border border-zinc-800 rounded bg-zinc-900 ${notUsed ? 'opacity-60' : ''}`}>
      <div className="p-3 grid gap-x-4 gap-y-2 items-center grid-cols-2 md:grid-cols-[minmax(0,1.6fr)_auto_auto_auto_minmax(0,1.4fr)]">
        <div className="col-span-2 md:col-span-1 min-w-0">
          <div className="text-sm text-zinc-100 truncate">{part.display_name}</div>
          <div className="text-xs text-zinc-500">
            {[part.is_wetted ? 'Wetted' : null, part.is_per_stage ? 'Per stage' : null, part.is_required ? null : 'Optional in pump type']
              .filter(Boolean).join(' · ') || ' '}
          </div>
        </div>

        <label className="flex flex-col gap-0.5 text-[11px] text-zinc-500">
          Use
          <select
            value={part.usage}
            disabled={busy}
            onChange={e => onUpdate({ usage: e.target.value })}
            className={selectClass}
          >
            {Object.entries(USAGE_LABELS).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </label>

        <label className="flex flex-col gap-0.5 text-[11px] text-zinc-500">
          {part.is_per_stage ? 'Qty per stage' : 'Qty per pump'}
          <input
            type="number"
            min={1}
            max={999}
            key={part.quantity}
            defaultValue={part.quantity}
            disabled={busy || notUsed}
            onBlur={e => {
              const q = Number(e.target.value);
              if (Number.isInteger(q) && q >= 1 && q <= 999 && q !== part.quantity) onUpdate({ quantity: q });
              else e.target.value = String(part.quantity);
            }}
            className={`${selectClass} w-20`}
          />
        </label>

        <label className="col-span-2 md:col-span-1 flex flex-col gap-0.5 text-[11px] text-zinc-500">
          Spare part
          <select
            value={part.spare_class ?? ''}
            disabled={busy || notUsed}
            onChange={e => onUpdate({ spare_class: e.target.value || null })}
            className={selectClass}
          >
            {Object.entries(SPARE_LABELS).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </label>

        <div className="col-span-2 md:col-span-1 flex items-center justify-between gap-3 min-w-0">
          <div className="min-w-0">
            <div className="text-xs text-zinc-300 truncate">
              {part.materials.length} material{part.materials.length === 1 ? '' : 's'}
              {defaultMaterial ? `, default ${defaultMaterial.material_code}` : ''}
            </div>
            <div className={`text-[11px] ${part.materials_source === 'model' ? 'text-blue-400' : 'text-zinc-500'}`}>
              {part.materials_source === 'model' ? 'Own list for this model' : 'From pump type'}
            </div>
          </div>
          <div className="shrink-0 flex gap-1">
            <button
              onClick={onToggle}
              disabled={notUsed}
              aria-expanded={open}
              className="px-2 py-1 text-xs text-zinc-300 hover:text-white bg-zinc-800 rounded disabled:opacity-50"
            >
              {open ? 'Close' : 'Edit materials'}
            </button>
            <button
              onClick={onToggleNumbers}
              disabled={notUsed}
              aria-expanded={numbersOpen}
              className="px-2 py-1 text-xs text-zinc-300 hover:text-white bg-zinc-800 rounded disabled:opacity-50"
            >
              {numbersOpen ? 'Close' : 'Part numbers'}
            </button>
          </div>
        </div>
      </div>

      {numbersOpen && !notUsed && <PartNumbers part={part} busy={busy} onUpdate={onUpdateNumber} />}

      {open && !notUsed && (
        <MaterialEditor
          part={part}
          allMaterials={allMaterials}
          busy={busy}
          onSave={onSaveMaterials}
          onReset={onResetMaterials}
          onCancel={onToggle}
        />
      )}
    </div>
  );
}

function PartNumbers({
  part, busy, onUpdate,
}: {
  part: ModelPart;
  busy: boolean;
  onUpdate: (partId: string, change: Record<string, unknown>) => void;
}) {
  const field = 'bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-200 font-mono w-full';
  // Save a field when the user leaves it, only if it changed
  const onBlur = (partId: string, key: string, current: string | null | undefined) =>
    (e: React.FocusEvent<HTMLInputElement>) => {
      const next = e.target.value.trim();
      if (next !== (current ?? '')) onUpdate(partId, { [key]: next || null });
    };

  return (
    <div className="border-t border-zinc-800 p-3 bg-zinc-950/40">
      <p className="text-xs text-zinc-400 mb-3">
        One part number per material. Type your own number to use it in place of the generated one, and a
        pattern number for cast parts such as casings, volutes, impellers and diffusers.
      </p>
      {part.materials.length === 0 && <p className="text-xs text-zinc-500">This part has no allowed materials.</p>}
      <ul className="space-y-3">
        {part.materials.map(m => (
          <li key={m.material_id} className="grid gap-x-3 gap-y-1 items-end grid-cols-2 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_5rem]">
            <div className="col-span-2 lg:col-span-1 text-xs min-w-0">
              <span className="font-mono text-zinc-200">{m.material_code}</span>{' '}
              <span className="text-zinc-500">{m.common_name}</span>
            </div>
            {m.part_id ? (
              <>
                <div className="col-span-2 lg:col-span-1 text-[11px] text-zinc-500 min-w-0">
                  Generated
                  <div className={`font-mono text-xs truncate ${m.external_number ? 'text-zinc-500 line-through' : 'text-zinc-100'}`}>{m.generated_number}</div>
                </div>
                <label className="text-[11px] text-zinc-500">
                  Your part number
                  <input key={`e-${m.external_number}`} defaultValue={m.external_number ?? ''} maxLength={100} disabled={busy}
                    onBlur={onBlur(m.part_id, 'external_number', m.external_number)} className={field} />
                </label>
                <label className="text-[11px] text-zinc-500">
                  Pattern number
                  <input key={`p-${m.pattern_number}`} defaultValue={m.pattern_number ?? ''} maxLength={50} disabled={busy}
                    placeholder="e.g. D-5727"
                    onBlur={onBlur(m.part_id, 'pattern_number', m.pattern_number)} className={field} />
                </label>
                <label className="col-span-2 lg:col-span-1 text-[11px] text-zinc-500">
                  Revision
                  <input key={`r-${m.revision}`} defaultValue={m.revision ?? 'A'} maxLength={10} disabled={busy}
                    onBlur={e => {
                      const next = e.target.value.trim();
                      if (next && next.toUpperCase() !== m.revision) onUpdate(m.part_id!, { revision: next });
                      else e.target.value = m.revision ?? 'A';
                    }}
                    className={field} />
                </label>
              </>
            ) : (
              <div className="col-span-2 lg:col-span-4 text-xs text-zinc-500">No part number yet. Use "Generate part numbers" above.</div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

interface Choice { allowed: boolean; isDefault: boolean; isStandard: boolean }

function MaterialEditor({
  part, allMaterials, busy, onSave, onReset, onCancel,
}: {
  part: ModelPart;
  allMaterials: CatalogMaterial[];
  busy: boolean;
  onSave: (materials: { material_id: string; is_default: boolean; is_standard: boolean }[]) => void;
  onReset: () => void;
  onCancel: () => void;
}) {
  const [choices, setChoices] = useState<Record<string, Choice>>(() => {
    const initial: Record<string, Choice> = {};
    for (const m of part.materials) {
      initial[m.material_id] = { allowed: true, isDefault: m.is_default, isStandard: m.is_standard };
    }
    return initial;
  });
  const [showAll, setShowAll] = useState(false);

  const typeIds = useMemo(() => new Set(part.hi_type_materials.map(m => m.material_id)), [part.hi_type_materials]);

  // Materials of the pump type first; the rest of the catalog on request
  const groups = useMemo(() => {
    const visible = allMaterials.filter(m => showAll || typeIds.has(m.id) || choices[m.id]?.allowed);
    const byGroup = new Map<string, CatalogMaterial[]>();
    for (const m of visible) {
      if (!byGroup.has(m.materialGroup)) byGroup.set(m.materialGroup, []);
      byGroup.get(m.materialGroup)!.push(m);
    }
    return [...byGroup.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    // choices is left out on purpose: a material should not vanish from view when unticked
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allMaterials, showAll, typeIds]);

  const get = (id: string): Choice => choices[id] ?? { allowed: false, isDefault: false, isStandard: true };
  const set = (id: string, change: Partial<Choice>) =>
    setChoices(prev => ({ ...prev, [id]: { ...(prev[id] ?? { allowed: false, isDefault: false, isStandard: true }), ...change } }));

  const toggleAllowed = (id: string) => {
    const c = get(id);
    set(id, c.allowed ? { allowed: false, isDefault: false } : { allowed: true });
  };
  const makeDefault = (id: string) =>
    setChoices(prev => {
      const next: Record<string, Choice> = {};
      for (const [k, v] of Object.entries(prev)) next[k] = { ...v, isDefault: false };
      next[id] = { ...(next[id] ?? { allowed: true, isStandard: true, isDefault: false }), allowed: true, isDefault: true };
      return next;
    });

  const allowed = Object.entries(choices).filter(([, c]) => c.allowed);
  const hasDefault = allowed.some(([, c]) => c.isDefault);

  const save = () =>
    onSave(allowed.map(([id, c]) => ({ material_id: id, is_default: c.isDefault, is_standard: c.isStandard })));

  return (
    <div className="border-t border-zinc-800 p-3 bg-zinc-950/40">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <p className="text-xs text-zinc-400">
          Tick the materials this model offers for {part.display_name.toLowerCase()}. Certification and lubrication
          rules still apply on top when a pump is configured.
        </p>
        <label className="flex items-center gap-2 text-xs text-zinc-400 whitespace-nowrap">
          <input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)} />
          Show every material in the catalog
        </label>
      </div>

      {groups.length === 0 && <p className="text-xs text-zinc-500 mb-3">No materials are defined for this part type yet. Tick "Show every material" to pick from the catalog.</p>}

      <div className="grid gap-x-6 gap-y-4 md:grid-cols-2 xl:grid-cols-3 mb-4">
        {groups.map(([group, materials]) => (
          <fieldset key={group} className="min-w-0">
            <legend className="text-[11px] uppercase tracking-wider text-zinc-500 mb-1">{humanize(group)}</legend>
            <ul className="space-y-1">
              {materials.map(m => {
                const c = get(m.id);
                return (
                  <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    <label className="flex items-center gap-2 flex-1 min-w-[10rem] text-zinc-200">
                      <input type="checkbox" checked={c.allowed} onChange={() => toggleAllowed(m.id)} />
                      <span className="font-mono">{m.materialCode}</span>
                      <span className="text-zinc-500 truncate">{m.commonName}</span>
                      {!typeIds.has(m.id) && <span className="text-[10px] text-amber-400 whitespace-nowrap">not in pump type list</span>}
                    </label>
                    {c.allowed && (
                      <>
                        <label className="flex items-center gap-1 text-zinc-400">
                          <input type="radio" name={`default-${part.id}`} checked={c.isDefault} onChange={() => makeDefault(m.id)} />
                          Default
                        </label>
                        <label className="flex items-center gap-1 text-zinc-400" title="Non-standard materials are flagged for engineering review">
                          <input type="checkbox" checked={c.isStandard} onChange={e => set(m.id, { isStandard: e.target.checked })} />
                          Standard
                        </label>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          </fieldset>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button onClick={save} disabled={busy} className="px-3 py-1.5 text-xs font-medium rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50">
          Save list for this model
        </button>
        <button onClick={onCancel} disabled={busy} className="px-3 py-1.5 text-xs rounded bg-zinc-800 text-zinc-300 hover:text-white">
          Cancel
        </button>
        {part.materials_source === 'model' && (
          <button onClick={onReset} disabled={busy} className="px-3 py-1.5 text-xs rounded bg-zinc-800 text-zinc-300 hover:text-white">
            Reset to pump type list
          </button>
        )}
        <span className="text-xs text-zinc-500 ml-auto">
          {allowed.length} allowed{allowed.length === 0 ? '. This part will offer no materials.' : hasDefault ? '' : ', no default chosen'}
        </span>
      </div>
    </div>
  );
}
