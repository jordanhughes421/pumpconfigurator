import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useProjectStore } from '../stores/projectStore';
import { useSelectionStore } from '../stores/selectionStore';
import { useConfigurationStore } from '../stores/configurationStore';
import type { CSSProperties, ReactNode } from 'react';
import { ImpellerSpinner, SearchingPumps } from '../components/Impeller';
import { useReorder } from '../lib/motion';
import { peiText, LIQUID_KINDS, LIQUID_KIND_LABELS, glycolProperties, isGlycol, candidateFit, candidateNpshMargin, fillMessage, ratioText, rankCandidates, type LiquidKind, type PumpCandidate, type DutyPoint, type SiteConstraints } from '@magnum-opus/shared';
import { usePumpTypes } from '../lib/pumpTypes';
import { BADGE_TONE, doeBadge } from '../components/DoeSection';
import { CurveThumb } from '../components/CurveThumb';
import { useUnits } from '../lib/units';
import type { Quantity, UnitFormat } from '../lib/units';
import { EmptyState } from '../components/EmptyState';
import { CompareChart, COMPARE_COLORS } from '../components/CompareChart';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { useSalesView } from '../stores/viewModeStore';

const MAX_COMPARE = 3;

const TYPE_GROUPS: { name: string; codes: string[] }[] = [
  { name: 'Overhung', codes: ['OH1', 'OH2', 'OH3', 'OH4', 'OH5', 'OH6'] },
  { name: 'Between bearings', codes: ['BB1', 'BB2', 'BB3', 'BB4', 'BB5'] },
  { name: 'Vertically suspended', codes: ['VS1', 'VS2', 'VS3', 'VS4', 'VS5', 'VS6', 'VS7'] },
];
/** Synchronous motor speeds offered for a fixed speed search, 2 to 24 poles. */
const SPEEDS_60HZ = [3600, 1800, 1200, 900, 720, 600, 514, 450, 400, 360, 300];
const SPEEDS_50HZ = [3000, 1500, 1000, 750, 600, 500, 428, 375, 333, 300];

/** The pump types and speed of a search, in a few words. */
function searchLimits(c: Partial<SiteConstraints> | null): string {
  const types = c?.hi_type_codes?.length ? c.hi_type_codes.join(', ') : 'Any type';
  const speed = c?.vfd
    ? `VFD ${c.speed_min_rpm}\u2013${c.speed_max_rpm} rpm`
    : c?.driver_speed_rpm ? `${c.driver_speed_rpm} rpm` : 'any speed';
  return `${types} \u00B7 ${speed}`;
}

/** Each project keeps its own duty point and results; switch to them before the form reads them. */
export function SelectionPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const current = useSelectionStore(s => s.projectId);
  const openProject = useSelectionStore(s => s.openProject);
  useLayoutEffect(() => { if (projectId) openProject(projectId); }, [projectId, openProject]);
  if (!projectId || current !== projectId) return null;
  return <SelectionForm key={projectId} />;
}

