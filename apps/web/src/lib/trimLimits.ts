import type { ConfigurationData } from '../stores/configurationStore';

/**
 * The impeller diameter range of a configured pump: the chosen impeller and volute
 * combination's range where it sets one, else the model's. Mirrors
 * effectiveTrimLimits in the API's hydraulics service.
 */
export function trimLimits(config: Pick<ConfigurationData, 'pumpSize' | 'hydraulic'>): { minD: number; maxD: number } {
  const model = config.pumpSize.model;
  const h = config.hydraulic;
  const maxD = h?.maxTrimMm != null ? Number(h.maxTrimMm) : Number(model.maxImpellerMm);
  const min = h?.minTrimMm != null ? Number(h.minTrimMm) : Number(model.minImpellerMm);
  return { minD: min < maxD ? min : Math.round(maxD * 0.8), maxD };
}

/** "A · impeller D-5727 · casing C02-166782" for pick lists and data sheets. */
export function hydraulicLabel(h: NonNullable<ConfigurationData['hydraulic']>): string {
  const parts = [h.name ? `${h.code} (${h.name})` : h.code];
  const imp = h.impeller?.patternNumber || h.impeller?.partNumber;
  const vol = h.volute?.patternNumber || h.volute?.partNumber;
  if (imp) parts.push(`impeller ${imp}`);
  if (vol) parts.push(`${h.volute?.componentKind ?? 'volute'} ${vol}`);
  return parts.join(' · ');
}
