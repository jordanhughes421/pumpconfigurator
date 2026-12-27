/**
 * A stored link as an href, or undefined when it is not an http or https address.
 * A javascript: link would run script in the app, where the session token lives, so
 * links typed by people are never handed to an href without this check.
 */
export function safeHref(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}
