import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useViewMode, VIEW_LABELS, type ViewMode } from '../stores/viewModeStore';

/**
 * The header's one menu: how much the app shows (Simple or Full detail) and
 * Settings. Keeps the header to the places people go plus search and units.
 */
export function AppMenu({ openProblems }: { openProblems: number }) {
  const { mode, setMode } = useViewMode();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  const problemsText = `${openProblems} open ${openProblems === 1 ? 'problem' : 'problems'} on the live site`;
  const VIEWS: { key: ViewMode; text: string }[] = [
    { key: 'sales', text: 'The usual path, with engineering detail folded away' },
    { key: 'engineering', text: 'Every check, curve tool, page and catalog tab' },
  ];

  return (
    <div ref={box} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={openProblems > 0 ? `Menu, ${problemsText}` : 'Menu'}
        onClick={() => setOpen(o => !o)}
        className="flex items-center gap-1.5 rounded border border-zinc-700 px-2 py-1 text-xs text-zinc-300 hover:text-zinc-100 hover:border-zinc-600"
      >
        <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
          <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />
        </svg>
        <span className="max-md:hidden">{VIEW_LABELS[mode]}</span>
        {openProblems > 0 && (
          <span aria-hidden="true" className="rounded-full bg-amber-500/20 px-1.5 text-[11px] text-amber-300">{openProblems}</span>
        )}
      </button>
      {open && (
        <div role="menu" aria-label="Menu" className="anim-pop absolute right-0 z-40 mt-1 w-72 rounded-lg border border-zinc-700 bg-zinc-900 p-2 shadow-xl">
          <p className="px-2 pt-1 pb-1.5 text-[11px] uppercase tracking-wide text-zinc-500">Show</p>
          {VIEWS.map(v => (
            <button
              key={v.key}
              type="button"
              role="menuitemradio"
              aria-checked={mode === v.key}
              onClick={() => { setMode(v.key); setOpen(false); }}
              className={`flex w-full items-start gap-2 rounded px-2 py-1.5 text-left hover:bg-zinc-800 ${mode === v.key ? 'text-zinc-50' : 'text-zinc-300'}`}
            >
              <span aria-hidden="true" className={`mt-1 h-3 w-3 shrink-0 rounded-full border ${mode === v.key ? 'border-blue-400 bg-blue-500' : 'border-zinc-600'}`} />
              <span>
                <span className="block text-sm">{VIEW_LABELS[v.key]}</span>
                <span className="block text-xs text-zinc-500">{v.text}</span>
              </span>
            </button>
          ))}
          <div className="mt-2 border-t border-zinc-800 pt-2">
            <Link
              role="menuitem"
              to="/settings"
              state={openProblems ? { section: 'problems' } : undefined}
              onClick={() => setOpen(false)}
              className="flex items-center justify-between rounded px-2 py-1.5 text-sm text-zinc-300 hover:bg-zinc-800"
            >
              Settings
              {openProblems > 0 && (
                <span title={problemsText} className="rounded-full bg-amber-500/20 px-1.5 text-[11px] text-amber-300">
                  {openProblems}<span className="sr-only"> {openProblems === 1 ? 'open problem' : 'open problems'}</span>
                </span>
              )}
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
