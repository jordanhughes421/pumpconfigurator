import { useEffect, useState } from 'react';
import { LIQUID_KINDS, LIQUID_KIND_LABELS, glycolProperties, isGlycol } from '@magnum-opus/shared';
import { useUnits, type Quantity } from '../lib/units';
import { useConfigurationStore, type ConfigurationData } from '../stores/configurationStore';

// The liquid and suction details of one pump, printed on its data sheets. Each field
// saves when it is left. Numbers are typed in the chosen units and stored in metric.
// For a glycol mixture the server looks up SG and viscosity from the strength and
// temperature. Viscosity corrects the curves (HI 9.6.7); SG scales the power.

const field = 'w-full px-2 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500';

function Field({ label, q, value, save, required, readOnly }: {
  readOnly?: boolean;
  label: string;
  /** A physical quantity, 'none' for a plain number, 'text' for text */
  q: Quantity | 'none' | 'text';
  value: number | string | null | undefined;
  save: (v: number | string | null) => Promise<boolean>;
  required?: boolean;
}) {
  const u = useUnits();
  const shown = value == null || value === '' ? '' : q === 'text' ? String(value) : q === 'none' ? String(Number(value)) : u.plain(value, q);
  const [text, setText] = useState(shown);
  useEffect(() => { setText(shown); }, [shown]);

  const commit = async () => {
    const t = text.trim();
    if (t === shown) return;
    if (t === '' && required) { setText(shown); return; }
    let next: number | string | null = t === '' ? null : t;
    if (q !== 'text' && t !== '') {
      const n = Number(t);
      if (!Number.isFinite(n)) { setText(shown); return; }
      next = q === 'none' ? n : Number(u.from(n, q).toFixed(4));
    }
    if (!(await save(next))) setText(shown);
  };

  return (
    <label className="block min-w-0">
      <span className="text-[11px] text-zinc-500 mb-0.5 block">{label}{q !== 'text' && q !== 'none' ? ` (${u.label(q)})` : ''}</span>
      <input
        type={q === 'text' ? 'text' : 'number'} inputMode={q === 'text' ? undefined : 'decimal'} step="any" maxLength={q === 'text' ? 100 : undefined}
        value={text} onChange={e => setText(e.target.value)} onBlur={commit} readOnly={readOnly}
        title={readOnly ? 'Looked up from the glycol strength and temperature' : undefined}
        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
        className={`${field}${readOnly ? ' text-zinc-400 bg-zinc-900' : ''}`}
      />
    </label>
  );
}

export function LiquidDetails({ config, defaultOpen, compact }: { config: ConfigurationData; defaultOpen?: boolean; compact?: boolean }) {
  const updateConfiguration = useConfigurationStore(s => s.updateConfiguration);
  const u = useUnits();
  const [error, setError] = useState('');
  const save = (key: string) => async (v: number | string | null) => {
    setError('');
    try { await updateConfiguration(config.id, { [key]: v }); return true; }
    catch (e) { setError(e instanceof Error ? e.message : 'That did not save.'); return false; }
  };
  const kind = config.liquidKind ?? '';
  const glycol = isGlycol(kind);
  const props = glycol && config.glycolPct != null
    ? glycolProperties(kind, Number(config.glycolPct), config.fluidTempC == null ? 20 : Number(config.fluidTempC)) : null;
  const pickKind = async (k: string) => {
    setError('');
    const body: Record<string, unknown> = { liquid_kind: k || null };
    if (isGlycol(k) && config.glycolPct == null) body.glycol_pct = 30;
    if (k === 'water') { body.fluid_viscosity_cst = 1; body.fluid_sg = 1; }
    // Name the liquid after its type unless a name of its own was typed
    const labels: string[] = Object.values(LIQUID_KIND_LABELS);
    if (k && k !== 'other' && (!config.fluidName || labels.includes(config.fluidName))) {
      body.fluid_name = LIQUID_KIND_LABELS[k as keyof typeof LIQUID_KIND_LABELS];
    }
    try { await updateConfiguration(config.id, body); } catch (e) { setError(e instanceof Error ? e.message : 'That did not save.'); }
  };
  const given = [config.fluidName, config.fluidViscosityCst, config.vaporPressureBar, config.suctionPressureBar].filter(v => v != null && v !== '').length;

  return (
    <details open={defaultOpen} className={`print:hidden ${compact ? '' : 'mx-auto max-w-[820px] mb-3'} rounded-lg border border-zinc-800 bg-zinc-900`}>
      <summary className="cursor-pointer px-4 py-2 text-sm text-zinc-300 select-none">
        Liquid and suction details
        <span className="ml-2 text-xs text-zinc-500">{config.fluidName || 'Liquid not named'}{given < 4 ? `, ${4 - given} of 4 optional details not given` : ''}</span>
      </summary>
      <div className="px-4 pb-4 pt-1">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <label className="block min-w-0">
            <span className="text-[11px] text-zinc-500 mb-0.5 block">Liquid type</span>
            <select value={kind} onChange={e => pickKind(e.target.value)} className={field} aria-label="Liquid type">
              <option value="">Not said</option>
              {LIQUID_KINDS.map(k => <option key={k} value={k}>{LIQUID_KIND_LABELS[k]}</option>)}
            </select>
          </label>
          {glycol && <Field label="Glycol, % by mass" q="none" value={config.glycolPct} save={save('glycol_pct')} />}
          <Field label="Liquid" q="text" value={config.fluidName} save={save('fluid_name')} />
          <Field label="Pumping temperature" q="temp" value={config.fluidTempC} save={save('fluid_temp_c')} />
          <Field label="Specific gravity" q="none" required readOnly={glycol} value={config.fluidSg} save={save('fluid_sg')} />
          <Field label="Viscosity" q="viscosity" readOnly={glycol} value={config.fluidViscosityCst} save={save('fluid_viscosity_cst')} />
          <Field label="Vapor pressure, absolute" q="pressure" value={config.vaporPressureBar} save={save('vapor_pressure_bar')} />
          <Field label="Suction pressure, gauge" q="pressure" value={config.suctionPressureBar} save={save('suction_pressure_bar')} />
        </div>
        {props && props.notes.length > 0 && <p className="mt-2 text-xs text-amber-400" role="alert">{props.notes.join(' ')}</p>}
        <p className="mt-2 text-xs text-zinc-500">
          {glycol
            ? `Specific gravity and viscosity are looked up for the mixture at the pumping temperature (typical values; freezes at about ${props ? u.fmt(props.freezingPointC, 'temp', 0) : '--'}). `
            : ''}
          Viscosity corrects the pump curves by ANSI/HI 9.6.7 and specific gravity scales the power. These print on the data sheet.
        </p>
        {error && <p className="mt-1 text-xs text-amber-400" role="alert">{error}</p>}
      </div>
    </details>
  );
}
