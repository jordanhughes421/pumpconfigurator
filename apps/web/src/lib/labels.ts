/** Plain-language labels for the snake_case keys the API and database use. */

const UPPER = new Set(['de', 'nde', 'ss', 'api', 'nsf', 'fm', 'ul', 'vfd', 'tefc', 'odp', 'npsh', 'bep', 'od', 'id']);

/** "wear_ring_casing" -> "Wear ring casing", "bearing_radial_de" -> "Bearing radial DE". */
export function humanize(key: string | null | undefined): string {
  if (!key) return '';
  const words = String(key).split(/[_\s]+/).filter(Boolean).map(w => (UPPER.has(w.toLowerCase()) ? w.toUpperCase() : w.toLowerCase()));
  if (words.length === 0) return '';
  const first = words[0];
  words[0] = first === first.toUpperCase() ? first : first.charAt(0).toUpperCase() + first.slice(1);
  return words.join(' ');
}

/** Replace snake_case keys inside a sentence with spaced lower-case words. */
export function humanizeText(text: string): string {
  return text.replace(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g, m =>
    m.split('_').map(w => (UPPER.has(w) ? w.toUpperCase() : w)).join(' '));
}

/** "1 material", "3 materials": a count with its noun, never "1 materials". */
export function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
