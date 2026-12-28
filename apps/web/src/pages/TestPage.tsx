import { Loading } from '../components/Loading';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  GRADES, evaluateCurve, evaluatePumpTest, parseTestTable, testTableText,
  type GuaranteeAlso, type PumpTestGuarantee, type PumpTestPoint,
} from '@magnum-opus/shared';
import { apiDelete, apiGet, apiPost, apiPut } from '../lib/api';
import { useAuth } from '../lib/auth';
import { trimLimits } from '../lib/trimLimits';
import { unitFormat, useUnits, type UnitFormat } from '../lib/units';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { useConfigurationStore } from '../stores/configurationStore';
import { useCurveStore } from '../stores/curveStore';
import { useProjectStore } from '../stores/projectStore';
import { confirmDialog } from '../components/ConfirmDialog';
import { PumpPageTabs } from '../components/PumpPageTabs';
import { SheetBrand } from '../components/SheetBrand';
import { SheetFooter } from '../components/SheetFooter';
import { TestChart } from '../components/TestChart';
import { useUnsavedChanges } from '../lib/unsavedChanges';

// Shop test results of one built pump: readings typed, pasted or read from a
// CSV file, corrected to the rated speed and judged at the guarantee point with
// the ANSI/HI 14.6 (ISO 9906) acceptance grades. A printable test report.

export interface SavedTest {
  id: string;
  serial_number: string | null;
  test_date: string | null;
  tested_by: string | null;
  notes: string | null;
  grade: string;
  also: GuaranteeAlso;
  rated_speed_rpm: number;
  guarantee: PumpTestGuarantee;
  points: PumpTestPoint[];
  pass: boolean | null;
  passing_grades: string[];
}

interface Draft {
  serial: string; date: string; testedBy: string; notes: string;
  grade: string; also: GuaranteeAlso; ratedSpeed: string; text: string;
  /** The guarantee a saved test was judged against; null = the pump as it is now */
  guarantee: PumpTestGuarantee | null;
}

const ALSO_LABEL: Record<GuaranteeAlso, string> = { efficiency: 'Efficiency', power: 'Power', none: 'Flow and head only' };
const sig = (v: number) => String(Number(v.toPrecision(6)));
const pct = (f: number, digits = 1) => `${f >= 0 ? '+' : '−'}${Math.abs(f * 100).toFixed(digits)} %`;
const band = ([lo, hi]: [number, number]) => (lo === -hi ? `± ${(hi * 100).toFixed(0)} %` : `${(lo * 100).toFixed(0)} % to +${(hi * 100).toFixed(0)} %`);
const today = () => new Date().toISOString().slice(0, 10);
const longDate = (iso: string | null) => (iso
  ? new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '');

function tableText(points: PumpTestPoint[], u: UnitFormat) {
  return testTableText(points, {
    flow: v => sig(u.to(v, 'flow')), head: v => sig(u.to(v, 'head')), power: v => sig(u.to(v, 'power')),
  }, { flow: u.label('flow'), head: u.label('head'), power: u.label('power') });
}

/** The readings typed on screen, in metric. */
function pointsOf(text: string, u: UnitFormat) {
  const table = parseTestTable(text);
  const m = (v: number | null, q: 'flow' | 'head' | 'power') => (v == null ? null : Number(u.from(v, q).toPrecision(7)));
  const points: PumpTestPoint[] = table.rows.map(r => ({
    flow_m3h: m(r.flow, 'flow')!, head_m: m(r.head, 'head')!, power_kw: m(r.power, 'power'),
    efficiency_pct: r.efficiency != null && r.efficiency <= 100 ? r.efficiency : null,
    speed_rpm: r.speed, npshr_m: m(r.npshr, 'head'),
  }));
  return { table, points };
}

