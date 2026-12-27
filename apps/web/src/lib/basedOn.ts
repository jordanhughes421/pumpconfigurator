const camel = (key: string) => key.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

/** The values `loaded` has for the fields of `change`. A field the record does not show is left out. */
export function basedOn(change: object, loaded: object | null | undefined): Record<string, unknown> {
  const record = (loaded ?? {}) as Record<string, unknown>;
  const base: Record<string, unknown> = {};
  for (const key of Object.keys(change)) {
    const name = key in record ? key : camel(key);
    if (record[name] === undefined) continue;
    base[key] = key === 'material_selections'
      ? (record[name] as Array<{ componentKey: string; materialId: string }>).map(s => ({ componentKey: s.componentKey, materialId: s.materialId }))
      : record[name];
  }
  return base;
}
