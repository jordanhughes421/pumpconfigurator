// Plain-language findings about a pump set on its system, shared by the System page
// and the data sheet.
import type { Arrangement, NoPointReason, SystemInputs, SystemPoint, SystemSolution } from '@magnum-opus/shared';
import type { UnitFormat } from './units';

export const ARRANGEMENT_LABELS: Record<Arrangement, string> = {
  single: 'One pump',
  parallel: 'In parallel',
  series: 'In series',
};

export const REASON_TEXT: Record<NoPointReason, string> = {
  no_flow: 'No flow: the pumps cannot lift the static head',
  past_end_of_curve: 'Runs past the end of the pump curve',
};

export function arrangementText(sys: Pick<SystemInputs, 'arrangement' | 'pumps'>): string {
  return sys.arrangement === 'single' ? 'One pump' : `${sys.pumps} pumps in ${sys.arrangement}`;
}

export interface SystemNotesInput {
  system: SystemInputs;
  staging: Array<{ running: number } & SystemSolution>;
  speeds: Array<{ speed_pct: number } & SystemSolution>;
  designFlowM3h: number;
  npshaM: number;
  motorPowerKw: number | null;
  /** Casing pressure limit of the model, bar */
  maxPressureBar: number | null;
  /** Head of one pump at the lowest flow of its curve */
  shutoffHeadM: number | null;
  sg: number;
  /** Fraction of full speed below which nothing flows; null with no static head */
  stopRatio: number | null;
  /** All pumps at the lowest and highest static head */
  range: { low: SystemPoint | null; high: SystemPoint | null } | null;
}

export function systemNotes(i: SystemNotesInput, u: UnitFormat): string[] {
  const notes: string[] = [];
  const { system: sys } = i;
  const multi = sys.arrangement !== 'single';
  const who = (n: number) => (!multi ? 'The pump' : n === sys.pumps ? `With all ${n} pumps running, each pump` : `With ${n} of ${sys.pumps} running, each pump`);

  const all = i.staging.find(r => r.running === sys.pumps);
  if (all?.point && i.designFlowM3h > 0) {
    const off = (all.point.flow_m3h / i.designFlowM3h - 1) * 100;
    if (off <= -2) {
      notes.push(`${multi ? `All ${sys.pumps} pumps together deliver` : 'The pump delivers'} ${u.fmt(all.point.flow_m3h, 'flow', 0)}, ${Math.abs(off).toFixed(0)} % short of the design flow of ${u.fmt(i.designFlowM3h, 'flow', 0)}. A larger impeller, more speed or less friction is needed.`);
    } else if (off >= 2) {
      notes.push(`${multi ? `All ${sys.pumps} pumps together deliver` : 'The pump delivers'} ${u.fmt(all.point.flow_m3h, 'flow', 0)}, ${off.toFixed(0)} % more than the design flow of ${u.fmt(i.designFlowM3h, 'flow', 0)}. ${sys.variableSpeed ? 'Slowing down brings it back to the design flow.' : 'A valve, a smaller impeller or a drive brings it back.'}`);
    }
  }

  for (const r of i.staging) {
    if (!r.point) {
      const n = multi ? `${r.running} of ${sys.pumps} pumps running` : 'The pump';
      notes.push(r.reason === 'no_flow'
        ? `${n}: no flow, because the static head is more than ${multi && r.running > 1 ? 'they' : 'the pump'} can lift.`
        : `${n}: the system asks for more flow than the end of the pump curve. The pump would run out, overload the motor and may cavitate, so hold it back with a valve or do not run it this way.`);
      continue;
    }
    const p = r.point;
    if (p.operating_region === 'outside') {
      notes.push(`${who(r.running)} runs at ${p.pct_of_bep.toFixed(0)} % of its best efficiency flow, outside the allowable operating region.`);
    }
    if (i.npshaM > 0 && p.npshr_m > i.npshaM) {
      notes.push(`${who(r.running)} needs ${u.fmt(p.npshr_m, 'head')} of NPSH, more than the ${u.fmt(i.npshaM, 'head')} available.`);
    }
    if (i.motorPowerKw !== null && p.pump_power_kw > i.motorPowerKw) {
      notes.push(`${who(r.running)} draws ${u.fmt(p.pump_power_kw, 'power')}, more than the ${u.fmt(i.motorPowerKw, 'power')} motor.`);
    }
  }

  if (i.range) {
    const { low, high } = i.range;
    if (low && high) {
      const outside = low.operating_region === 'outside' || high.operating_region === 'outside';
      notes.push(`As the static head moves between ${u.fmt(Math.max(sys.staticHeadM - sys.staticRangeM, 0), 'head')} and ${u.fmt(sys.staticHeadM + sys.staticRangeM, 'head')}, the flow moves between ${u.fmt(high.flow_m3h, 'flow', 0)} and ${u.fmt(low.flow_m3h, 'flow', 0)} (${high.pct_of_bep.toFixed(0)} % to ${low.pct_of_bep.toFixed(0)} % of best efficiency flow)${outside ? ', partly outside the allowable operating region' : ''}.`);
    } else {
      notes.push('At one end of the static head range the pumps do not meet the system curve.');
    }
  }

  if (sys.variableSpeed && i.stopRatio !== null) {
    const stop = i.stopRatio * 100;
    if (stop >= 100) {
      notes.push('The static head is more than the pumps can lift at full speed.');
    } else {
      notes.push(`Below ${Math.ceil(stop)} % speed the ${multi ? 'pumps stop' : 'pump stops'} delivering, because ${multi ? 'they' : 'it'} can no longer lift the static head.${sys.minSpeedPct < stop ? ` Set the lowest speed of the drive above that; it is ${sys.minSpeedPct} % now.` : ''}`);
    }
  }
  if (sys.variableSpeed && sys.staticHeadM > 0) {
    const slow = i.speeds.filter(s => s.point && s.speed_pct < 100 && s.point.operating_region === 'outside');
    if (slow.length > 0) {
      notes.push(`At ${slow.map(s => `${s.speed_pct} %`).join(', ')} speed the pump runs outside its allowable operating region, because the static head keeps the flow from falling in step with the speed.`);
    }
  }

  if (sys.arrangement === 'series' && i.shutoffHeadM !== null) {
    const bar = i.shutoffHeadM * sys.pumps * i.sg * 0.0980665;
    notes.push(`In series the last pump holds the pressure of all ${sys.pumps}: up to ${u.fmt(bar, 'pressure', u.system === 'us' ? 0 : 1)} at no flow, plus the suction pressure.${i.maxPressureBar !== null ? ` The casing is rated ${u.fmt(i.maxPressureBar, 'pressure', u.system === 'us' ? 0 : 1)}${bar > i.maxPressureBar ? ', which is not enough' : ''}.` : ' Check it against the casing pressure rating.'}`);
  }
  if (sys.arrangement === 'parallel') {
    notes.push('Pumps in parallel need a check valve each, and a curve that keeps rising toward shut-off so they share the flow.');
  }
  return notes;
}