export function TestPage() {
  const { projectId, configId } = useParams<{ projectId: string; configId: string }>();
  const [params, setParams] = useSearchParams();
  const { config, loading, fetchConfiguration } = useConfigurationStore();
  const { activeProject: loadedProject, fetchProject } = useProjectStore();
  // Not the job opened before while this one loads
  const activeProject = loadedProject?.id === projectId ? loadedProject : null;
  const { scaledCurves, dutyPerformance, fetchCurves, loading: curvesLoading } = useCurveStore();
  const u = useUnits();
  const auth = useAuth();
  const canEdit = auth.can('projects');

  const [tests, setTests] = useState<SavedTest[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  useUnsavedChanges(dirty);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const selectedId = params.get('test');

  useEffect(() => {
    if (configId) fetchConfiguration(configId);
    if (projectId) fetchProject(projectId);
  }, [configId, projectId, fetchConfiguration, fetchProject]);

  const ready = !!config && config.id === configId;
  useEffect(() => {
    if (!ready || !config) return;
    fetchCurves(
      config.pumpSizeId, Number(config.dutyFlowM3h), Number(config.dutyHeadM),
      trimLimits(config).minD, trimLimits(config).maxD,
      { trimMm: config.impellerTrimMm ? Number(config.impellerTrimMm) : null, speedRpm: config.speedRpm, hydraulicId: config.hydraulicId, liquid: null, configId: config.id },
    );
    // Load once per configuration.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, configId]);

  useEffect(() => {
    if (!configId) return;
    setTests(null);
    apiGet<SavedTest[]>(`/api/configurations/${configId}/tests`).then(setTests).catch(() => setTests([]));
  }, [configId]);

  const selected = tests?.find(t => t.id === selectedId) ?? null;
  const ratedNow = scaledCurves?.speed_rpm ?? null;

  // Open the test named in the address, else the newest, else a blank one.
  const unitsRef = useRef(u.system);
  const loadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!tests || ratedNow == null) return;
    if (!selectedId && tests.length > 0) { setParams({ test: tests[0].id }, { replace: true }); return; }
    const key = `${configId}:${selected?.id ?? 'new'}`;
    if (loadedFor.current === key) return;
    loadedFor.current = key;
    unitsRef.current = u.system;
    setDirty(false);
    setDraft(selected ? {
      serial: selected.serial_number ?? '', date: selected.test_date ?? '', testedBy: selected.tested_by ?? '', notes: selected.notes ?? '',
      grade: selected.grade, also: selected.also, ratedSpeed: sig(selected.rated_speed_rpm), text: tableText(selected.points, u),
      guarantee: selected.guarantee,
    } : {
      serial: '', date: today(), testedBy: auth.user?.name ?? '', notes: '', grade: '2B', also: 'efficiency',
      ratedSpeed: String(ratedNow), text: '', guarantee: null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tests, selectedId, selected, ratedNow, configId]);

  // The readings are typed in the units on screen: when the units change, the typed numbers change with them.
  useEffect(() => {
    if (unitsRef.current === u.system) return;
    const before = unitFormat(unitsRef.current);
    unitsRef.current = u.system;
    setDraft(d => (d && d.text.trim() ? { ...d, text: tableText(pointsOf(d.text, before).points, u) } : d));
  }, [u]);

  useDocumentTitle(config ? ['Test', draft?.serial || config.pumpSize?.model?.modelCode, config.tagNumber].filter(Boolean).join(' ') : null);

  const edit = useCallback((patch: Partial<Draft>) => { setDraft(d => (d ? { ...d, ...patch } : d)); setDirty(true); }, []);

  // What the pump is sold to do now: the duty point, with efficiency, power and NPSH from the published curve there.
  const current = useMemo<PumpTestGuarantee | null>(() => {
    if (!config || !scaledCurves) return null;
    const q = Number(config.dutyFlowM3h);
    const round = (v: number | null | undefined, d: number) => (v != null && Number.isFinite(v) && v > 0 ? Number(v.toFixed(d)) : null);
    return {
      flow_m3h: q, head_m: Number(config.dutyHeadM),
      efficiency_pct: round(dutyPerformance?.efficiency_pct, 2), power_kw: round(dutyPerformance?.power_kw, 3),
      npshr_m: round(evaluateCurve(scaledCurves.NPSHR, q), 2),
    };
  }, [config, scaledCurves, dutyPerformance]);

  const parsed = useMemo(() => (draft ? pointsOf(draft.text, u) : null), [draft, u]);
  const guarantee = draft?.guarantee ?? current;
  const rated = Number(draft?.ratedSpeed);
  const ratedOk = Number.isFinite(rated) && rated >= 100 && rated <= 20000;
  const result = useMemo(() => (draft && parsed && guarantee && ratedOk && parsed.points.length > 0
    ? evaluatePumpTest({ grade: draft.grade, also: draft.also, rated_speed_rpm: rated, guarantee, points: parsed.points })
    : null), [draft, parsed, guarantee, rated, ratedOk]);

  if (loading || !ready || !config) return <Loading>Loading the test results...</Loading>;

  const ps = config.pumpSize;
  const base = `/projects/${projectId}/configure/${configId}`;
  const dash = '—';
  const stale = !!draft?.guarantee && !!current && (
    Math.abs(draft.guarantee.flow_m3h / current.flow_m3h - 1) > 0.002 || Math.abs(draft.guarantee.head_m / current.head_m - 1) > 0.002
    || Math.abs((draft.guarantee.efficiency_pct ?? 0) - (current.efficiency_pct ?? 0)) > 0.2
  );
  const canSave = canEdit && !!draft && !!parsed && !parsed.table.problem && parsed.points.length > 0 && ratedOk && !!guarantee && !saving;

  const open = (id: string | null) => { loadedFor.current = null; setParams(id ? { test: id } : { test: 'new' }); };
  const save = async () => {
    if (!draft || !parsed || !guarantee) return;
    setSaving(true);
    const body = {
      serial_number: draft.serial.trim() || null, test_date: draft.date || null, tested_by: draft.testedBy.trim() || null,
      notes: draft.notes.trim() || null, grade: draft.grade, also: draft.also, rated_speed_rpm: rated, guarantee, points: parsed.points,
    };
    try {
      const saved = selected
        ? await apiPut<SavedTest>(`/api/configurations/${configId}/tests/${selected.id}`, body)
        : await apiPost<SavedTest>(`/api/configurations/${configId}/tests`, body);
      setTests(list => [saved, ...(list ?? []).filter(t => t.id !== saved.id)]);
      loadedFor.current = `${configId}:${saved.id}`;
      setDraft(d => (d ? { ...d, guarantee: saved.guarantee } : d));
      setDirty(false);
      setParams({ test: saved.id }, { replace: true });
    } catch { /* the toast says why */ } finally { setSaving(false); }
  };
  const remove = async () => {
    if (!selected) return;
    if (!(await confirmDialog(`Delete the test${selected.serial_number ? ` of serial number ${selected.serial_number}` : ''}? The readings go with it.`))) return;
    await apiDelete(`/api/configurations/${configId}/tests/${selected.id}`);
    const rest = (tests ?? []).filter(t => t.id !== selected.id);
    setTests(rest);
    open(rest[0]?.id ?? null);
  };
  const readFile = async (file: File | undefined) => {
    if (!file) return;
    edit({ text: (await file.text()).replace(/^﻿/, '') });
    if (fileRef.current) fileRef.current.value = '';
  };

  const v = result?.verdict ?? null;
  const g = guarantee;
  const input = 'bg-tone border border-line-strong rounded px-2 py-1.5 text-sm text-ink w-full';
  const label = 'flex flex-col gap-0.5 text-xs text-ink-muted min-w-0';
  const example = `Flow (${u.label('flow')})\tHead (${u.label('head')})\tPower (${u.label('power')})\tSpeed (rpm)`;
  const speedMoved = !!result && result.corrected.some(p => Math.abs(p.speed_ratio - 1) >= 0.0005);

  return (
    <div>
      <PumpPageTabs projectId={projectId!} configId={configId!} active="test">
        <button type="button" onClick={() => window.print()} className="px-4 py-2 bg-brand text-white text-sm font-medium rounded hover:bg-brand-dark">
          Print or save as PDF
        </button>
      </PumpPageTabs>

      <section className="print:hidden mx-auto max-w-[820px] border border-line rounded-lg bg-white p-4 mb-4">
        <div className="flex flex-wrap items-center gap-2 mb-1">
          <h2 className="text-sm font-semibold text-ink mr-auto">Shop test of this pump</h2>
          {tests && tests.length > 0 && (
            <label className="flex items-center gap-2 text-xs text-ink-muted">
              Test
              <select
                value={selected?.id ?? 'new'} onChange={e => open(e.target.value === 'new' ? null : e.target.value)}
                className="bg-white border border-line-strong rounded px-2 py-1.5 text-sm text-ink max-w-[16rem]"
              >
                {tests.map(t => (
                  <option key={t.id} value={t.id}>
                    {[t.serial_number || 'No serial number', longDate(t.test_date), t.pass == null ? 'no verdict' : t.pass ? 'pass' : 'fail'].filter(Boolean).join(' · ')}
                  </option>
                ))}
                <option value="new">New test...</option>
              </select>
            </label>
          )}
        </div>
        <p className="text-xs text-ink-muted mb-3">
          Enter the readings from the test stand. They are corrected to the rated speed, drawn over the published curve of this pump
          as trimmed on the <Link to={base} className="text-brand hover:text-brand-dark">Hydraulic step</Link>, and judged at the duty point.
        </p>

        {!draft ? <p className="text-sm text-ink-muted">{scaledCurves || curvesLoading ? 'Loading...' : 'This pump has no curves, so a test cannot be compared.'}</p> : (
          <>
            <div className="grid gap-x-4 gap-y-3 grid-cols-2 md:grid-cols-4">
              <label className={label}><span>Serial number</span>
                <input value={draft.serial} maxLength={60} onChange={e => edit({ serial: e.target.value })} className={input} placeholder="If the pump has one" />
              </label>
              <label className={label}><span>Test date</span>
                <input type="date" value={draft.date} onChange={e => edit({ date: e.target.value })} className={input} />
              </label>
              <label className={label}><span>Tested by</span>
                <input value={draft.testedBy} maxLength={100} onChange={e => edit({ testedBy: e.target.value })} className={input} />
              </label>
              <label className={label}><span>Rated speed (rpm)</span>
                <input type="number" inputMode="decimal" min={100} step={1} value={draft.ratedSpeed} onChange={e => edit({ ratedSpeed: e.target.value })} className={input} />
              </label>
              <label className={label}><span>Acceptance grade</span>
                <select value={draft.grade} onChange={e => edit({ grade: e.target.value })} className={input}>
                  {GRADES.map(x => <option key={x.code} value={x.code}>{x.code}: {x.note}</option>)}
                </select>
              </label>
              <label className={label}><span>Also guaranteed</span>
                <select value={draft.also} onChange={e => edit({ also: e.target.value as GuaranteeAlso })} className={input}>
                  {(['efficiency', 'power', 'none'] as GuaranteeAlso[]).map(a => <option key={a} value={a}>{ALSO_LABEL[a]}</option>)}
                </select>
              </label>
              <label className={`${label} col-span-2`}><span>Notes</span>
                <input value={draft.notes} maxLength={2000} onChange={e => edit({ notes: e.target.value })} className={input} placeholder="Test stand, witness, instruments" />
              </label>
            </div>

            <label className={`${label} mt-3`}>
              <span>
                Readings, one row each: paste from a spreadsheet or choose a CSV file. Flow in {u.label('flow')}, head in {u.label('head')},
                power in {u.label('power')}; efficiency, speed and NPSH required are optional.
              </span>
              <textarea
                aria-label="Test readings" value={draft.text} onChange={e => edit({ text: e.target.value })} rows={8} spellCheck={false}
                placeholder={`${example}\n0\t...\t...\t1780`}
                className={`${input} tabular-nums text-xs leading-relaxed whitespace-pre`}
              />
            </label>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs">
              <input ref={fileRef} type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" className="hidden" onChange={e => readFile(e.target.files?.[0])} />
              <button type="button" onClick={() => fileRef.current?.click()} className="px-3 py-1.5 rounded border border-line-strong text-ink-soft hover:bg-tone">
                Choose a CSV file
              </button>
              {!draft.text.trim() && (
                <button type="button" onClick={() => edit({ text: `${example}\n` })} className="text-brand hover:text-brand-dark">Start with the column headings</button>
              )}
              {parsed && draft.text.trim() !== '' && (
                <span className={parsed.table.problem ? 'text-bad' : 'text-ink-muted'} role="status">
                  {parsed.table.problem ?? (
                    `${parsed.points.length} reading${parsed.points.length === 1 ? '' : 's'} read`
                    + (parsed.table.headed ? '' : ', columns taken as flow, head, power, efficiency, speed, NPSH')
                    + (parsed.table.skipped.length ? `; line ${parsed.table.skipped.map(s => s.line).join(', ')} left out (${parsed.table.skipped[0].reason.toLowerCase()})` : '')
                  )}
                </span>
              )}
              <span className="ml-auto flex items-center gap-3">
                {selected && canEdit && <button type="button" onClick={remove} className="text-bad hover:text-bad">Delete this test</button>}
                {dirty && selected && <span className="text-warn">Changes not saved</span>}
                <button
                  type="button" onClick={save} disabled={!canSave || (!dirty && !!selected)}
                  className="px-4 py-1.5 rounded bg-brand text-white text-sm font-medium hover:bg-brand-dark disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {saving ? 'Saving...' : selected ? 'Save changes' : 'Save test'}
                </button>
              </span>
            </div>
            {!canEdit && <p className="mt-2 text-xs text-ink-muted">Your role can read tests but not save them.</p>}
            {stale && (
              <p className="mt-3 text-xs text-warn border border-warn-line bg-warn-soft rounded px-3 py-2">
                The pump has changed since this test was saved: it was judged at {u.fmt(draft.guarantee!.flow_m3h, 'flow', 0)} and{' '}
                {u.fmt(draft.guarantee!.head_m, 'head')}, and the duty point is now {u.fmt(current!.flow_m3h, 'flow', 0)} at {u.fmt(current!.head_m, 'head')}.{' '}
                <button type="button" onClick={() => edit({ guarantee: null })} className="underline hover:text-warn">Judge it against the pump as it is now</button>
              </p>
            )}
          </>
        )}
      </section>

      <article className="datasheet mx-auto max-w-[820px] bg-white text-ink rounded-lg print:rounded-none p-5 sm:p-8 print:p-0 text-[13px] leading-snug">
        <SheetBrand />
        <header className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-ink pb-3">
          <div className="min-w-0">
            <p className="text-xs text-ink-muted">Performance test report</p>
            <h1 className="text-xl font-semibold break-words">{ps.model.modelCode}</h1>
            <p className="text-ink-muted break-words">
              {ps.model.family.name} {'·'} {ps.sizeDesignation}
              {scaledCurves && <> {'·'} {u.fmt(scaledCurves.impeller_diameter_mm, 'length')} impeller</>}
            </p>
          </div>
          <dl className="text-right text-xs">
            <Meta label="Project" value={activeProject?.name || dash} />
            <Meta label="Tag" value={config.tagNumber || dash} />
            <Meta label="Serial number" value={draft?.serial.trim() || dash} />
            <Meta label="Test date" value={longDate(draft?.date || null) || dash} />
            <Meta label="Tested by" value={draft?.testedBy.trim() || dash} />
          </dl>
        </header>

        {!scaledCurves || !g ? (
          <p className="mt-4 text-ink-muted">{curvesLoading ? 'Calculating...' : 'This pump has no curves, so a test cannot be compared.'}</p>
        ) : !result ? (
          <p className="mt-4 text-ink-muted" data-testid="test-empty">
            No readings yet. Enter the test readings above to see them over the published curve, with the verdict at{' '}
            {u.fmt(g.flow_m3h, 'flow', 0)} and {u.fmt(g.head_m, 'head')}.
          </p>
        ) : (
          <>
            <div
              data-testid="test-verdict"
              className={`mt-4 rounded border px-4 py-3 ${result.pass == null ? 'border-line-strong bg-ground' : result.pass ? 'border-ok-line bg-ok-soft' : 'border-bad-line bg-bad-soft'}`}
            >
              <p className={`text-base font-semibold ${result.pass == null ? 'text-ink-soft' : result.pass ? 'text-ok' : 'text-bad'}`}>
                {result.pass == null ? 'No verdict yet' : result.pass ? `Pass, grade ${result.grade.code}` : `Fail, grade ${result.grade.code}`}
              </p>
              <p className="text-ink-soft">
                {result.reason ?? (
                  <>
                    Judged at {u.fmt(g.flow_m3h, 'flow', 0)} and {u.fmt(g.head_m, 'head')}, after correction to {sig(rated)} rpm.{' '}
                    {result.passing_grades.length > 0
                      ? `The test meets grade${result.passing_grades.length === 1 ? '' : 's'} ${result.passing_grades.join(', ')}.`
                      : 'The test meets none of the grades.'}
                  </>
                )}
              </p>
            </div>

            {v && (
              <Section title={`Guarantee point, grade ${result.grade.code} (${result.grade.note.toLowerCase()})`}>
                <div className="overflow-x-auto">
                  <table className="w-full text-left tabular-nums max-sm:whitespace-nowrap">
                    <thead>
                      <tr className="text-xs text-ink-muted border-b border-line">
                        <Th>Quantity</Th><Th right>Guaranteed</Th><Th right>Tested</Th><Th right>Deviation</Th><Th right>Allowed</Th><Th>Result</Th>
                      </tr>
                    </thead>
                    <tbody>
                      <Check
                        name={`Head at ${u.fmt(g.flow_m3h, 'flow', 0)}`} guaranteed={u.fmt(g.head_m, 'head')}
                        tested={v.head ? u.fmt(g.head_m * (1 + v.head.dev), 'head') : null} dev={v.head?.dev} allowed={band(result.grade.head)} ok={v.head?.ok}
                      />
                      <Check
                        name={`Flow at ${u.fmt(g.head_m, 'head')}`} guaranteed={u.fmt(g.flow_m3h, 'flow', 0)}
                        tested={v.flow ? u.fmt(g.flow_m3h * (1 + v.flow.dev), 'flow', 0) : null} dev={v.flow?.dev} allowed={band(result.grade.flow)} ok={v.flow?.ok}
                      />
                      {draft!.also === 'efficiency' && (
                        <Check
                          name="Efficiency" guaranteed={g.efficiency_pct != null ? `${g.efficiency_pct.toFixed(1)} %` : null}
                          tested={v.efficiency && g.efficiency_pct != null ? `${(g.efficiency_pct * (1 + v.efficiency.dev)).toFixed(1)} %` : null}
                          dev={v.efficiency?.dev} allowed={result.grade.efficiency === 0 ? 'No shortfall' : `Down to ${(result.grade.efficiency * 100).toFixed(0)} %`} ok={v.efficiency?.ok}
                          missing="No power or efficiency readings"
                        />
                      )}
                      {draft!.also === 'power' && (
                        <Check
                          name="Power" guaranteed={g.power_kw != null ? u.fmt(g.power_kw, 'power', 2) : null}
                          tested={v.power && g.power_kw != null ? u.fmt(g.power_kw * (1 + v.power.dev), 'power', 2) : null}
                          dev={v.power?.dev} allowed={`Up to +${(result.grade.power * 100).toFixed(0)} %`} ok={v.power?.ok}
                          missing="No power or efficiency readings"
                        />
                      )}
                      {(result.npsh || parsed!.points.some(p => p.npshr_m != null)) && (
                        <Check
                          name="NPSH required" guaranteed={g.npshr_m != null ? u.fmt(g.npshr_m, 'head') : null}
                          tested={result.npsh ? u.fmt(result.npsh.tested_m, 'head') : null}
                          dev={result.npsh ? result.npsh.tested_m / result.npsh.guaranteed_m - 1 : undefined} allowed="Not above" ok={result.npsh?.ok}
                          missing="No NPSH reading near this flow"
                        />
                      )}
                    </tbody>
                  </table>
                </div>
                <p className="mt-1.5 text-xs text-ink-muted">
                  Flow and head are met when the test curve passes through either tolerance of the guarantee point
                  {v.hydraulicOk == null ? '.' : v.hydraulicOk ? ': it does.' : ': it does not.'}
                  {draft!.also !== 'none' && ` ${ALSO_LABEL[draft!.also]} is read where the test curve meets the line from zero through the guarantee point.`}
                </p>
              </Section>
            )}

            <Section title="Test over the published curve">
              <div className="pt-2">
                <TestChart curves={scaledCurves} guarantee={g} also={draft!.also} result={result} raw={parsed!.points} />
              </div>
            </Section>

            <Section title={speedMoved ? `Readings, as measured and at ${sig(rated)} rpm` : 'Readings'}>
              <div className="overflow-x-auto">
                <table className="w-full text-left tabular-nums whitespace-nowrap">
                  <thead>
                    <tr className="text-xs text-ink-muted border-b border-line">
                      <Th>No.</Th>
                      {speedMoved && <><Th right>Speed</Th><Th right>Flow measured</Th><Th right>Head measured</Th></>}
                      <Th right>Flow</Th><Th right>Head</Th><Th right>Power</Th><Th right>Efficiency</Th>
                      {result.corrected.some(p => p.npshr_m != null) && <Th right>NPSH required</Th>}
                      <Th right>Head against curve</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...parsed!.points].sort((a, b) => a.flow_m3h * (rated / (a.speed_rpm || rated)) - b.flow_m3h * (rated / (b.speed_rpm || rated))).map((raw, i) => {
                      const c = result.corrected[i];
                      const inRange = c.flow_m3h >= scaledCurves.HQ.valid_q_min && c.flow_m3h <= scaledCurves.HQ.valid_q_max;
                      const pub = inRange ? evaluateCurve(scaledCurves.HQ, c.flow_m3h) : null;
                      return (
                        <tr key={i} className="border-b border-line">
                          <td className="py-1 pr-3">{i + 1}</td>
                          {speedMoved && <><Td>{raw.speed_rpm ? `${sig(raw.speed_rpm)} rpm` : dash}</Td><Td>{u.fmt(raw.flow_m3h, 'flow', 0)}</Td><Td>{u.fmt(raw.head_m, 'head')}</Td></>}
                          <Td>{u.fmt(c.flow_m3h, 'flow', 0)}</Td>
                          <Td>{u.fmt(c.head_m, 'head')}</Td>
                          <Td>{c.power_kw != null ? u.fmt(c.power_kw, 'power', 2) : dash}</Td>
                          <Td>{c.efficiency_pct != null && c.flow_m3h > 0 ? `${c.efficiency_pct.toFixed(1)} %` : dash}</Td>
                          {result.corrected.some(p => p.npshr_m != null) && <Td>{c.npshr_m != null ? u.fmt(c.npshr_m, 'head') : dash}</Td>}
                          <Td>{pub != null && pub > 0 ? pct(c.head_m / pub - 1) : dash}</Td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Section>

            {draft!.notes.trim() && (
              <Section title="Notes"><p className="py-1 whitespace-pre-wrap break-words">{draft!.notes.trim()}</p></Section>
            )}
          </>
        )}

        <SheetFooter document="Performance test report" reference={[ps.model.modelCode, config.tagNumber, draft?.serial.trim()].filter(Boolean).join(' · ')}>
          Readings are corrected to the rated speed by the affinity laws: flow with the speed, head and NPSH with its square, power with
          its cube. Power is the pump input power on cold water. Acceptance follows the grades and the method of ANSI/HI 14.6 (ISO 9906);
          this report is not the published form of the standard and does not replace a witnessed or certified test record.
        </SheetFooter>
      </article>
    </div>
  );
}

function Check({ name, guaranteed, tested, dev, allowed, ok, missing }: {
  name: string; guaranteed: string | null; tested: string | null; dev: number | undefined; allowed: string; ok: boolean | undefined; missing?: string;
}) {
  return (
    <tr className="border-b border-line">
      <td className="py-1 pr-3 font-medium">{name}</td>
      <Td>{guaranteed ?? '—'}</Td>
      <Td>{tested ?? '—'}</Td>
      <Td>{dev != null ? pct(dev) : '—'}</Td>
      <Td>{allowed}</Td>
      <td className={`py-1 ${ok == null ? 'text-ink-muted whitespace-normal' : ok ? 'text-ok' : 'text-bad'}`}>
        {ok == null ? (guaranteed == null ? 'Not guaranteed' : missing ?? 'Outside the tested range') : ok ? 'Within' : 'Outside'}
      </td>
    </tr>
  );
}

function Th({ children, right }: { children: React.ReactNode; right?: boolean }) {
  return <th scope="col" className={`py-1 pr-3 font-medium ${right ? 'text-right' : ''}`}>{children}</th>;
}
function Td({ children }: { children: React.ReactNode }) {
  return <td className="py-1 pr-3 text-right">{children}</td>;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-4 break-inside-avoid">
      <h2 className="text-xs font-semibold text-ink-muted border-b border-line-strong pb-1 mb-1">{title}</h2>
      {children}
    </section>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  const empty = !value || value === '—';
  return (
    <div className={`flex justify-end gap-2 ${empty ? 'print:hidden' : ''}`}>
      <dt className="text-ink-muted">{label}</dt>
      <dd className={empty ? 'text-ink-muted italic' : 'font-medium break-words'}>{empty ? 'Not set' : value}</dd>
    </div>
  );
}
