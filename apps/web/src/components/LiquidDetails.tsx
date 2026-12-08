import { useEffect, useState } from 'react';
import { useUnits, type Quantity } from '../lib/units';
import { useConfigurationStore, type ConfigurationData } from '../stores/configurationStore';

// The liquid and suction details of one pump, printed on its data sheets. Each field
// saves when it is left. Numbers are typed in the chosen units and stored in metric.

const field = 'w-full px-2 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500';

function Field({ label, q, value, save, required }: {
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
        value={text} onChange={e => setText(e.target.value)} onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
        className={field}
      />
    </label>
  );
}

export function LiquidDetails({ config, defaultOpen }: { config: ConfigurationData; defaultOpen?: boolean }) {
  const updateConfiguration = useConfigurationStore(s => s.updateConfiguration);
  const [error, setError] = useState('');
  const save = (key: string) => async (v: number | string | null) => {
    setError('');
    try { await updateConfiguration(config.id, { [key]: v }); return true; }
    catch (e) { setError(e instanceof Error ? e.message : 'That did not save.'); return false; }
  };
  const given = [config.fluidName, config.fluidViscosityCst, config.vaporPressureBar, config.suctionPressureBar].filter(v => v != null && v !== '').length;

  return (
    <details open={defaultOpen} className="print:hidden mx-auto max-w-[820px] mb-3 rounded-lg border border-zinc-800 bg-zinc-900">
      <summary className="cursor-pointer px-4 py-2 text-sm text-zinc-300 select-none">
        Liquid and suction details
        <span className="ml-2 text-xs text-zinc-500">{config.fluidName || 'Liquid not named'}{given < 4 ? `, ${4 - given} of 4 optional details not given` : ''}</span>
      </summary>
      <div className="px-4 pb-4 pt-1">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <Field label="Liquid" q="text" value={config.fluidName} save={save('fluid_name')} />
          <Field label="Specific gravity" q="none" required value={config.fluidSg} save={save('fluid_sg')} />
          <Field label="Pumping temperature" q="temp" value={config.fluidTempC} save={save('fluid_temp_c')} />
          <Field label="Viscosity" q="viscosity" value={config.fluidViscosityCst} save={save('fluid_viscosity_cst')} />
          <Field label="Vapor pressure, absolute" q="pressure" value={config.vaporPressureBar} save={save('vapor_pressure_bar')} />
          <Field label="Suction pressure, gauge" q="pressure" value={config.suctionPressureBar} save={save('suction_pressure_bar')} />
        </div>
        <p className="mt-2 text-xs text-zinc-500">These print on the data sheet. They do not change the pump selection or the curves.</p>
        {error && <p className="mt-1 text-xs text-amber-400" role="alert">{error}</p>}
      </div>
    </details>
  );
}
