import { useEffect } from 'react';
import { confirmDialog } from '../components/ConfirmDialog';

/**
 * Warns before work typed into a form is lost by leaving the page.
 *
 * Any `<form>` or element marked `data-guard` becomes "unsaved" once something is
 * typed in it, and stops being so when it is submitted, saved or cancelled (a
 * button labelled Save, Add, Create, Record, Update or Cancel), or when it leaves
 * the screen. `data-no-guard` or `role="search"` opts out (filters, search boxes,
 * forms that keep their own values). A screen that tracks its own changes uses
 * `useUnsavedChanges(dirty)`. Save-on-blur fields are covered too: closing the tab
 * while one is being edited asks first.
 */

const dirtyGuards = new Set<Element>();
const flags = new Set<symbol>();
let focused: { el: HTMLInputElement | HTMLTextAreaElement; value: string } | null = null;

const SETTLES = /^\s*(save|add|create|record|update|cancel|discard)\b/i;

function guardOf(target: EventTarget | null): Element | null {
  if (!(target instanceof Element)) return null;
  if (target instanceof HTMLInputElement && target.type === 'search') return null;
  if (target.closest('[data-no-guard], [role="search"]')) return null;
  return target.closest('form, [data-guard]');
}

function settle(guard: Element) {
  for (const g of [...dirtyGuards]) if (g === guard || guard.contains(g) || g.contains(guard)) dirtyGuards.delete(g);
}

/** True when something typed on the screen would be lost by leaving it. */
export function hasUnsavedChanges(): boolean {
  for (const g of [...dirtyGuards]) if (!g.isConnected) dirtyGuards.delete(g);
  return dirtyGuards.size > 0 || flags.size > 0;
}

function editingUnsaved(): boolean {
  if (!focused || !focused.el.isConnected || document.activeElement !== focused.el) return false;
  if (focused.el.closest('[data-no-guard], [role="search"]') || (focused.el as HTMLInputElement).type === 'search') return false;
  return focused.el.value !== focused.value;
}

/** Mount once in the app shell. `navigate` follows an in-app link once the person agrees to leave. */
export function installUnsavedGuard(navigate: (to: string) => void): () => void {
  const onInput = (e: Event) => { const g = guardOf(e.target); if (g) dirtyGuards.add(g); };
  const onSubmit = (e: Event) => { if (e.target instanceof Element) settle(e.target); };
  const onFocusIn = (e: FocusEvent) => {
    const t = e.target;
    focused = t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement ? { el: t, value: t.value } : null;
  };
  const onClick = (e: MouseEvent) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    const button = target.closest('button');
    if (button) {
      const guard = button.closest('form, [data-guard]');
      if (guard && (button.type === 'submit' || SETTLES.test(button.textContent ?? ''))) settle(guard);
      return;
    }
    const link = target.closest('a[href]') as HTMLAnchorElement | null;
    if (!link || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (link.target && link.target !== '_self') return;
    if (link.hasAttribute('download') || link.origin !== window.location.origin) return;
    if (link.pathname === window.location.pathname) return;
    if (!hasUnsavedChanges()) return;
    e.preventDefault();
    e.stopPropagation();
    const to = link.pathname + link.search + link.hash;
    void confirmDialog('You have changes that are not saved. Leave this page and lose them?', 'Leave').then(ok => {
      if (!ok) return;
      dirtyGuards.clear();
      navigate(to);
    });
  };
  const onBeforeUnload = (e: BeforeUnloadEvent) => {
    if (!hasUnsavedChanges() && !editingUnsaved()) return;
    e.preventDefault();
    e.returnValue = '';
  };
  document.addEventListener('input', onInput, true);
  document.addEventListener('change', onInput, true);
  document.addEventListener('submit', onSubmit, true);
  document.addEventListener('focusin', onFocusIn, true);
  document.addEventListener('click', onClick, true);
  window.addEventListener('beforeunload', onBeforeUnload);
  return () => {
    document.removeEventListener('input', onInput, true);
    document.removeEventListener('change', onInput, true);
    document.removeEventListener('submit', onSubmit, true);
    document.removeEventListener('focusin', onFocusIn, true);
    document.removeEventListener('click', onClick, true);
    window.removeEventListener('beforeunload', onBeforeUnload);
  };
}

/** For a screen that knows when it has unsaved work (an edited draft, a pattern not yet saved). */
export function useUnsavedChanges(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const flag = Symbol('unsaved');
    flags.add(flag);
    return () => { flags.delete(flag); };
  }, [dirty]);
}
