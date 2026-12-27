import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { apiGet } from '../lib/api';

interface Hit {
  kind: 'project' | 'pump' | 'model' | 'size' | 'part' | 'material' | 'impeller' | 'casing' | 'quote' | 'test';
  id: string;
  title: string;
  detail: string;
  path: string;
  state?: Record<string, string>;
}

const GROUPS: { kinds: Hit['kind'][]; label: string }[] = [
  { kinds: ['project'], label: 'Projects' },
  { kinds: ['pump'], label: 'Configured pumps' },
  { kinds: ['quote'], label: 'Quotes' },
  { kinds: ['test'], label: 'Pump tests, by serial number' },
  { kinds: ['model', 'size'], label: 'Pump models and sizes' },
  { kinds: ['part'], label: 'Part and pattern numbers' },
  { kinds: ['material'], label: 'Materials' },
  { kinds: ['impeller', 'casing'], label: 'Impellers and casings' },
];

/**
 * One search box for the whole app, opened from the header, with "/" or with
 * Ctrl/Cmd+K. Results are grouped by what they are and open the page where
 * that record lives.
 */
export function GlobalSearch() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [state, setState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const navigate = useNavigate();
  const location = useLocation();

  const close = () => { setOpen(false); opener.current?.focus(); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey)) {
        e.preventDefault();
        opener.current = document.activeElement as HTMLElement | null;
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => { if (open) { setQ(''); setHits([]); setState('idle'); setActive(0); inputRef.current?.focus(); } }, [open]);
  // Going anywhere closes the search.
  useEffect(() => { setOpen(false); }, [location.pathname]);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setHits([]); setState('idle'); return; }
    setState('loading');
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const res = await apiGet<{ hits: Hit[] }>(`/api/search?q=${encodeURIComponent(term)}`);
        if (stale) return;
        setHits(res.hits); setActive(0); setState('done');
      } catch {
        if (!stale) { setHits([]); setState('error'); }
      }
    }, 180);
    return () => { stale = true; clearTimeout(timer); };
  }, [q]);

  // Hits in the order they are shown, so the arrow keys follow the screen.
  const ordered = GROUPS.flatMap(g => hits.filter(h => g.kinds.includes(h.kind)));
  const go = (h: Hit) => { setOpen(false); navigate(h.path, h.state ? { state: h.state } : undefined); };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (ordered.length === 0) return;
      const next = (active + (e.key === 'ArrowDown' ? 1 : -1) + ordered.length) % ordered.length;
      setActive(next);
      listRef.current?.querySelector(`[data-hit="${next}"]`)?.scrollIntoView({ block: 'nearest' });
    }
    if (e.key === 'Enter' && ordered[active]) { e.preventDefault(); go(ordered[active]); }
  };

  return (
    <>
      <button
        type="button"
        onClick={e => { opener.current = e.currentTarget; setOpen(true); }}
        aria-label="Search"
        className="flex shrink-0 items-center gap-2 rounded border border-zinc-700 px-2 py-1 text-xs text-zinc-400 hover:border-zinc-500 hover:text-zinc-200 lg:w-56"
      >
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
          <circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5 14 14" strokeLinecap="round" />
        </svg>
        <span className="hidden lg:inline flex-1 text-left">Search</span>
        <kbd className="hidden lg:inline rounded border border-zinc-700 px-1 font-sans text-[10px] text-zinc-500">/</kbd>
      </button>

      {open && (
        <div className="anim-fade fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-3 pt-[8vh] sm:pt-[12vh]" onMouseDown={e => { if (e.target === e.currentTarget) close(); }}>
          <div role="dialog" aria-modal="true" aria-label="Search" onKeyDown={onKeyDown} className="anim-sheet w-full max-w-xl overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl">
            <div className="relative flex items-center gap-2 overflow-hidden border-b border-zinc-800 px-3">
              {state === 'loading' && <span aria-hidden="true" className="anim-scan absolute bottom-0 left-0 h-0.5 w-1/3 rounded bg-blue-500" />}
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" className="shrink-0 text-zinc-500" aria-hidden="true">
                <circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5 14 14" strokeLinecap="round" />
              </svg>
              <input
                ref={inputRef}
                value={q}
                onChange={e => setQ(e.target.value)}
                placeholder="Pump, tag, part number, pattern number, material..."
                aria-label="Search the app"
                role="combobox" aria-expanded={ordered.length > 0} aria-controls="global-search-results"
                aria-activedescendant={ordered[active] ? `hit-${active}` : undefined}
                autoComplete="off" spellCheck={false}
                className="min-w-0 flex-1 bg-transparent py-3 text-base sm:text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
              />
              <button type="button" onClick={close} className="shrink-0 rounded border border-zinc-700 px-1.5 py-0.5 text-[10px] text-zinc-400 hover:text-zinc-200">Esc</button>
            </div>
            <div ref={listRef} id="global-search-results" role="listbox" aria-label="Results" className="max-h-[60vh] overflow-y-auto">
              {q.trim().length < 2 && (
                <p className="px-4 py-5 text-xs leading-relaxed text-zinc-500">
                  Type at least two characters. Finds projects, configured pumps by tag or service, pump models and sizes,
                  part and pattern numbers, materials, impellers and casings.
                </p>
              )}
              {state === 'error' && <p className="px-4 py-5 text-xs text-amber-400">Search could not reach the server. Try again in a moment.</p>}
              {state === 'done' && ordered.length === 0 && (
                <p className="px-4 py-5 text-xs text-zinc-400">Nothing matches "{q.trim()}". Try part of a number or a shorter word.</p>
              )}
              {GROUPS.map(g => {
                const rows = ordered.filter(h => g.kinds.includes(h.kind));
                if (rows.length === 0) return null;
                return (
                  <div key={g.label} className="py-1.5">
                    <div className="px-4 py-1 text-[10px] font-medium uppercase tracking-wider text-zinc-500">{g.label}</div>
                    {rows.map(h => {
                      const i = ordered.indexOf(h);
                      return (
                        <button
                          key={h.kind + h.id} id={`hit-${i}`} data-hit={i} type="button" role="option" aria-selected={i === active}
                          onClick={() => go(h)} onMouseMove={() => setActive(i)}
                          style={{ '--i': i } as React.CSSProperties}
                          className={`anim-rise block w-full px-4 py-2 text-left ${i === active ? 'bg-blue-500/15' : ''}`}
                        >
                          <span className="block truncate text-sm text-zinc-100">{h.title}</span>
                          <span className="block truncate text-xs text-zinc-500">{h.detail}</span>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
