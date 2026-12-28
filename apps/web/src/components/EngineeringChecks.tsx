import { useMemo, useState } from 'react';
import { checkGuardrails, fillMessage, ratioText, runChecks, type CurveSet, type EngineeringStatus, type Guardrail } from '@magnum-opus/shared';
import type { ConfigurationData } from '../stores/configurationStore';
import { useUnits } from '../lib/units';

const DOT: Record<EngineeringStatus, string> = {
  ok: 'bg-green-500', warn: 'bg-amber-400', bad: 'bg-red-500', info: 'bg-zinc-500', na: 'bg-zinc-700',
};
const WORD: Record<EngineeringStatus, string> = { ok: 'OK', warn: 'Check', bad: 'Problem', info: 'Note', na: 'Not checked' };

const LEVEL: Record<Guardrail['level'], EngineeringStatus> = { ok: 'ok', amber: 'warn', red: 'bad', not_checked: 'na' };

interface Row { label: string; status: EngineeringStatus; value: string; detail: string }

/**
 * Live engineering checks for the pump as configured: operating region, distance from the
 * ends of the curve, minimum flow, suction energy and NPSH margin, shutoff rise, and the temperature, pressure and
 * power ratings of the model. Recalculated on every trim or speed change.
 */
export function EngineeringChecks({ config, curves, bepFlow, compact = false }: {
  config: ConfigurationData;
  curves: CurveSet;
  bepFlow: number | null;
  /** Simple view: the headline and anything that needs attention, the rest folded away. */
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const u = useUnits();
  const size = config.pumpSize as any;
  const model = size.model as any;
  const num = (v: unknown) => (v == null || v === '' || !isFinite(Number(v)) ? null : Number(v));

  const r = useMemo(() => runChecks({
    curves,
    hiTypeCode: model.family.hiTypeCode,
    dutyFlowM3h: Number(config.dutyFlowM3h),
    bepFlowM3h: bepFlow,
    fluidSg: Number(config.fluidSg) || 1,
    fluidTempC: num((config as any).fluidTempC),
    sizeMinFlowM3h: num(size.minFlowM3h),
    sizeDiameterMm: Number(size.impellerDiameterMm),
    sizeSpeedRpm: Number(size.speedRpm),
    suctionSizeMm: num(model.suctionSizeMm),
    maxTemperatureC: num(model.maxTemperatureC),
    maxPressureBar: num(model.maxPressureBar),
    maxPowerKw: num(model.maxPowerKw),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [curves, bepFlow, config]);

  const guardrails = useMemo(() => checkGuardrails({
    curves, dutyFlowM3h: Number(config.dutyFlowM3h), npshaM: Number(config.npshaM) > 0 ? Number(config.npshaM) : null,
    suggestedNpshRatio: r.suctionEnergy?.suggestedRatio,
  }), [curves, config, r]);

  const rows: Row[] = [];
  const guard = (key: Guardrail['key'], label: string, text: (v: number) => string) => {
    const g = guardrails.find(x => x.key === key)!;
    rows.push({ label, status: LEVEL[g.level], value: g.value === null ? '--' : text(g.value), detail: fillMessage(g.template, g.values, v => u.fmt(v.value, v.quantity)) });
  };
  guard('region', 'Operating region', v => `${v.toFixed(0)}% of BEP`);
  // One row for the two ends of the curve: the one the duty is close to, else the far end
  if (guardrails.some(g => g.key === 'shutoff' && g.level === 'red')) guard('shutoff', 'Near shutoff', v => `${v.toFixed(0)}% of curve`);
  else guard('runout', 'Place on the curve', v => `${v.toFixed(0)}% of curve`);
  if (r.minFlow?.fromCatalog) {
    rows.push({
      label: 'Minimum continuous flow', status: r.minFlow.status,
      value: u.fmt(r.minFlow.minFlowM3h, 'flow', 0),
      detail: `${r.minFlow.status === 'bad' ? 'The duty flow is below it.' : `Duty is ${r.minFlow.ratio.toFixed(1)} times the minimum.`} `
        + 'From the catalog, moved with trim and speed.',
    });
  }
  if (r.suctionEnergy) {
    const se = r.suctionEnergy;
    rows.push({
      label: 'Suction energy', status: se.level === 'low' ? 'ok' : 'info',
      value: se.level.charAt(0).toUpperCase() + se.level.slice(1),
      detail: `${se.energyE6.toFixed(0)} million; high starts at ${se.highFromE6} million for this pump type. `
        + `Suction specific speed ${Math.round(se.suctionSpecificSpeed / 10) * 10} (US). Eye taken as ${u.val(Math.round(se.eyeDiameterMm), 'length')}, estimated from the suction size.`,
    });
  }
  guard('npsh', 'NPSH margin ratio', ratioText);
  if (r.shutoff) {
    rows.push({
      label: 'Rise to shutoff', status: r.shutoff.status,
      value: `${r.shutoff.risePct.toFixed(0)}%`,
      detail: r.shutoff.droops
        ? `Shutoff head ${u.fmt(r.shutoff.shutoffHeadM, 'head')}. The head curve droops toward shutoff, which can be unstable at low flow or in parallel.`
        : `Shutoff head ${u.fmt(r.shutoff.shutoffHeadM, 'head')}.${r.shutoff.risePct < 10 ? ' A rise under 10% is a flat curve: take care with parallel pumps and flow control.' : ''}`,
    });
  }
  rows.push({
    label: 'Temperature', status: r.temperature.status,
    value: r.temperature.value != null ? u.fmt(r.temperature.value, 'temp', 0) : '--',
    detail: r.temperature.limit == null ? 'The model has no temperature limit entered.'
      : r.temperature.value == null ? `Model limit ${u.fmt(r.temperature.limit, 'temp', 0)}. No fluid temperature on this pump.`
      : `Model limit ${u.fmt(r.temperature.limit, 'temp', 0)}.`,
  });
  rows.push({
    label: 'Shutoff pressure', status: r.pressure.status,
    value: r.pressure.value != null ? u.fmt(r.pressure.value, 'pressure', 1) : '--',
    detail: `Pressure rise at shutoff; add the suction pressure. ${r.pressure.limit == null ? 'The model has no pressure rating entered.' : `Casing rating ${u.fmt(r.pressure.limit, 'pressure', 1)}.`}`,
  });
  rows.push({
    label: 'Power on the frame', status: r.power.status,
    value: r.power.value != null ? u.fmt(r.power.value, 'power') : '--',
    detail: `Highest power on the curve. ${r.power.limit == null ? 'The model has no power limit entered.' : `Frame limit ${u.fmt(r.power.limit, 'power', 0)}.`}`,
  });
  rows.push({
    label: 'Shaft deflection', status: 'na', value: '--',
    detail: 'Needs the shaft diameter and bearing span, which are not stored on the model yet.',
  });

  const counts = { bad: rows.filter(x => x.status === 'bad').length, warn: rows.filter(x => x.status === 'warn').length };
  const headline = counts.bad > 0 ? `${counts.bad} problem${counts.bad > 1 ? 's' : ''}`
    : counts.warn > 0 ? `${counts.warn} to check` : 'Within limits';

  const shown = compact && !open ? rows.filter(x => x.status === 'bad' || x.status === 'warn') : rows;

  return (
    <div className="p-4 border border-zinc-800 rounded-lg bg-zinc-900">
      <div className="flex items-baseline justify-between gap-2 mb-2">
        <h4 className="text-xs text-zinc-400 font-medium">Engineering checks</h4>
        <span className={`text-xs ${counts.bad > 0 ? 'text-red-400' : counts.warn > 0 ? 'text-amber-400' : 'text-green-400'}`}>{headline}</span>
      </div>
      <ul className="divide-y divide-zinc-800">
        {shown.map(row => (
          <li key={row.label} className="py-2 first:pt-1 last:pb-0">
            <div className="flex items-center gap-2">
              <span className={`shrink-0 w-2 h-2 rounded-full ${DOT[row.status]}`} aria-hidden="true" />
              <span className="sr-only">{WORD[row.status]}:</span>
              <span className={`text-sm ${row.status === 'na' ? 'text-zinc-500' : 'text-zinc-200'}`}>{row.label}</span>
              <span className={`ml-auto font-mono text-sm ${row.status === 'bad' ? 'text-red-400' : row.status === 'warn' ? 'text-amber-400' : row.status === 'na' ? 'text-zinc-600' : 'text-zinc-100'}`}>
                {row.value}
              </span>
            </div>
            <p className="mt-0.5 pl-4 text-[11px] leading-relaxed text-zinc-500">{row.detail}</p>
          </li>
        ))}
      </ul>
      {compact && shown.length === 0 && (
        <p className="text-xs text-zinc-500">Flow, suction, pressure, temperature and power are within the limits of this pump.</p>
      )}
      {compact && (
        <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
          className="mt-2 text-xs text-blue-400 hover:text-blue-300">
          {open ? 'Show less' : `Show all ${rows.length} checks`}
        </button>
      )}
    </div>
  );
}
