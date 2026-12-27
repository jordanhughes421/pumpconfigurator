import { Loading } from '../components/Loading';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { useTabParam } from '../lib/tabParam';
import { apiDelete, apiGet, apiPost, apiPut } from '../lib/api';
import { humanize, count } from '../lib/labels';
import { confirmDialog } from '../components/ConfirmDialog';
import { HydraulicsSection } from '../components/HydraulicsSection';
import { ConstructionsSection } from '../components/ConstructionsSection';
import { MiscItemsSection } from '../components/MiscItems';
import { ModelHistory } from '../components/ModelHistory';
import { DataSheetSetup } from '../components/DataSheetSetup';
import { CertificationData } from '../components/CertificationData';
import { DoeSection } from '../components/DoeSection';
import { DocumentLinks, DocumentRef, type DocumentRow } from '../components/DocumentLinks';
import { useDocumentTitle } from '../lib/useDocumentTitle';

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
  shared_from?: { part_id: string; model_id: string; model_code: string } | null;
  used_by_models?: number;
}

interface NumberClash { part: string; number: string; model_code: string | null; can_share: boolean }
interface NumbersResult extends PartsList {
  created: number;
  shared: number;
  suffixed: number;
  needs_choice?: { message: string; clashes: NumberClash[] };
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
  useDocumentTitle(list ? `Model setup ${list.model.model_code}` : 'Model setup');
  const [allMaterials, setAllMaterials] = useState<CatalogMaterial[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openPart, setOpenPart] = useState<string | null>(null);
  const [openNumbers, setOpenNumbers] = useState<string | null>(null);
  const [clash, setClash] = useState<NumbersResult['needs_choice'] | null>(null);
  // The open tab is in the address (?tab=history); links from the configurator and the BOM name the tab they are about.
  const [view, searchFor] = useTabParam(VIEWS.map(([key]) => key), 'parts', 'view');
  const navigate = useNavigate();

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
        <ModelTrail />
        <p className="text-sm text-red-400 mt-4">Could not load this model: {error}</p>
      </div>
    );
  }
  if (!list) return <Loading>Loading parts list...</Loading>;

  const customized = list.parts.filter(p => p.materials_source === 'model').length;
  const usedMaterials = list.parts.filter(p => p.usage !== 'not_used').flatMap(p => p.materials);
  const unnumbered = usedMaterials.filter(m => !m.part_number).length;
  const generateNumbers = (onClash?: 'share' | 'suffix') => run(async () => {
    const r = await apiPost<NumbersResult>(`${base}/numbers`, onClash ? { on_clash: onClash } : {});
    setClash(r.needs_choice ?? null);
    return r;
  });
  const updateNumber = (partId: string, change: Record<string, unknown>) =>
    run(() => apiPut<PartsList>(`/api/pumps/parts/${partId}`, change));

  return (
    <div>
      <ModelTrail modelId={modelId} code={list.model.model_code} view={VIEWS.find(([key]) => key === view)![1]} />
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-1">
        <h2 className="text-xl font-semibold text-zinc-100 font-mono">{list.model.model_code}</h2>
        <span className="text-sm text-zinc-400">Model setup</span>
        <span className="text-xs px-2 py-0.5 rounded bg-zinc-800 text-zinc-400">{list.model.hi_type_code}</span>
        {/* The other places this model's data lives. */}
        <nav aria-label="More for this model" className="sm:ml-auto flex flex-wrap gap-x-4 gap-y-1 text-xs">
          <Link to="/catalog?tab=pumps" state={{ model: modelId }} className="text-blue-400 hover:text-blue-300">Sizes and curves</Link>
          <Link to={`/geometry/models/${modelId}`} className="text-blue-400 hover:text-blue-300">Geometry</Link>
          <Link to={`/geometry/models/${modelId}/scale`} className="text-blue-400 hover:text-blue-300">Scale to a new size</Link>
          <Link to="/catalog?tab=prices" className="text-blue-400 hover:text-blue-300">Prices</Link>
        </nav>
      </div>
      <nav aria-label="Model setup sections" className="flex overflow-x-auto border-b border-zinc-800 mb-4">
        {VIEWS.map(([key, text]) => (
          <Link
            key={key}
            to={{ search: searchFor(key) }}
            aria-current={view === key ? 'page' : undefined}
            className={`px-3 sm:px-4 py-2 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
              view === key ? 'border-blue-500 text-blue-400' : 'border-transparent text-zinc-500 hover:text-zinc-300'
            }`}
          >
            {text}
          </Link>
        ))}
      </nav>

      {view === 'hydraulics' && modelId && <HydraulicsSection modelId={modelId} />}
      {view === 'misc' && modelId && <MiscItemsSection modelId={modelId} />}
      {view === 'datasheets' && modelId && <DataSheetSetup modelId={modelId} />}
      {view === 'certification' && modelId && <CertificationData modelId={modelId} onGoToParts={() => navigate({ search: searchFor('parts') })} />}
      {view === 'doe' && modelId && <DoeSection modelId={modelId} />}
      {view === 'history' && modelId && <ModelHistory modelId={modelId} onRestored={() => apiGet<PartsList>(base).then(setList).catch(() => {})} />}
      {view === 'constructions' && modelId && <ConstructionsSection modelId={modelId} onGoToParts={() => navigate({ search: searchFor('parts') })} />}

      {view === 'parts' && (
        <p className="text-sm text-zinc-500 mb-4 max-w-3xl">
          The parts this model uses, and the materials allowed for each one. A part offers the
          materials of its pump type until you give it a list of its own.{' '}
          Quantities, spare classes and your own part numbers can also be loaded from Excel:{' '}
          <Link to="/catalog?tab=import" state={{ importKind: 'parts_list' }} className="text-blue-400 hover:text-blue-300">import parts lists</Link>
          {' or '}
          <Link to="/catalog?tab=import" state={{ importKind: 'part_numbers' }} className="text-blue-400 hover:text-blue-300">import part numbers</Link>.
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
              {count(list.parts.length, 'part')}. {customized === 0
                ? 'All use the materials of the pump type.'
                : `${customized} ${customized === 1 ? 'has its' : 'have their'} own material list.`}{' '}
              {unnumbered === 0
                ? `All ${usedMaterials.length} part and material combinations have a part number.`
                : `${unnumbered} of ${usedMaterials.length} part and material combinations have no part number yet.`}
            </p>
            {unnumbered > 0 && (
              <button
                onClick={() => generateNumbers()}
                disabled={busy}
                className="px-3 py-1.5 text-xs font-medium rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50"
              >
                Generate {unnumbered} part number{unnumbered === 1 ? '' : 's'}
              </button>
            )}
            <Link to="/catalog?tab=part-numbers" className="text-xs text-zinc-500 hover:text-zinc-300 underline">
              Numbering pattern is set under Catalog, Part numbers
            </Link>
          </div>

          {clash && (
            <div className="border border-amber-900/60 bg-amber-950/30 rounded p-3 mb-4" role="alert">
              <p className="text-sm text-amber-200 mb-1">{clash.message}</p>
              <p className="text-xs text-zinc-400 mb-2">
                The numbering pattern gives these parts the same number as parts of another model:{' '}
                {clash.clashes.slice(0, 4).map(c => `${c.part} (${c.number})`).join('; ')}
                {clash.clashes.length > 4 ? `; and ${clash.clashes.length - 4} more` : ''}.
              </p>
              <div className="flex flex-wrap gap-2">
                {clash.clashes.some(c => c.can_share) && (
                  <button onClick={() => generateNumbers('share')} disabled={busy} className="px-3 py-1.5 text-xs font-medium rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50">
                    They are the same parts: share them
                  </button>
                )}
                <button onClick={() => generateNumbers('suffix')} disabled={busy} className="px-3 py-1.5 text-xs font-medium rounded bg-zinc-700 hover:bg-zinc-600 text-white disabled:opacity-50">
                  They are different parts: add a suffix
                </button>
                <button onClick={() => setClash(null)} className="px-3 py-1.5 text-xs rounded text-zinc-400 hover:text-zinc-200">Cancel</button>
              </div>
              <p className="text-xs text-zinc-500 mt-2">
                Either choice can be changed per part afterwards under Part numbers: share one part, stop sharing it, or type its own number.
              </p>
            </div>
          )}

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
                modelId={list.model.id}
                onList={setList}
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

const VIEWS = [['parts', 'Parts and materials'], ['constructions', 'Constructions'], ['hydraulics', 'Impellers and volutes'], ['misc', 'Miscellaneous'], ['datasheets', 'Dimensions and data sheets'], ['certification', 'Certification data'], ['doe', 'DOE compliance'], ['history', 'History']] as const;

function ModelTrail({ modelId, code, view }: { modelId?: string; code?: string; view?: string }) {
  return (
    <Breadcrumbs items={[
      { label: 'Catalog', to: '/catalog' },
      { label: 'Pumps', to: '/catalog?tab=pumps', state: modelId ? { model: modelId } : undefined },
      ...(code ? [{ label: code, to: `/catalog/models/${modelId}` }, { label: view ?? 'Model setup' }] : [{ label: 'Model setup' }]),
    ]} />
  );
}

function PartRow({
  part, busy, open, onToggle, numbersOpen, onToggleNumbers, onUpdateNumber, modelId, onList, onUpdate, allMaterials, onSaveMaterials, onResetMaterials,
}: {
  part: ModelPart;
  busy: boolean;
  open: boolean;
  onToggle: () => void;
  numbersOpen: boolean;
  onToggleNumbers: () => void;
  onUpdateNumber: (partId: string, change: Record<string, unknown>) => void;
  modelId: string;
  onList: (list: PartsList) => void;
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

      {numbersOpen && !notUsed && <PartNumbers part={part} busy={busy} onUpdate={onUpdateNumber} modelId={modelId} onList={onList} />}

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

interface FoundPart {
  part_id: string;
  part_number: string;
  pattern_number: string | null;
  revision: string;
  model_code: string;
  part_type: string;
  used_by_models: number;
}
interface WhereUsed {
  documents?: DocumentRow[];
  used_by: { part_id: string; model_id: string; model_code: string; part_type: string; owner: boolean }[];
}

function PartNumbers({
  part, busy, onUpdate, modelId, onList,
}: {
  part: ModelPart;
  busy: boolean;
  onUpdate: (partId: string, change: Record<string, unknown>) => void;
  modelId: string;
  onList: (list: PartsList) => void;
}) {
  const field = 'bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-200 font-mono w-full';
  // Which material row has its sharing panel open
  const [sharing, setSharing] = useState<string | null>(null);
  // Which material row has its drawings open
  const [drawings, setDrawings] = useState<string | null>(null);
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
        pattern number for cast parts such as casings, volutes, impellers and diffusers. A part that several
        models use can be shared, so it has one number, pattern number, revision and price everywhere.
      </p>
      {part.materials.length === 0 && <p className="text-xs text-zinc-500">This part has no allowed materials.</p>}
      <ul className="space-y-3">
        {part.materials.map(m => {
          const usedElsewhere = !!m.shared_from || (m.used_by_models ?? 0) > 0;
          return (
            <li key={m.material_id}>
              <div className="grid gap-x-3 gap-y-1 items-end grid-cols-2 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_5rem]">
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
              </div>
              {m.part_id && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-[11px]">
                  {m.shared_from && (
                    <span className="px-1.5 py-0.5 rounded bg-blue-950/60 text-blue-300">
                      Shared part of{' '}
                      <Link to={`/catalog/models/${m.shared_from.model_id}`} className="font-mono underline">{m.shared_from.model_code}</Link>
                    </span>
                  )}
                  {!m.shared_from && (m.used_by_models ?? 0) > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-blue-950/60 text-blue-300">
                      Also used by {m.used_by_models} other model{m.used_by_models === 1 ? '' : 's'}
                    </span>
                  )}
                  {usedElsewhere && <span className="text-zinc-500">A change here shows on every model that uses the part.</span>}
                  <button
                    onClick={() => { setDrawings(drawings === m.material_id ? null : m.material_id); setSharing(null); }}
                    aria-expanded={drawings === m.material_id}
                    className="text-zinc-400 hover:text-zinc-200 underline"
                  >
                    {drawings === m.material_id ? 'Close drawings' : 'Drawings and CAD'}
                  </button>
                  <button
                    onClick={() => { setSharing(sharing === m.material_id ? null : m.material_id); setDrawings(null); }}
                    aria-expanded={sharing === m.material_id}
                    className="text-zinc-400 hover:text-zinc-200 underline"
                  >
                    {sharing === m.material_id ? 'Close' : usedElsewhere ? 'Where used and sharing' : 'Share with another model'}
                  </button>
                </div>
              )}
              {m.part_id && drawings === m.material_id && (
                <div className="mt-2 border border-zinc-800 rounded bg-zinc-900 p-3">
                  <DocumentLinks
                    ownerKind="part"
                    ownerId={m.part_id}
                    sharedNote={usedElsewhere ? 'This part is used by more than one model. Its drawings are the same on all of them.' : undefined}
                  />
                </div>
              )}
              {m.part_id && sharing === m.material_id && (
                <SharePanel material={m} partName={part.display_name} modelId={modelId} onList={onList} />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// Where a part is used, and the controls to use another model's part or stop doing so
function SharePanel({
  material: m, partName, modelId, onList,
}: {
  material: PartMaterial;
  partName: string;
  modelId: string;
  onList: (list: PartsList) => void;
}) {
  const partId = m.part_id!;
  const [used, setUsed] = useState<WhereUsed | null>(null);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<FoundPart[] | null>(null);
  const [working, setWorking] = useState(false);

  useEffect(() => {
    setUsed(null);
    apiGet<WhereUsed>(`/api/pumps/parts/${partId}/where-used`).then(setUsed).catch(() => setUsed({ used_by: [] }));
  }, [partId, m.shared_from?.part_id, m.used_by_models]);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) { setFound(null); return; }
    let stale = false;
    const timer = setTimeout(() => {
      apiGet<{ parts: FoundPart[] }>(`/api/pumps/parts/search?q=${encodeURIComponent(term)}&materialId=${m.material_id}&excludeModelId=${modelId}`)
        .then(r => { if (!stale) setFound(r.parts); })
        .catch(() => { if (!stale) setFound([]); });
    }, 250);
    return () => { stale = true; clearTimeout(timer); };
  }, [query, m.material_id, modelId]);

  const act = async (action: () => Promise<PartsList>) => {
    setWorking(true);
    try {
      onList(await action());
      setQuery('');
    } catch { /* the failure is shown by the save notice */ } finally {
      setWorking(false);
    }
  };
  const use = async (target: FoundPart) => {
    const yes = await confirmDialog(
      `Use part ${target.part_number} of model ${target.model_code} for ${partName} in ${m.material_code}? This model then shows that part's number, pattern number, revision and price. Its own number ${m.part_number} is no longer used.`,
      'Use this part'
    );
    if (yes) act(() => apiPut<PartsList>(`/api/pumps/parts/${partId}/share`, { part_id: target.part_id }));
  };
  const stop = async () => {
    const yes = await confirmDialog(
      `Stop sharing ${m.part_number} with model ${m.shared_from?.model_code}? This model keeps the same numbers as its own copy, and later changes are no longer shared.`,
      'Stop sharing'
    );
    if (yes) act(() => apiDelete(`/api/pumps/parts/${partId}/share`) as unknown as Promise<PartsList>);
  };

  const others = used?.used_by.filter(u => u.model_id !== modelId) ?? [];
  return (
    <div className="mt-2 border border-zinc-800 rounded bg-zinc-900 p-3 text-xs space-y-3">
      <div>
        <div className="text-[11px] uppercase tracking-wider text-zinc-500 mb-1">Where used</div>
        {!used ? <p className="text-zinc-500">Loading...</p> : others.length === 0 ? (
          <p className="text-zinc-500">Only this model uses part {m.part_number}.</p>
        ) : (
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {used.used_by.map(u => (
              <li key={u.part_id} className="text-zinc-300">
                {u.model_id === modelId
                  ? <span className="font-mono">{u.model_code}</span>
                  : <Link to={`/catalog/models/${u.model_id}`} className="font-mono underline hover:text-white">{u.model_code}</Link>}
                <span className="text-zinc-500">{u.model_id === modelId ? ' (this model)' : ''}{u.owner ? ' (owns the part)' : ''}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {used && (used.documents?.length ?? 0) > 0 && (
        <div>
          <div className="text-[11px] uppercase tracking-wider text-zinc-500 mb-1">Drawings and documents</div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {used.documents!.map(d => <li key={d.id}><DocumentRef doc={d} className="font-mono text-zinc-200" /></li>)}
          </ul>
        </div>
      )}
      {m.shared_from ? (
        <button onClick={stop} disabled={working} className="px-3 py-1.5 rounded bg-zinc-800 text-zinc-200 hover:text-white disabled:opacity-50">
          Stop sharing
        </button>
      ) : (
        <div>
          <label className="block text-[11px] uppercase tracking-wider text-zinc-500 mb-1" htmlFor={`share-${partId}`}>
            Use an existing part of another model
          </label>
          <input
            id={`share-${partId}`}
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search by part number or pattern number"
            className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-200 w-full max-w-sm"
          />
          {found && found.length === 0 && (
            <p className="text-zinc-500 mt-1">No part in {m.material_code} on another model matches. A shared part must be the same material.</p>
          )}
          {found && found.length > 0 && (
            <ul className="mt-2 divide-y divide-zinc-800 border border-zinc-800 rounded">
              {found.map(f => (
                <li key={f.part_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 py-1.5">
                  <span className="font-mono text-zinc-100">{f.part_number}</span>
                  {f.pattern_number && <span className="text-zinc-500">pattern <span className="font-mono">{f.pattern_number}</span></span>}
                  <span className="text-zinc-400">{f.part_type}, <span className="font-mono">{f.model_code}</span>, rev {f.revision}</span>
                  {f.used_by_models > 1 && <span className="text-zinc-500">used by {f.used_by_models} models</span>}
                  <button onClick={() => use(f)} disabled={working} className="ml-auto px-2 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50">
                    Use this part
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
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