function SelectionForm() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const { activeProject: loadedProject, fetchProject } = useProjectStore();
  // The store may still hold the job opened before; its certifications must not filter this search
  const activeProject = loadedProject?.id === projectId ? loadedProject : null;
  useDocumentTitle(activeProject ? `Select pumps · ${activeProject.name}` : 'Select pumps');
  const { dutyPoint, constraints, candidates, isSearching, searchedDuty, searchedConstraints, error, setDutyPoint, setConstraints, searchPumps } = useSelectionStore();
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof DutyPoint, string>>>({});
  const { createConfiguration } = useConfigurationStore();
  const u = useUnits();
  // What the person typed, in display units, so converting to metric and back does not fight their typing.
  const [typed, setTyped] = useState<Partial<Record<keyof DutyPoint, string>>>({});
  useEffect(() => { setTyped({}); }, [u.system]);
  // Pumps ticked for side-by-side comparison (by size id), cleared by a new search.
  const [compare, setCompare] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState<SortKey>('match');
  const [typeFilter, setTypeFilter] = useState('');
  // Phones: after a search the form folds into a one-line summary so the results come first.
  const [formOpen, setFormOpen] = useState(true);
  const [liquidOpen, setLiquidOpen] = useState(false);
  // Simple view: the 18 type buttons stay folded until asked for
  const sales = useSalesView();
  const [typesOpen, setTypesOpen] = useState(() => (useSelectionStore.getState().constraints.hi_type_codes ?? []).length > 0);
  const [speedError, setSpeedError] = useState('');
  // A typed fixed speed, for one that is not in the list (kept when coming back to the page).
  const [speedOther, setSpeedOther] = useState(() => {
    const n = useSelectionStore.getState().constraints.driver_speed_rpm;
    return !!n && ![...SPEEDS_60HZ, ...SPEEDS_50HZ].includes(n);
  });
  const chosenTypes: string[] = constraints.hi_type_codes ?? [];
  const showTypes = !sales || typesOpen;
  // Custom pump types (Catalog, Pump types) that have families get a group of their own
  const pumpTypes = usePumpTypes();
  const customCodes = (pumpTypes?.custom ?? []).filter(t => t.families > 0).map(t => t.code);
  const typeGroups = customCodes.length > 0 ? [...TYPE_GROUPS, { name: 'Custom', codes: customCodes }] : TYPE_GROUPS;
  const rpmField = (id: string, label: string, key: 'speed_min_rpm' | 'speed_max_rpm' | 'driver_speed_rpm') => (
    <div className="relative">
      <input
        id={id}
        type="number"
        step="any"
        inputMode="numeric"
        aria-label={label}
        aria-invalid={!!speedError}
        value={constraints[key] ?? ''}
        onFocus={e => e.target.select()}
        onChange={e => {
          const v = parseFloat(e.target.value);
          setConstraints({ [key]: isNaN(v) ? undefined : v });
          setSpeedError('');
        }}
        className={`w-full pl-3 pr-12 py-2 bg-zinc-800 border rounded text-sm font-mono text-zinc-100 focus:outline-none focus:border-blue-500 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none ${
          speedError ? 'border-red-600' : 'border-zinc-700'
        }`}
      />
      <span aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-zinc-500">rpm</span>
    </div>
  );
  useEffect(() => { setCompare([]); }, [candidates]);
  const toggleCompare = (id: string) => setCompare(prev =>
    prev.includes(id) ? prev.filter(x => x !== id) : prev.length >= MAX_COMPARE ? prev : [...prev, id]);
  const compared = compare.map(id => candidates.find(c => c.pump_size_id === id)).filter((c): c is PumpCandidate => !!c);

  useEffect(() => {
    if (projectId && !activeProject) fetchProject(projectId);
  }, [projectId, activeProject, fetchProject]);

  const handleSearch = async () => {
    const errors: Partial<Record<keyof DutyPoint, string>> = {};
    const num = (k: keyof DutyPoint) => dutyPoint[k] as number | undefined;
    if (!(Number(num('flow_m3h')) > 0)) errors.flow_m3h = 'Enter a flow greater than 0';
    if (!(Number(num('head_m')) > 0)) errors.head_m = 'Enter a head greater than 0';
    if (num('npsha_m') === undefined || Number(num('npsha_m')) < 0) errors.npsha_m = 'Enter NPSH available (0 or more)';
    if (num('fluid_sg') !== undefined && !(Number(num('fluid_sg')) > 0)) errors.fluid_sg = 'Must be greater than 0';
    let speedProblem = '';
    if (constraints.vfd) {
      const lo = Number(constraints.speed_min_rpm), hi = Number(constraints.speed_max_rpm);
      if (!(lo > 0) || !(hi > 0)) speedProblem = 'Enter the lowest and highest speed';
      else if (lo > hi) speedProblem = 'The lowest speed must not be above the highest';
    }
    setSpeedError(speedProblem);
    setFieldErrors(errors);
    if (errors.fluid_sg) setLiquidOpen(true);
    if (Object.keys(errors).length > 0 || speedProblem) { setFormOpen(true); return; }
    // Search with this job's certifications, loading the job first if it has not arrived yet
    let project = activeProject;
    if (!project && projectId) {
      await fetchProject(projectId);
      const loaded = useProjectStore.getState().activeProject;
      project = loaded?.id === projectId ? loaded : null;
    }
    if (!project) { useSelectionStore.setState({ error: 'The project could not be loaded, so its certifications are unknown. Reload and try again.' }); return; }
    await searchPumps(project.certifications, project.api610MaterialClass);
    // On a phone the results take the place of the form; it stays open when there is nothing to show.
    const after = useSelectionStore.getState();
    setFormOpen(!!after.error || after.candidates.length === 0);
  };

  // A second tap while the first pump is being created must not create another one
  const creating = useRef(false);
  const handleSelect = async (candidate: PumpCandidate) => {
    // Configure for the duty that produced these results, not whatever is in the form now.
    if (!projectId || !searchedDuty || creating.current) return;
    creating.current = true;
    let configId: string;
    try {
      configId = await createConfiguration({
        project_id: projectId,
        pump_size_id: candidate.pump_size_id,
        tag_number: '',
        service: '',
        duty_flow_m3h: Number(searchedDuty.flow_m3h),
        duty_head_m: Number(searchedDuty.head_m),
        npsha_m: Number(searchedDuty.npsha_m),
        fluid_sg: Number(searchedDuty.fluid_sg ?? 1.0),
        fluid_temp_c: Number(searchedDuty.fluid_temperature_c ?? 20),
        ...(Number(searchedDuty.fluid_viscosity_cst) > 0 ? { fluid_viscosity_cst: Number(searchedDuty.fluid_viscosity_cst) } : {}),
        ...((LIQUID_KINDS as readonly string[]).includes(searchedDuty.fluid_type ?? '') ? {
          liquid_kind: searchedDuty.fluid_type,
          ...(searchedDuty.fluid_type !== 'other' ? { fluid_name: LIQUID_KIND_LABELS[searchedDuty.fluid_type as LiquidKind] } : {}),
          ...(isGlycol(searchedDuty.fluid_type) && searchedDuty.glycol_pct != null ? { glycol_pct: searchedDuty.glycol_pct } : {}),
        } : {}),
        impeller_trim_mm: candidate.at_duty?.trim_mm ?? candidate.impeller_diameter_mm,
        speed_rpm: candidate.speed_rpm,
      });
    } catch {
      // The app-wide notice says why the pump was not created
      creating.current = false;
      return;
    }
    navigate(`/projects/${projectId}/configure/${configId}`);
  };

  const numField = (label: string, key: keyof DutyPoint, unitOrQuantity: string | { q: Quantity }, big = false) => {
    const q = typeof unitOrQuantity === 'string' ? null : unitOrQuantity.q;
    const unit = q ? u.label(q) : (unitOrQuantity as string);
    const metric = dutyPoint[key] as number | undefined;
    const shown = typed[key] ?? (metric === undefined ? '' : q ? String(Number(u.to(metric, q).toPrecision(4))) : String(metric));
    return (
    <div>
      <label htmlFor={`duty-${key}`} className="text-xs text-zinc-400 block mb-1">{label}</label>
      <div className="relative">
        <input
          id={`duty-${key}`}
          type="number"
          step="any"
          inputMode="decimal"
          aria-label={unit ? `${label} (${unit})` : label}
          value={shown}
          onFocus={e => e.target.select()}
          onChange={e => {
            setTyped({ ...typed, [key]: e.target.value });
            const v = e.target.value === '' ? undefined : parseFloat(e.target.value);
            setDutyPoint({ [key]: v === undefined || isNaN(v) ? undefined : q ? u.from(v, q) : v });
            if (fieldErrors[key]) setFieldErrors({ ...fieldErrors, [key]: undefined });
          }}
          aria-invalid={!!fieldErrors[key]}
          className={`w-full pl-3 ${unit ? 'pr-14' : 'pr-3'} bg-zinc-800 border rounded font-mono text-zinc-100 focus:outline-none focus:border-blue-500 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none ${
            big ? 'py-2.5 text-lg' : 'py-2 text-sm'
          } ${fieldErrors[key] ? 'border-red-600' : 'border-zinc-700'}`}
        />
        {unit && (
          <span aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-zinc-500">{unit}</span>
        )}
      </div>
      {fieldErrors[key] && <p className="mt-1 text-[11px] text-red-400">{fieldErrors[key]}</p>}
    </div>
    );
  };

  const collapsed = !formOpen && !!searchedDuty;
  const sameValues = (a: object, b: object | null) =>
    JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b ?? {}).sort());
  // The certifications of the job may have changed since the search answered them
  const wantedCerts: string[] = activeProject?.certifications ?? [];
  const checkedCerts: string[] = candidates[0]?.certification_fit?.checks.map(k => k.code) ?? [];
  const certsChanged = !!activeProject && candidates.length > 0 && (wantedCerts.some(c => !checkedCerts.includes(c))
    || checkedCerts.some(c => !wantedCerts.includes(c) && !(c === 'NSF372' && wantedCerts.includes('NSF61'))));
  const stale = !!searchedDuty && (certsChanged || !(sameValues(dutyPoint, searchedDuty) && sameValues(constraints, searchedConstraints)));
  const liquidSummary = [
    (LIQUID_KIND_LABELS[dutyPoint.fluid_type as LiquidKind] ?? dutyPoint.fluid_type ?? 'Water')
      + (isGlycol(dutyPoint.fluid_type) && dutyPoint.glycol_pct != null ? ` ${dutyPoint.glycol_pct} %` : ''),
    dutyPoint.fluid_sg !== undefined ? `SG ${dutyPoint.fluid_sg}` : null,
    dutyPoint.fluid_viscosity_cst !== undefined ? `${dutyPoint.fluid_viscosity_cst} cSt` : null,
    dutyPoint.fluid_temperature_c !== undefined ? u.fmt(dutyPoint.fluid_temperature_c, 'temp') : null,
  ].filter(Boolean).join(' \u00B7 ');

  // Built-in liquids: a glycol mixture fills SG and viscosity from its strength and temperature
  const glycolDuty = isGlycol(dutyPoint.fluid_type);
  const glycolNotes = glycolDuty && dutyPoint.glycol_pct != null
    ? glycolProperties(dutyPoint.fluid_type as 'ethylene_glycol', dutyPoint.glycol_pct, dutyPoint.fluid_temperature_c ?? 20).notes : [];
  function setGlycol(pct: number | undefined, kind: string | undefined) {
    const k = kind ?? dutyPoint.fluid_type;
    if (!isGlycol(k) || pct === undefined || !Number.isFinite(pct)) { setDutyPoint({ glycol_pct: pct }); return; }
    const p = glycolProperties(k, pct, dutyPoint.fluid_temperature_c ?? 20);
    setDutyPoint({ glycol_pct: pct, fluid_sg: p.sg, fluid_viscosity_cst: p.viscosityCst });
  }
  function pickLiquid(k: string) {
    if (isGlycol(k)) { setDutyPoint({ fluid_type: k }); setGlycol(dutyPoint.glycol_pct ?? 30, k); return; }
    setDutyPoint({ fluid_type: k, glycol_pct: undefined, ...(k === 'water' ? { fluid_sg: 1, fluid_viscosity_cst: 1 } : {}) });
    setTyped({});
  }
  // A temperature change re-reads the mixture's properties
  useEffect(() => {
    if (glycolDuty && dutyPoint.glycol_pct != null) setGlycol(dutyPoint.glycol_pct, undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dutyPoint.fluid_temperature_c]);
  const viscousResults = candidates.filter(c => c.at_duty?.viscous);
  const outsideMethod = viscousResults.some(c => c.at_duty?.viscous?.status === 'outside');

  const npsha = Number(searchedDuty?.npsha_m ?? 0);
  // Match rank: pumps that work first, then those with an issue, then those short of
  // NPSH. Sorting and filtering below only change what is shown, never this rank.
  const ranked = rankCandidates(candidates, npsha);
  const rankOf = new Map<string, number>(ranked.map((c, i) => [c.pump_size_id, i + 1]));
  const types: string[] = [...new Set(candidates.map(c => c.hi_type_code as string))].sort();
  const activeType = types.includes(typeFilter) ? typeFilter : '';
  const sortValue = (c: PumpCandidate): number => {
    const d = c.at_duty;
    if (sortBy === 'efficiency') return -(d ? d.efficiency_pct : c.rated_efficiency_pct);
    if (sortBy === 'power') return d ? d.power_kw : c.rated_power_kw;
    if (sortBy === 'npsh') return -(candidateNpshMargin(c, npsha) ?? -Infinity);
    return rankOf.get(c.pump_size_id) ?? 0;
  };
  const view = (list: PumpCandidate[]) => list
    .filter(c => !activeType || c.hi_type_code === activeType)
    .sort((a, b) => sortValue(a) - sortValue(b));
  const good = view(ranked.filter(c => candidateFit(c, npsha) === 'good'));
  const marginal = view(ranked.filter(c => candidateFit(c, npsha) === 'marginal'));
  const npshShort = view(ranked.filter(c => candidateFit(c, npsha) === 'npsh_short'));

  return (
    <div>
      <Breadcrumbs items={[
        { label: 'Projects', to: '/' },
        { label: activeProject?.name || 'Project', to: `/projects/${projectId}` },
        { label: 'Select pump' },
      ]} />
      <h1 className="sr-only">Select a pump</h1>

      <div className="grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[340px_minmax(0,1fr)] gap-4 lg:gap-6 items-start">
        {/* Duty point form */}
        <div className="lg:sticky lg:top-4">
          {collapsed && searchedDuty && (
            <div className="lg:hidden flex items-center justify-between gap-3 p-3 border border-zinc-800 rounded-lg bg-zinc-900">
              <div className="min-w-0">
                <div className="font-mono text-zinc-100">
                  {u.fmt(Number(searchedDuty.flow_m3h), 'flow')} at {u.fmt(Number(searchedDuty.head_m), 'head')}
                </div>
                <div className="text-xs text-zinc-400 mt-0.5">
                  NPSH available {u.fmt(Number(searchedDuty.npsha_m), 'head')} {'\u00B7'} {searchLimits(searchedConstraints)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFormOpen(true)}
                className="shrink-0 px-3 py-2 text-sm rounded border border-zinc-700 text-zinc-200 hover:bg-zinc-800"
              >
                Change
              </button>
            </div>
          )}
          <form data-no-guard
            noValidate
            onSubmit={e => { e.preventDefault(); handleSearch(); }}
            className={`space-y-3 ${collapsed ? 'hidden lg:block' : ''}`}
          >
            <div className="p-4 border border-zinc-800 rounded-lg bg-zinc-900">
              <h2 className="text-sm font-medium text-zinc-200">Duty point</h2>
              <p className="text-xs text-zinc-500 mt-0.5 mb-3">What the pump has to deliver.</p>
              <div className="grid grid-cols-2 gap-3">
                {numField('Flow', 'flow_m3h', { q: 'flow' }, true)}
                {numField('Head', 'head_m', { q: 'head' }, true)}
              </div>
              <div className="mt-3">
                {numField('NPSH available', 'npsha_m', { q: 'head' })}
              </div>
              <div className="mt-4">
                <div className="flex items-baseline justify-between gap-2 mb-1.5">
                  <span id="duty-types-label" className="text-xs text-zinc-400">Pump type</span>
                  <span className="text-[11px] text-zinc-500">
                    {chosenTypes.length === 0 ? 'Any type' : chosenTypes.length <= 3 ? chosenTypes.join(', ') : `${chosenTypes.length} chosen`}
                    {sales && (
                      <button type="button" aria-expanded={showTypes} aria-controls="duty-types" onClick={() => setTypesOpen(!showTypes)} className="ml-2 text-blue-400 hover:text-blue-300">
                        {showTypes ? 'Hide' : 'Choose'}
                      </button>
                    )}
                    {chosenTypes.length > 0 && (
                      <button type="button" onClick={() => setConstraints({ hi_type_codes: [] })} className="ml-2 text-zinc-300 hover:text-zinc-100 underline underline-offset-2">
                        Clear
                      </button>
                    )}
                  </span>
                </div>
                {showTypes && <div id="duty-types" role="group" aria-labelledby="duty-types-label" className="space-y-2">
                  {typeGroups.map(g => {
                    const allOn = g.codes.every(c => chosenTypes.includes(c));
                    return (
                      <div key={g.name}>
                        <button
                          type="button"
                          aria-pressed={allOn}
                          onClick={() => setConstraints({
                            hi_type_codes: allOn ? chosenTypes.filter(c => !g.codes.includes(c)) : [...new Set([...chosenTypes, ...g.codes])],
                          })}
                          className={`text-[11px] mb-1 hover:text-zinc-100 ${allOn ? 'text-blue-300' : 'text-zinc-500'}`}
                          title={allOn ? `Remove every ${g.name.toLowerCase()} type` : `Choose every ${g.name.toLowerCase()} type`}
                        >
                          {g.name}
                        </button>
                        <div className={g.name === 'Custom' ? 'flex flex-wrap gap-1' : 'grid grid-cols-7 gap-1'}>
                          {g.codes.map(code => {
                            const on = chosenTypes.includes(code);
                            return (
                              <button
                                key={code}
                                type="button"
                                aria-pressed={on}
                                onClick={() => setConstraints({ hi_type_codes: on ? chosenTypes.filter(c => c !== code) : [...chosenTypes, code] })}
                                className={`py-1.5 ${g.name === 'Custom' ? 'px-2' : ''} rounded border font-mono text-xs focus:outline-none focus-visible:ring-1 focus-visible:ring-blue-500 ${
                                  on ? 'border-blue-500 bg-blue-600 text-white' : 'border-zinc-700 bg-zinc-800 text-zinc-300 hover:border-zinc-500'
                                }`}
                              >
                                {code}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>}
              </div>
              <div className="mt-4">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label htmlFor={constraints.vfd ? 'duty-speed-min' : 'duty-speed'} className="text-xs text-zinc-400">Speed</label>
                  <label className="flex items-center gap-1.5 text-xs text-zinc-300">
                    <input
                      type="checkbox"
                      checked={constraints.vfd || false}
                      onChange={e => {
                        const top = constraints.speed_max_rpm ?? constraints.driver_speed_rpm ?? 1800;
                        setConstraints(e.target.checked
                          ? { vfd: true, speed_max_rpm: top, speed_min_rpm: constraints.speed_min_rpm ?? Math.round(top / 2) }
                          : { vfd: false });
                        setSpeedError('');
                      }}
                      className="rounded border-zinc-600 bg-zinc-800"
                    />
                    Variable speed drive (VFD)
                  </label>
                </div>
                {constraints.vfd ? (
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                    {rpmField('duty-speed-min', 'Lowest speed (rpm)', 'speed_min_rpm')}
                    <span className="text-xs text-zinc-500">to</span>
                    {rpmField('duty-speed-max', 'Highest speed (rpm)', 'speed_max_rpm')}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      id="duty-speed"
                      value={speedOther ? 'other' : constraints.driver_speed_rpm ?? ''}
                      onChange={e => {
                        setSpeedOther(e.target.value === 'other');
                        if (e.target.value !== 'other') setConstraints({ driver_speed_rpm: e.target.value ? Number(e.target.value) : undefined });
                      }}
                      className={`${speedOther ? '' : 'col-span-2'} w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500`}
                    >
                      <option value="">Any speed</option>
                      <optgroup label="60 Hz">
                        {SPEEDS_60HZ.map(n => <option key={n} value={n}>{n} rpm</option>)}
                      </optgroup>
                      <optgroup label="50 Hz">
                        {SPEEDS_50HZ.filter(n => !SPEEDS_60HZ.includes(n)).map(n => <option key={n} value={n}>{n} rpm</option>)}
                      </optgroup>
                      <option value="other">Other speed</option>
                    </select>
                    {speedOther && rpmField('duty-speed-other', 'Speed (rpm)', 'driver_speed_rpm')}
                  </div>
                )}
                {speedError && <p className="mt-1 text-[11px] text-red-400">{speedError}</p>}
                <p className="mt-1.5 text-[11px] text-zinc-500">
                  {constraints.vfd
                    ? 'Each pump is run at the speed in this range that meets the duty, never above its catalog speed.'
                    : constraints.driver_speed_rpm
                      ? `Lists pumps rated ${Math.round(constraints.driver_speed_rpm * 0.95)} to ${constraints.driver_speed_rpm} rpm, which allows for motor slip.`
                      : 'Pumps of every catalog speed are listed.'}
                </p>
              </div>
              {(activeProject?.certifications?.length ?? 0) > 0 && (
                <p className="mt-3 text-xs text-zinc-500">
                  Each result says whether it can meet the project's certifications:{' '}
                  <Link to={`/projects/${projectId}`} className="text-zinc-300 hover:text-zinc-100">{activeProject!.certifications.join(', ')}</Link>
                </p>
              )}
            </div>

            <div className="border border-zinc-800 rounded-lg bg-zinc-900">
              <button
                type="button"
                aria-expanded={liquidOpen}
                aria-controls="duty-liquid"
                onClick={() => setLiquidOpen(!liquidOpen)}
                className="w-full flex items-center justify-between gap-3 p-4 text-left"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-zinc-200">Liquid</span>
                  {!liquidOpen && <span className="block text-xs text-zinc-500 mt-0.5 truncate">{liquidSummary}</span>}
                </span>
                <span aria-hidden="true" className="text-zinc-500 text-xs">{liquidOpen ? '\u25B2' : '\u25BC'}</span>
              </button>
              <div id="duty-liquid" hidden={!liquidOpen} className="px-4 pb-4">
                <div className="grid grid-cols-3 gap-3">
                  <div className={glycolDuty ? 'col-span-2' : 'col-span-3'}>
                    <label htmlFor="duty-fluid" className="text-xs text-zinc-400 block mb-1">Liquid</label>
                    <select
                      id="duty-fluid"
                      value={(LIQUID_KINDS as readonly string[]).includes(dutyPoint.fluid_type ?? 'water') ? (dutyPoint.fluid_type ?? 'water') : 'other'}
                      onChange={e => pickLiquid(e.target.value)}
                      className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500"
                    >
                      {LIQUID_KINDS.map(k => <option key={k} value={k}>{LIQUID_KIND_LABELS[k]}</option>)}
                    </select>
                  </div>
                  {glycolDuty && (
                    <div>
                      <label htmlFor="duty-glycol" className="text-xs text-zinc-400 block mb-1">Glycol, % by mass</label>
                      <input
                        id="duty-glycol" type="number" step="any" inputMode="decimal" min={0} max={60}
                        value={dutyPoint.glycol_pct ?? ''}
                        onChange={e => setGlycol(e.target.value === '' ? undefined : Number(e.target.value), undefined)}
                        className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded text-sm font-mono text-zinc-100 focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-3 mt-3">
                  {glycolDuty ? (
                    <>
                      {numField('Temperature', 'fluid_temperature_c', { q: 'temp' })}
                      <ReadOnlyValue label="Specific gravity" value={dutyPoint.fluid_sg !== undefined ? String(dutyPoint.fluid_sg) : '--'} />
                      <ReadOnlyValue label="Viscosity" value={dutyPoint.fluid_viscosity_cst !== undefined ? u.fmt(dutyPoint.fluid_viscosity_cst, 'viscosity') : '--'} />
                    </>
                  ) : (
                    <>
                      {numField('Specific gravity', 'fluid_sg', '')}
                      {numField('Viscosity', 'fluid_viscosity_cst', 'cSt')}
                      {numField('Temperature', 'fluid_temperature_c', { q: 'temp' })}
                    </>
                  )}
                </div>
                {glycolNotes.length > 0 && <p className="mt-2 text-xs text-amber-400" role="alert">{glycolNotes.join(' ')}</p>}
                <p className="mt-3 text-xs text-zinc-500">
                  {glycolDuty ? 'Specific gravity and viscosity are typical values for the mixture at the temperature. ' : ''}
                  A viscous liquid is corrected by ANSI/HI 9.6.7: pumps are trimmed and ranked on the corrected curves, and power includes the specific gravity.
                </p>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSearching}
              className="w-full px-4 py-3 bg-blue-600 text-white text-sm font-medium rounded hover:bg-blue-500 disabled:opacity-50 transition-colors"
            >
              {isSearching ? <span className="inline-flex items-center gap-2"><ImpellerSpinner /> Searching...</span> : 'Search pumps'}
            </button>
            {error && <p role="alert" className="text-red-400 text-sm">{error}</p>}
          </form>
        </div>

        {/* Candidate Results */}
        <div className="min-w-0 space-y-5">
          {isSearching && <SearchingPumps duty={`${u.fmt(Number(dutyPoint.flow_m3h), 'flow')} at ${u.fmt(Number(dutyPoint.head_m), 'head')}`} />}

          {!isSearching && viscousResults.length > 0 && (
            <div className={`px-3 py-2 rounded-lg border text-sm ${outsideMethod ? 'border-amber-800/60 bg-amber-950/30 text-amber-200' : 'border-zinc-800 bg-zinc-900 text-zinc-300'}`} data-testid="viscous-note">
              Corrected for viscosity ({u.fmt(Number(searchedDuty?.fluid_viscosity_cst), 'viscosity')}) by ANSI/HI 9.6.7: head, efficiency and power are on the liquid, and power includes SG {Number(searchedDuty?.fluid_sg ?? 1)}.
              {outsideMethod && ' Some pumps are outside the method\u2019s range (B over 40 or over 3000 cSt): confirm their values with a test on the liquid.'}
            </div>
          )}

          {!isSearching && searchedDuty && stale && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border border-amber-800/60 bg-amber-950/30 text-sm text-amber-200">
              <span>The inputs have changed since this search.</span>
              <button type="button" onClick={handleSearch} className="px-3 py-1 text-xs font-medium rounded bg-amber-600 text-white hover:bg-amber-500">
                Search again
              </button>
            </div>
          )}

          {!isSearching && searchedDuty && candidates.length > 0 && (
            <>
              <p data-tour="results" className="text-sm text-zinc-400">
                <span className="block text-base text-zinc-100 font-medium mb-1">
                  {candidates.length} {candidates.length === 1 ? 'pump' : 'pumps'} for{' '}
                  <span className="font-mono">{u.fmt(Number(searchedDuty.flow_m3h), 'flow')}</span> at{' '}
                  <span className="font-mono">{u.fmt(Number(searchedDuty.head_m), 'head')}</span>
                </span>
                Values are at the duty flow with the impeller trimmed for the duty head{searchedConstraints?.vfd ? ', at the speed the drive would run each pump' : ''}.
                {candidates.length > 1 && compared.length === 0 && ' Tick Compare on up to three pumps to see them side by side.'}
              </p>
              {candidates.length > 1 && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
                  <label className="flex items-center gap-2 text-zinc-400">
                    Sort by
                    <select
                      value={sortBy}
                      onChange={e => setSortBy(e.target.value as SortKey)}
                      className="px-2 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-zinc-100 focus:outline-none focus:border-blue-500"
                    >
                      <option value="match">Best match</option>
                      <option value="efficiency">Highest efficiency</option>
                      <option value="power">Lowest power</option>
                      <option value="npsh">Largest NPSH margin</option>
                    </select>
                  </label>
                  {types.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by pump type">
                      <span className="text-zinc-400 mr-0.5">Type</span>
                      {['', ...types].map(t => (
                        <button
                          key={t || 'all'}
                          type="button"
                          aria-pressed={activeType === t}
                          onClick={() => setTypeFilter(t)}
                          className={`px-2 py-1 rounded border font-mono ${
                            activeType === t
                              ? 'border-blue-600 bg-blue-900/30 text-blue-200'
                              : 'border-zinc-700 bg-zinc-800 text-zinc-300 hover:border-zinc-500'
                          }`}
                        >
                          {t || 'All'}
                        </button>
                      ))}
                    </div>
                  )}
                  {sortBy !== 'match' && <span className="text-zinc-500">The # column still shows the match rank.</span>}
                </div>
              )}
              {compared.length > 0 && (
                <ComparePanel
                  candidates={compared}
                  npsha={npsha}
                  dutyFlow={Number(searchedDuty.flow_m3h)}
                  dutyHead={Number(searchedDuty.head_m)}
                  onSelect={handleSelect}
                  onRemove={toggleCompare}
                  onClear={() => setCompare([])}
                />
              )}
              {good.length > 0 && (
                <ResultGroup title="Recommended" candidates={good} rankOf={rankOf} npsha={npsha} dutyFlow={Number(searchedDuty.flow_m3h)} dutyHead={Number(searchedDuty.head_m)} onSelect={handleSelect} compare={compare} onToggleCompare={toggleCompare} />
              )}
              {marginal.length > 0 && (
                <ResultGroup
                  title="Marginal fits"
                  note="These give the flow and head but have an issue, shown under each pump. One marked red cannot be quoted unless engineering approves it."
                  candidates={marginal}
                  rankOf={rankOf}
                  npsha={npsha}
                  dutyFlow={Number(searchedDuty.flow_m3h)}
                  dutyHead={Number(searchedDuty.head_m)}
                  onSelect={handleSelect}
                  compare={compare}
                  onToggleCompare={toggleCompare}
                />
              )}
              {npshShort.length > 0 && (
                <ResultGroup
                  title="Not enough NPSH"
                  note={`These need more than the ${u.fmt(npsha, 'head')} of NPSH available, so they would cavitate at the duty point.`}
                  candidates={npshShort}
                  rankOf={rankOf}
                  npsha={npsha}
                  dutyFlow={Number(searchedDuty.flow_m3h)}
                  dutyHead={Number(searchedDuty.head_m)}
                  onSelect={handleSelect}
                  compare={compare}
                  onToggleCompare={toggleCompare}
                />
              )}
            </>
          )}

          {!isSearching && searchedDuty && candidates.length === 0 && !error && (
            <div className="p-6 border border-zinc-800 rounded-lg bg-zinc-900 text-sm">
              <p className="text-zinc-200 font-medium">
                No pumps match {u.fmt(Number(searchedDuty.flow_m3h), 'flow')} at {u.fmt(Number(searchedDuty.head_m), 'head')}.
              </p>
              <p className="text-zinc-400 mt-2">
                A pump is listed when the duty flow is inside its flow range and it can be trimmed to give the duty head at that
                flow{searchedConstraints?.vfd ? ' at the speed it would run at' : ''}. This search was limited to{' '}
                {searchLimits(searchedConstraints).replace(' \u00B7 ', ', ')}. Try more pump types or another speed, or check the flow and head units.
              </p>
            </div>
          )}

          {!isSearching && !searchedDuty && !error && (
            <EmptyState title="Enter the duty point and search">
              <p>
                Every pump that can reach the flow and head is listed, best match first, with its efficiency, power,
                NPSH margin and trimmed impeller at your duty point.
              </p>
              <p>Tick up to three pumps to compare their curves side by side, then select one to configure it.</p>
            </EmptyState>
          )}
        </div>
      </div>
    </div>
  );
}

function ReadOnlyValue({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="text-xs text-zinc-400 block mb-1">{label}</span>
      <span className="block w-full px-3 py-2 bg-zinc-900 border border-zinc-800 rounded text-sm font-mono text-zinc-300" title="Looked up for the mixture">{value}</span>
    </div>
  );
}

/** The running speed, and the catalog speed when a drive slows the pump down. */
function speedText(c: PumpCandidate): string {
  return c.rated_speed_rpm && c.rated_speed_rpm !== c.speed_rpm ? `${c.speed_rpm} of ${c.rated_speed_rpm} rpm` : `${c.speed_rpm} rpm`;
}

interface Issue { level: 'red' | 'amber' | 'not_checked'; text: string }

/** What to know about a candidate at the duty point, worst first. Red cannot be quoted without engineering. */
function fitIssues(c: PumpCandidate, u: UnitFormat): Issue[] {
  const issues: Issue[] = [];
  for (const g of c.guardrails ?? []) {
    if (g.level !== 'ok') issues.push({ level: g.level, text: fillMessage(g.template, g.values, v => u.fmt(v.value, v.quantity)) });
  }
  if (c.at_duty && !c.at_duty.meets_head) issues.push({ level: 'amber', text: `Reaches only ${u.fmt(c.at_duty.head_m, 'head')} at full impeller diameter` });
  for (const k of c.certification_fit?.checks ?? []) {
    if (k.status === 'cannot') issues.push({ level: 'amber', text: `Cannot meet ${k.code}: ${k.reason}` });
  }
  const order = { red: 0, amber: 1, not_checked: 2 };
  return issues.sort((x, y) => order[x.level] - order[y.level]);
}

interface Row {
  head: string; eff: string; power: string; npshr: string; margin: number; ratio: number | null; trim: string; pct: string;
  region: string; rated: boolean;
}

type SortKey = 'match' | 'efficiency' | 'power' | 'npsh';

/** Values to display: at-duty when the size has curves, catalog rated values otherwise. */
function rowValues(c: PumpCandidate, npsha: number, u: UnitFormat): Row {
  const d = c.at_duty;
  const ratio = c.guardrails?.find(g => g.key === 'npsh')?.value ?? null;
  const regionKnown = c.guardrails?.find(g => g.key === 'region')?.level !== 'not_checked';
  if (d) {
    return {
      head: u.num(d.head_m, 'head'), eff: d.efficiency_pct.toFixed(1), power: u.num(d.power_kw, 'power'),
      npshr: u.num(d.npshr_m, 'head'), margin: d.npsh_margin_m, ratio, trim: u.num(d.trim_mm, 'length'), pct: regionKnown ? d.pct_of_bep.toFixed(0) : '--',
      region: regionKnown ? d.operating_region : 'unknown', rated: false,
    };
  }
  return {
    head: u.num(c.rated_head_m, 'head'), eff: c.rated_efficiency_pct.toFixed(1), power: u.num(c.rated_power_kw, 'power'),
    npshr: c.npshr_at_bep_m > 0 ? u.num(c.npshr_at_bep_m, 'head') : '--', margin: candidateNpshMargin(c, npsha) ?? NaN, ratio, trim: u.num(c.impeller_diameter_mm, 'length'),
    pct: regionKnown ? c.pct_of_bep.toFixed(0) : '--', region: regionKnown ? c.operating_region : 'unknown', rated: true,
  };
}

const marginText = (m: number, u: UnitFormat) => (isNaN(m) ? '--' : u.num(m, 'head'));

function CompareToggle({ c, compare, onToggle }: { c: PumpCandidate; compare: string[]; onToggle: (id: string) => void }) {
  const checked = compare.includes(c.pump_size_id);
  const full = !checked && compare.length >= MAX_COMPARE;
  return (
    <label
      className={`inline-flex items-center gap-1.5 text-[11px] font-sans ${full ? 'text-zinc-600' : 'text-zinc-400 cursor-pointer'}`}
      title={full ? `Compare up to ${MAX_COMPARE} pumps at a time` : undefined}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={full}
        onChange={() => onToggle(c.pump_size_id)}
        className="rounded border-zinc-600 bg-zinc-800"
      />
      Compare
    </label>
  );
}

function ComparePanel({ candidates, npsha, dutyFlow, dutyHead, onSelect, onRemove, onClear }: {
  candidates: PumpCandidate[]; npsha: number; dutyFlow: number; dutyHead: number;
  onSelect: (c: PumpCandidate) => void; onRemove: (id: string) => void; onClear: () => void;
}) {
  const u = useUnits();
  const rows = candidates.map(c => rowValues(c, npsha, u));
  // Highlight the best value in a row when there is something to compare.
  const best = (vals: number[], higher: boolean) => {
    if (vals.length < 2 || vals.some(v => isNaN(v))) return -1;
    const target = higher ? Math.max(...vals) : Math.min(...vals);
    return vals.filter(v => v === target).length === 1 ? vals.indexOf(target) : -1;
  };
  const lines: { label: string; cells: string[]; best: number }[] = [
    { label: `Head (${u.label('head')})`, cells: rows.map(r => r.head), best: -1 },
    { label: 'Efficiency (%)', cells: rows.map(r => r.eff), best: best(rows.map(r => Number(r.eff)), true) },
    { label: `Power (${u.label('power')})`, cells: rows.map(r => r.power), best: best(rows.map(r => Number(r.power)), false) },
    { label: `NPSH required (${u.label('head')})`, cells: rows.map(r => r.npshr), best: best(rows.map(r => Number(r.npshr)), false) },
    { label: `NPSH margin (${u.label('head')})`, cells: rows.map(r => marginText(r.margin, u)), best: best(rows.map(r => r.margin), true) },
    { label: '% of BEP flow', cells: rows.map(r => `${r.pct}%`), best: best(rows.map(r => Math.abs(100 - Number(r.pct))), false) },
    { label: `Impeller (${u.label('length')})`, cells: rows.map(r => r.trim), best: -1 },
    { label: 'Speed (rpm)', cells: candidates.map(c => String(c.speed_rpm)), best: -1 },
    { label: 'Score', cells: candidates.map(c => c.score.toFixed(0)), best: best(candidates.map(c => c.score), true) },
  ];
  return (
    <section className="p-3 sm:p-4 border border-zinc-700 rounded-lg bg-zinc-900">
      <div className="flex items-center justify-between gap-2 mb-2">
        <h3 className="text-sm font-medium text-zinc-200">Comparison</h3>
        <button type="button" onClick={onClear} className="text-xs text-zinc-400 hover:text-zinc-200">Clear</button>
      </div>
      <CompareChart candidates={candidates} dutyFlow={dutyFlow} dutyHead={dutyHead} />
      <div className="overflow-x-auto mt-3">
        <table className="w-full text-xs">
          <thead>
            <tr>
              <th className="text-left font-normal text-zinc-500 pr-3 pb-2"></th>
              {candidates.map((c, i) => (
                <th key={c.pump_size_id} className="text-right align-bottom px-1 sm:px-2 pb-2 min-w-[4.5rem] sm:min-w-[7.5rem]">
                  <span className="inline-block w-2.5 h-2.5 rounded-full mr-1.5" style={{ background: COMPARE_COLORS[i % COMPARE_COLORS.length] }} />
                  <span className="font-mono text-zinc-100 break-all">{c.model_code}</span>
                  <div className="font-mono font-normal text-[10px] text-zinc-500 break-all">{c.size_designation}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-zinc-800">
              <td className="py-1.5 pr-2 text-zinc-400 sm:whitespace-nowrap">Operating region</td>
              {rows.map((r, i) => <td key={i} className="py-1.5 px-1 sm:px-2 text-right"><RegionBadge region={r.region} /></td>)}
            </tr>
            {candidates.some(c => doeBadge(c.doe)) && (
              <tr className="border-t border-zinc-800">
                <td className="py-1.5 pr-2 text-zinc-400 sm:whitespace-nowrap">DOE PEI</td>
                {candidates.map(c => (
                  <td key={c.pump_size_id} className="py-1.5 px-1 sm:px-2 text-right font-mono text-zinc-200">
                    {c.doe ? (peiText(c.doe) ?? doeBadge(c.doe)?.text ?? '') : ''}
                  </td>
                ))}
              </tr>
            )}
            {candidates.some(c => c.certification_fit) && (
              <tr className="border-t border-zinc-800 align-top">
                <td className="py-1.5 pr-2 text-zinc-400 sm:whitespace-nowrap">Certifications</td>
                {candidates.map(c => <td key={c.pump_size_id} className="py-1.5 px-1 sm:px-2 text-right"><CertTag c={c} /></td>)}
              </tr>
            )}
            {lines.map(l => (
              <tr key={l.label} className="border-t border-zinc-800">
                <td className="py-1.5 pr-2 text-zinc-400 sm:whitespace-nowrap">{l.label}</td>
                {l.cells.map((v, i) => (
                  <td key={i} className={`py-1.5 px-1 sm:px-2 text-right font-mono ${l.best === i ? 'text-green-400' : 'text-zinc-200'}`}>{v}</td>
                ))}
              </tr>
            ))}
            <tr className="border-t border-zinc-800">
              <td></td>
              {candidates.map(c => (
                <td key={c.pump_size_id} className="pt-2 px-1 sm:px-2">
                  <div className="flex flex-col-reverse items-end gap-1.5 sm:flex-row sm:justify-end sm:items-center sm:gap-2">
                    <button type="button" onClick={() => onRemove(c.pump_size_id)} className="text-[11px] text-zinc-500 hover:text-zinc-300">Remove</button>
                    <button type="button" onClick={() => onSelect(c)} className="px-2 py-1 text-xs bg-blue-600 text-white rounded hover:bg-blue-500">Select</button>
                  </div>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] text-zinc-500">Green marks the best value in a row.</p>
    </section>
  );
}

function ResultGroup({ title, note, candidates, rankOf, npsha, dutyFlow, dutyHead, onSelect, compare, onToggleCompare }: {
  title: string; note?: string; candidates: PumpCandidate[]; rankOf: Map<string, number>; npsha: number;
  dutyFlow: number; dutyHead: number;
  onSelect: (c: PumpCandidate) => void; compare: string[]; onToggleCompare: (id: string) => void;
}) {
  const u = useUnits();
  const th = 'px-2 py-2 text-zinc-400 font-medium whitespace-nowrap';
  // Sorting slides the pumps to their new places
  const list = useReorder<HTMLElement>(candidates.map(c => c.pump_size_id).join());
  return (
    <section ref={list}>
      <h3 className="text-sm font-medium text-zinc-300">{title} <span className="text-zinc-500 font-normal">({candidates.length})</span></h3>
      {note && <p className="text-xs text-zinc-500 mt-0.5">{note}</p>}

      {/* Phones: one card per pump */}
      <div className="md:hidden space-y-3 mt-2">
        {candidates.map((c, i) => {
          const v = rowValues(c, npsha, u);
          const issues = fitIssues(c, u);
          return (
            <div key={c.pump_size_id} data-flip={c.pump_size_id} style={{ '--i': i } as CSSProperties} className="anim-rise p-3 border border-zinc-800 rounded-lg bg-zinc-900">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm text-zinc-100 font-mono break-words">
                    <span className="text-zinc-500 mr-2">{rankOf.get(c.pump_size_id)}</span>{c.model_code}
                  </div>
                  <div className="text-xs text-zinc-400 font-mono break-words">{c.size_designation} {'\u00B7'} {c.hi_type_code}</div>
                  <DoeTag c={c} />
                        <CertTag c={c} besideIssues />
                </div>
                <RegionBadge region={v.region} />
              </div>
              {v.rated && <p className="text-[11px] text-zinc-500 mt-1">Catalog rated values; no curve on file.</p>}
              {!v.rated && <div className="mt-2"><CurveThumb candidate={c} dutyFlow={dutyFlow} dutyHead={dutyHead} /></div>}
              <div className="grid grid-cols-3 gap-x-3 gap-y-2 mt-3">
                <Stat label="Head" value={`${v.head} ${u.label('head')}`} />
                <Stat label="Efficiency" value={`${v.eff}%`} />
                <Stat label="Power" value={`${v.power} ${u.label('power')}`} />
                <Stat label="NPSHr" value={`${v.npshr} ${u.label('head')}`} />
                <Stat label="NPSH margin" value={isNaN(v.margin) ? '--' : `${u.fmt(v.margin, 'head')}${v.ratio === null ? '' : ` (\u00D7${ratioText(v.ratio)})`}`} bad={v.margin < 0} />
                <Stat label="% BEP" value={`${v.pct}%`} />
                <Stat label="Trim" value={`${v.trim} ${u.label('length')}`} />
                <Stat label="Speed" value={speedText(c)} />
                <Stat label="Score" value={c.score.toFixed(0)} />
              </div>
              <Issues issues={issues} />
              {c.score_breakdown && (
                <details className="mt-2 text-xs text-zinc-400">
                  <summary className="cursor-pointer text-zinc-500">How the score was built</summary>
                  <ScoreBreakdown c={c} />
                </details>
              )}
              <div className="mt-2"><CompareToggle c={c} compare={compare} onToggle={onToggleCompare} /></div>
              <button
                onClick={() => onSelect(c)}
                className="mt-3 w-full px-3 py-2 text-sm bg-blue-600 text-white rounded hover:bg-blue-500"
              >
                Select
              </button>
            </div>
          );
        })}
      </div>

      {/* Tablets and up: table */}
      <div className="hidden md:block border border-zinc-800 rounded-lg mt-2">
        {/* Visible overflow on wide screens so the score popover is not clipped */}
        <div className="overflow-x-auto xl:overflow-visible rounded-lg">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-zinc-900 border-b border-zinc-800 align-bottom">
                <th className={`text-left ${th}`}>#</th>
                <th className={`text-left ${th}`}>Pump</th>
                <th className={`text-left ${th}`}>Curve</th>
                <th className={`text-right ${th}`}>Trim<Unit>{u.label('length')}</Unit></th>
                <th className={`text-right ${th}`}>Head<Unit>{u.label('head')}</Unit></th>
                <th className={`text-right ${th}`}>Eff<Unit>%</Unit></th>
                <th className={`text-right ${th}`}>Power<Unit>{u.label('power')}</Unit></th>
                <th className={`text-right ${th}`}>NPSHr<Unit>{u.label('head')}</Unit></th>
                <th className={`text-right ${th}`}>Margin<Unit>{u.label('head')}</Unit></th>
                <th className={`text-right ${th}`}>BEP flow<Unit>%</Unit></th>
                <th className={`text-right ${th}`}>Score<Unit>{'\u00A0'}</Unit></th>
                <th className="px-2 py-2 sticky right-0 bg-zinc-900"></th>
              </tr>
            </thead>
            <tbody>
              {candidates.map((c, i) => {
                const v = rowValues(c, npsha, u);
                const issues = fitIssues(c, u);
                const picked = compare.includes(c.pump_size_id);
                const td = 'px-2 py-2.5 font-mono text-right text-zinc-300 whitespace-nowrap';
                const bg = picked ? 'bg-blue-950/30' : '';
                return (
                  <Fragment key={c.pump_size_id}>
                    <tr data-flip={`row-${c.pump_size_id}`} style={{ '--i': i } as CSSProperties} className={`anim-rise border-t border-zinc-800 first:border-t-0 align-middle ${bg}`}>
                      <td className="pl-3 pr-1 py-2.5 text-zinc-500 font-mono">{rankOf.get(c.pump_size_id)}</td>
                      <td className="px-2 py-2.5">
                        <div className="text-zinc-100 font-mono text-[13px]">{c.model_code}</div>
                        <div className="text-zinc-400 font-mono text-[11px] whitespace-nowrap">{c.size_designation}</div>
                        <div className="text-zinc-500 font-mono text-[11px] whitespace-nowrap">{c.hi_type_code} {'\u00B7'} {speedText(c)}</div>
                        <DoeTag c={c} />
                        <CertTag c={c} besideIssues />
                      </td>
                      <td className="px-2 py-2">
                        {v.rated
                          ? <span className="block w-28 text-[11px] text-zinc-500">Catalog rated values; no curve on file.</span>
                          : <CurveThumb candidate={c} dutyFlow={dutyFlow} dutyHead={dutyHead} />}
                      </td>
                      <td className={td}>{v.trim}</td>
                      <td className={td}>{v.head}</td>
                      <td className={`${td} !text-zinc-100`}>{v.eff}</td>
                      <td className={td}>{v.power}</td>
                      <td className={td}>{v.npshr}</td>
                      <td className={`${td} ${v.margin < 0 ? '!text-red-400' : ''}`}>{marginText(v.margin, u)}
                        {v.ratio !== null && <div className="text-[11px] text-zinc-500" title="NPSH available over NPSH required">{'\u00D7'}{ratioText(v.ratio)}</div>}
                      </td>
                      <td className={td}>
                        <span className="mr-1.5">{v.pct}</span><RegionBadge region={v.region} />
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        <span className="relative inline-block group">
                          <button
                            type="button"
                            className="font-mono font-medium text-zinc-100 underline decoration-dotted decoration-zinc-600 underline-offset-4"
                            aria-label={`Score ${c.score.toFixed(0)}, show how it was built`}
                          >
                            {c.score.toFixed(0)}
                          </button>
                          {c.score_breakdown && (
                            <span className="hidden group-hover:block group-focus-within:block absolute right-0 top-6 z-20 w-72 p-3 text-left rounded border border-zinc-700 bg-zinc-900 shadow-lg">
                              <ScoreBreakdown c={c} />
                            </span>
                          )}
                        </span>
                      </td>
                      <td className={`pl-2 pr-3 py-2 sticky right-0 ${picked ? 'bg-[#0b1226]' : 'bg-zinc-950'}`}>
                        <div className="flex flex-col items-end gap-1.5">
                          <button
                            onClick={() => onSelect(c)}
                            className="px-3 py-1.5 text-xs font-medium bg-blue-600 text-white rounded hover:bg-blue-500"
                          >
                            Select
                          </button>
                          <CompareToggle c={c} compare={compare} onToggle={onToggleCompare} />
                        </div>
                      </td>
                    </tr>
                    {issues.length > 0 && (
                      <tr data-flip={`issues-${c.pump_size_id}`} style={{ '--i': i } as CSSProperties} className={`anim-rise ${bg}`}>
                        <td></td>
                        <td colSpan={11} className="px-2 pb-2.5 -mt-1"><Issues issues={issues} /></td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

/** The unit under a column heading. */
function Unit({ children }: { children: ReactNode }) {
  return <span className="block text-[10px] font-normal font-mono text-zinc-500">{children}</span>;
}

function Stat({ label, value, bad }: { label: string; value: string; bad?: boolean }) {
  return (
    <div>
      <div className="text-[10px] text-zinc-500">{label}</div>
      <div className={`font-mono text-sm ${bad ? 'text-red-400' : 'text-zinc-100'}`}>{value}</div>
    </div>
  );
}

const ISSUE_TONE: Record<Issue['level'], string> = { red: 'text-red-400', amber: 'text-amber-400', not_checked: 'text-zinc-400' };
const ISSUE_WORD: Record<Issue['level'], string> = { red: 'Stops a quote: ', amber: 'Warning: ', not_checked: '' };

function Issues({ issues }: { issues: Issue[] }) {
  if (issues.length === 0) return null;
  return (
    <ul className="mt-1.5 space-y-0.5">
      {issues.map(i => (
        <li key={i.text} className={`text-[11px] font-sans ${ISSUE_TONE[i.level]}`}>
          <span aria-hidden="true">{i.level === 'red' ? '\u2716' : i.level === 'amber' ? '\u26A0' : '?'} </span>
          <span className="sr-only">{ISSUE_WORD[i.level]}</span>{i.text}
        </li>
      ))}
    </ul>
  );
}

function ScoreBreakdown({ c }: { c: PumpCandidate }) {
  return (
    <span className="block mt-1 space-y-1 text-xs font-sans">
      {(c.score_breakdown ?? []).map(b => (
        <span key={b.label} className="flex justify-between gap-3">
          <span className="text-zinc-400">{b.label}</span>
          <span className={`font-mono ${b.points < 0 ? 'text-red-400' : 'text-zinc-200'}`}>
            {b.points > 0 && b.label !== 'Base score' ? '+' : ''}{b.points.toFixed(1)}
          </span>
        </span>
      ))}
      <span className="flex justify-between gap-3 pt-1 border-t border-zinc-700">
        <span className="text-zinc-300">Score</span>
        <span className="font-mono text-zinc-100">{c.score.toFixed(1)}</span>
      </span>
    </span>
  );
}

function RegionBadge({ region }: { region: string }) {
  const colors: Record<string, string> = {
    POR: 'bg-green-900/50 text-green-400 border-green-800',
    AOR: 'bg-amber-900/50 text-amber-400 border-amber-800',
    outside: 'bg-red-900/50 text-red-400 border-red-800',
    unknown: 'bg-zinc-800 text-zinc-300 border-zinc-600',
  };
  const meaning: Record<string, string> = {
    POR: 'Preferred operating region',
    AOR: 'Allowable operating region',
    outside: 'Outside the allowable operating region',
    unknown: 'The best efficiency flow is not on file',
  };
  return (
    <span title={meaning[region] || meaning.outside} className={`px-1.5 py-0.5 text-[10px] font-sans rounded border ${colors[region] || colors.outside}`}>
      {region === 'unknown' ? 'Not checked' : region}
    </span>
  );
}

/** DOE class and PEI of a candidate as entered in model setup, or what is missing */
function DoeTag({ c }: { c: PumpCandidate }) {
  const sales = useSalesView();
  const b = doeBadge(c.doe);
  if (!b || !c.doe) return null;
  // Simple view: catalog set-up gaps (scope not set, PEI not entered, not covered) are for engineering
  if (sales && !['rated', 'above_limit'].includes(c.doe.status)) return null;
  const pei = peiText(c.doe);
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px]" title={c.doe.note ?? undefined}>
      <span className={`rounded border px-1.5 py-px ${BADGE_TONE[b.tone]}`}>{b.text}</span>
      {pei && <span className="font-mono text-zinc-400 whitespace-nowrap">{pei}</span>}
    </div>
  );
}

/** Whether the pump can meet the certifications of the search. What rules a pump out is in its issues; what is left to check opens here. */
function CertTag({ c, besideIssues }: { c: PumpCandidate; besideIssues?: boolean }) {
  const fit = c.certification_fit;
  if (!fit) return null;
  const codes = (status: string) => fit.checks.filter(k => k.status === status).map(k => k.code).join(', ');
  if (fit.status === 'can') {
    return <div className="mt-1 text-[11px] text-green-400" title={codes('can')}>{'\u2713'} Can meet certifications</div>;
  }
  // The issues under the pump already say it, with the reason
  if (fit.status === 'cannot') return besideIssues ? null : <div className="mt-1 text-[11px] text-red-400">Cannot meet {codes('cannot')}</div>;
  return (
    <details className="mt-1 text-[11px] text-zinc-400">
      <summary className="cursor-pointer text-amber-400">To check: {codes('check')}</summary>
      <ul className="mt-1 space-y-0.5 max-w-[16rem]">
        {fit.checks.filter(k => k.status === 'check').map(k => <li key={k.code}>{k.code}: {k.reason}</li>)}
      </ul>
    </details>
  );
}
