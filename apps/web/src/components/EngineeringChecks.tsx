import { useMemo, useState } from 'react';
import { runChecks, type CurveSet, type EngineeringStatus } from '@magnum-opus/shared';
import type { ConfigurationData } from '../stores/configurationStore';
import { useUnits } from '../lib/units';

const WORD: Record<EngineeringStatus, string> = { ok: 'OK', warn: 'Check', bad: 'Problem', info: 'Note', na: 'Not checked' };

interface Row { label: string; status: EngineeringStatus; value: string; detail: string }

/**
 * Live engineering checks for the pump as configured: minimum flow, suction
 * energy and NPSH margin, shutoff rise, and the temperature, pressure and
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
    npshaM: num(config.npshaM),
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

  const rows: Row[] = [];
  if (r.minFlow) {
    rows.push({
      label: 'Minimum continuous flow', status: r.minFlow.status,
      value: u.fmt(r.minFlow.minFlowM3h, 'flow', 0),
      detail: `${r.minFlow.status === 'bad' ? 'The duty flow is below it.' : `Duty is ${r.minFlow.ratio.toFixed(1)} times the minimum.`} `
        + (r.minFlow.fromCatalog ? 'From the catalog, moved with trim and speed.' : 'Taken as the low end of the allowable operating region.'),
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
    rows.push({
      label: 'NPSH margin ratio', status: se.status,
      value: se.marginRatio != null ? se.marginRatio.toFixed(2) : '--',
      detail: se.marginRatio != null
        ? `NPSH available over NPSH required at duty. ${se.suggestedRatio.toFixed(1)} or more is a common starting point for ${se.level} suction energy.`
        : 'Enter the NPSH available to check the margin.',
    });
  }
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
    <section className="card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="text-base font-semibold text-ink">Engineering checks</h2>
        <span className={`text-sm font-medium ${counts.bad > 0 ? 'text-bad' : counts.warn > 0 ? 'text-warn' : 'text-ok'}`}>{headline}</span>
      </div>
      {shown.length > 0 && <ul className="mt-2 divide-y divide-line">
        {shown.map(row => (
          <li key={row.label} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 py-2 last:pb-0 md:grid-cols-[13rem_6rem_minmax(0,1fr)] md:items-baseline">
            <span className={`text-sm ${row.status === 'na' ? 'text-ink-muted' : 'text-ink'}`}>
              {row.status === 'bad' || row.status === 'warn'
                ? <span className={`tag mr-2 ${row.status === 'bad' ? 'tag-bad' : 'tag-warn'}`}>{WORD[row.status]}</span>
                : <span className="sr-only">{WORD[row.status]}: </span>}
              {row.label}
            </span>
            <span className={`text-right text-sm font-semibold tabular-nums ${row.status === 'bad' ? 'text-bad' : row.status === 'warn' ? 'text-warn' : row.status === 'na' ? 'text-ink-muted' : 'text-ink'}`}>
              {row.value}
            </span>
            <p className="text-xs text-ink-muted max-md:col-span-2">{row.detail}</p>
          </li>
        ))}
      </ul>}
      {compact && shown.length === 0 && (
        <p className="mt-1 text-sm text-ink-muted">Flow, suction, pressure, temperature and power are within the limits of this pump.</p>
      )}
      {compact && (
        <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="link mt-1 py-1.5 text-sm">
          {open ? 'Show less' : `Show all ${rows.length} checks`}
        </button>
      )}
    </section>
  );
}
