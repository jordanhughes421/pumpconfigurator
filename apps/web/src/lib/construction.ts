import type { ConfigurationData } from '../stores/configurationStore';

/**
 * How a configured pump relates to the construction last applied to it: null when
 * none was applied, else its name and whether a covered part has since been changed.
 * Mirrors presetState in the API's constructions service.
 */
export function constructionState(
  config: Pick<ConfigurationData, 'construction' | 'materialSelections'>,
): { label: string; modified: boolean } | null {
  const c = config.construction;
  if (!c) return null;
  const chosen = new Map(config.materialSelections.map(s => [s.componentKey, s.materialId]));
  const modified = c.materials.some(m => {
    const key = m.modelPart.componentDef.componentKey;
    return chosen.has(key) && chosen.get(key) !== m.materialId;
  });
  return { label: `${c.code} · ${c.name}`, modified };
}
