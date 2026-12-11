import { useLocation, useSearchParams } from 'react-router-dom';

/** The address form of a tab label: "Part numbers" becomes "part-numbers". */
export function tabSlug(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/**
 * The open tab of a page with tabs, kept in the address as `?tab=` so Back,
 * reload and a shared link come back to the same tab. Older links that name the
 * tab in the link state (`state={{ tab: 'Prices' }}` or `{ view: 'history' }`)
 * still open it. Returns the open key and the `search` of a link to each tab.
 */
export function useTabParam<T extends string>(
  keys: readonly T[], fallback: T, stateKey: 'tab' | 'view' = 'tab',
): [T, (key: T) => string] {
  const [params] = useSearchParams();
  const state = useLocation().state as Record<string, unknown> | null;
  const asked = [params.get('tab'), typeof state?.[stateKey] === 'string' ? tabSlug(state[stateKey] as string) : null];
  const open = (asked.find(v => v && keys.includes(v as T)) as T | undefined) ?? fallback;
  const searchFor = (key: T) => {
    const next = new URLSearchParams(params);
    next.set('tab', key);
    return `?${next.toString()}`;
  };
  return [open, searchFor];
}
