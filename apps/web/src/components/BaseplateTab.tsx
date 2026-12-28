import { Loading } from './Loading';
import { useEffect, useState } from 'react';
import { humanize } from '../lib/labels';
import { RadioMark } from './RadioMark';
import { Fold } from './Fold';
import { apiGet } from '../lib/api';
import { useConfigurationStore, type ConfigurationData } from '../stores/configurationStore';
import type { CertificationCode } from '@magnum-opus/shared';

interface BaseplatePreset {
  id: string;
  type: string;
  material: string;
  hasDripRim: boolean;
  hasDrain: boolean;
  groutType: string | null;
  domesticManufactured: boolean;
  description: string | null;
}

const FRAME_TYPES = [
  { value: 'bent_plate', label: 'Bent Plate', hint: 'Formed steel plate. The economical standard for small and mid-size pumps.' },
  { value: 'c_channel', label: 'C-Channel', hint: 'Welded channel frame. Stiffer than bent plate for larger motors.' },
  { value: 'i_beam', label: 'I-Beam / W-Beam', hint: 'Heavy structural frame for large or high-power sets.' },
  { value: 'cast', label: 'Cast (one-piece)', hint: 'One-piece casting. Good damping, usually with a drip rim.' },
  { value: 'soleplate', label: 'Soleplate', hint: 'Separate plates under pump and driver, grouted into the foundation.' },
  { value: 'spring_mounted', label: 'Spring-Isolated', hint: 'Sits on springs to keep vibration out of the structure. Not grouted.' },
];

const GROUT_HINTS: Record<string, string> = {
  none: 'No grout. Typical for spring-isolated or skid-mounted sets.',
  cementitious: 'Standard grout for general service.',
  epoxy: 'Higher strength and chemical resistance. Usual for API 610 and critical service.',
};

const MATERIALS = [
  { value: 'Carbon Steel', label: 'Carbon Steel' },
  { value: 'Gray Cast Iron', label: 'Gray Cast Iron' },
  { value: '304 Stainless Steel', label: '304 Stainless Steel' },
  { value: '316 Stainless Steel', label: '316 Stainless Steel' },
  { value: 'Duplex Stainless Steel', label: 'Duplex Stainless Steel' },
  { value: 'Fiberglass (FRP)', label: 'Fiberglass (FRP)' },
];

const GROUT_TYPES = [
  { value: 'none', label: 'None' },
  { value: 'cementitious', label: 'Cementitious' },
  { value: 'epoxy', label: 'Epoxy' },
];

interface Props {
  config: ConfigurationData;
  certs: CertificationCode[];
}

