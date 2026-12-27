// What this browser remembers belongs to one company: duty points, search results, the
// tour. When someone of another company signs in, or anyone signs out, it is removed.
// Only choices about how the app looks stay; a new key is removed unless it is listed here.

const OWNER_KEY = 'mo.owner';
const KEEP = new Set([
  'magnum-opus.session', 'magnum-opus.view', 'magnum-opus.units', 'magnum-opus.motorSizing',
  'magnum-opus.chartLayers', 'magnum-opus.curveFamily', 'magnum-opus.gettingStartedHidden',
]);

function each(work: (storage: Storage) => void) {
  for (const get of [() => localStorage, () => sessionStorage]) {
    try { work(get()); } catch { /* private mode: nothing is kept there */ }
  }
}

function clear(storage: Storage) {
  for (const key of Object.keys(storage)) {
    if ((key.startsWith('mo.') || key.startsWith('magnum-opus.')) && !KEEP.has(key)) storage.removeItem(key);
  }
}

export function clearCompanyData() { each(clear); }

/**
 * Mark what is remembered as this company's, removing what another company left. Data with
 * no mark is kept only when `adopt` is set. Returns true when another company's was removed.
 */
export function ownCompanyData(companyId: string, adopt: boolean): boolean {
  let removed = false;
  each(storage => {
    const owner = storage.getItem(OWNER_KEY);
    if (owner === companyId) return;
    if (owner !== null) removed = true;
    if (owner !== null || !adopt) clear(storage);
    storage.setItem(OWNER_KEY, companyId);
  });
  return removed;
}