export function BaseplateTab({ config, certs }: Props) {
  const [presets, setPresets] = useState<BaseplatePreset[]>([]);
  const [loadingPresets, setLoadingPresets] = useState(true);
  const { updateConfiguration } = useConfigurationStore();

  // Local form state
  const [frameType, setFrameType] = useState(config.baseplateFrameType || '');
  const [material, setMaterial] = useState(config.baseplateMaterial || '');
  const [hasDripRim, setHasDripRim] = useState(config.baseplateHasDripRim);
  const [hasDrain, setHasDrain] = useState(config.baseplateHasDrain);
  const [groutType, setGroutType] = useState(config.baseplateGroutType || 'none');
  const [domestic, setDomestic] = useState(config.baseplateDomestic);

  useEffect(() => {
    const params = new URLSearchParams();
    params.set('modelId', config.pumpSize.model.id);
    if (certs.length > 0) params.set('certs', certs.join(','));
    // Only the answer for the current certifications is shown
    let live = true;
    apiGet<BaseplatePreset[]>(`/api/baseplates/options?${params}`)
      .then(p => { if (live) setPresets(p); })
      .catch(() => { if (live) setPresets([]); })
      .finally(() => { if (live) setLoadingPresets(false); });
    return () => { live = false; };
  }, [config.pumpSize.model.id, certs]);

  const save = (updates: Record<string, unknown>) => {
    updateConfiguration(config.id, updates);
  };

  const applyPreset = (preset: BaseplatePreset) => {
    const ft = preset.type === 'cast_iron' ? 'cast'
      : preset.type === 'fabricated_steel' ? 'bent_plate'
      : preset.type === 'ss_fabricated' ? 'bent_plate'
      : preset.type === 'spring_mounted' ? 'spring_mounted'
      : preset.type === 'soleplate' ? 'soleplate'
      : 'bent_plate';
    setFrameType(ft);
    setMaterial(preset.material);
    setHasDripRim(preset.hasDripRim);
    setHasDrain(preset.hasDrain);
    setGroutType(preset.groutType || 'none');
    setDomestic(preset.domesticManufactured);
    save({
      baseplate_id: preset.id,
      baseplate_frame_type: ft,
      baseplate_material: preset.material,
      baseplate_has_drip_rim: preset.hasDripRim,
      baseplate_has_drain: preset.hasDrain,
      baseplate_grout_type: preset.groutType || 'none',
      baseplate_domestic: preset.domesticManufactured,
    });
  };

  const requiresBABA = certs.includes('BABA' as CertificationCode);
  const activePreset = presets.find(p => p.id === config.baseplateId);
  const customised = !!activePreset && (
    activePreset.material !== material
    || activePreset.hasDripRim !== hasDripRim
    || activePreset.hasDrain !== hasDrain
    || (activePreset.groutType || 'none') !== groutType
    || activePreset.domesticManufactured !== domestic
  );

  return (
    <div className="max-w-4xl space-y-4">
      {/* Presets */}
      <section aria-labelledby="baseplate-heading" className="card">
        <div className="px-4 pb-3 pt-4 sm:px-5">
          <h2 id="baseplate-heading" className="text-base font-semibold text-ink">Start from a standard baseplate</h2>
          <p className="text-sm text-ink-muted">
            Pick the closest one. You can adjust the details afterwards.
          </p>
        </div>
        {loadingPresets ? (
          <div className="px-4 pb-4 sm:px-5"><Loading blocks={0}>Loading...</Loading></div>
        ) : presets.length === 0 ? (
          <p className="px-4 pb-4 text-sm text-warn sm:px-5">
            No standard baseplate meets the selected certifications. Fill in the details below by hand.
          </p>
        ) : (
          <div className="divide-y divide-line border-t border-line">
            {presets.map(p => {
              const selected = config.baseplateId === p.id;
              const features = [
                p.material,
                p.hasDripRim && 'drip rim',
                p.hasDrain && 'drain',
                p.groutType && p.groutType !== 'none' && `${p.groutType} grout`,
                p.domesticManufactured && 'domestic',
              ].filter(Boolean).join(', ');
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => applyPreset(p)}
                  className={`flex w-full items-start gap-3 px-4 py-3 text-left last:rounded-b-lg sm:px-5 ${selected ? 'bg-brand-soft' : 'hover:bg-ground'}`}
                >
                  <RadioMark on={selected} />
                  <span className="grid min-w-0 flex-1 gap-x-6 sm:grid-cols-[11rem_minmax(0,1fr)]">
                    <span className="text-sm font-semibold text-ink">
                      {humanize(p.type)}
                      {selected && (
                        <span className="block text-xs font-medium text-brand">
                          {customised ? 'Selected, adjusted' : 'Selected'}
                        </span>
                      )}
                    </span>
                    <span className="text-sm text-ink-soft">
                      {p.description && <span className="block">{p.description}</span>}
                      <span className="block text-xs text-ink-muted">{features}</span>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Configuration form */}
      <Fold
        title="Adjust the details"
        note={frameType ? [
          FRAME_TYPES.find(f => f.value === frameType)?.label || frameType, material || 'no material',
          groutType === 'none' ? 'no grout' : `${groutType} grout`, hasDripRim ? 'drip rim' : 'no drip rim', hasDrain ? 'drain' : 'no drain',
          domestic ? 'domestic' : 'not domestic',
        ].join(', ') : 'Frame, material, grout, drip rim and drain'}
        open={!loadingPresets && presets.length === 0 ? true : undefined}
      >
      <div className="grid gap-x-6 gap-y-4 pt-1 sm:grid-cols-3">
        {/* Frame Type */}
        <Field label="Frame construction" hint={FRAME_TYPES.find(f => f.value === frameType)?.hint}>
          <select
            value={frameType}
            onChange={e => { setFrameType(e.target.value); save({ baseplate_frame_type: e.target.value }); }}
            className="field"
          >
            <option value="">Select frame type</option>
            {FRAME_TYPES.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
          </select>
        </Field>

        {/* Material */}
        <Field label="Material">
          <select
            value={material}
            onChange={e => { setMaterial(e.target.value); save({ baseplate_material: e.target.value }); }}
            className="field"
          >
            <option value="">Select material</option>
            {MATERIALS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </Field>

        {/* Grout Type */}
        <Field label="Grout type" hint={GROUT_HINTS[groutType]}>
          <select
            value={groutType}
            onChange={e => { setGroutType(e.target.value); save({ baseplate_grout_type: e.target.value }); }}
            className="field"
          >
            {GROUT_TYPES.map(g => <option key={g.value} value={g.value}>{g.label}</option>)}
          </select>
        </Field>

        {/* Toggles */}
        <div className="grid grid-cols-1 gap-x-6 gap-y-1 sm:col-span-3 sm:grid-cols-3">
          <Toggle
            label="Drip rim"
            checked={hasDripRim}
            onChange={v => { setHasDripRim(v); save({ baseplate_has_drip_rim: v }); }}
          />
          <Toggle
            label="Drain port"
            checked={hasDrain}
            onChange={v => { setHasDrain(v); save({ baseplate_has_drain: v }); }}
          />
          <Toggle
            label="Domestic manufactured"
            checked={domestic}
            onChange={v => { setDomestic(v); save({ baseplate_domestic: v }); }}
            warn={requiresBABA && !domestic}
            warnText="BABA requires a domestically made baseplate"
          />
        </div>
      </div>
      </Fold>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="block text-xs text-ink-muted mt-1">{hint}</span>}
    </label>
  );
}

function Toggle({ label, checked, onChange, warn, warnText }: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  warn?: boolean;
  warnText?: string;
}) {
  return (
    <div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className="flex items-center gap-3 py-2 text-left rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <span className={`shrink-0 w-9 h-5 rounded-full transition-colors relative ${checked ? 'bg-brand' : 'bg-line-strong'}`}>
          <span className={`block w-3.5 h-3.5 rounded-full bg-white absolute top-[3px] transition-transform ${checked ? 'translate-x-[18px]' : 'translate-x-[3px]'}`} />
        </span>
        <span className="text-sm text-ink">{label}</span>
      </button>
      {warn && warnText && (
        <p className="ml-12 text-sm text-warn">{warnText}</p>
      )}
    </div>
  );
}
