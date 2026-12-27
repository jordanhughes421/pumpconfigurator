import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { tourSteps } from '@magnum-opus/shared';
import { useTourStore } from '../stores/tourStore';
import { useSelectionStore } from '../stores/selectionStore';
import { useProjectStore } from '../stores/projectStore';
import { useAuth } from '../lib/auth';
import { confirmDialog } from './ConfirmDialog';

// Demo mode: a guided tour through a sample project. The panel sits at the bottom of
// the screen, takes the person from screen to screen and rings the thing to look at.
// The steps are in the shared package (tourSteps).

/** Starts the tour. Hidden from people who may not create projects. */
export function TourButton({ className, children = 'Take the tour' }: { className?: string; children?: React.ReactNode }) {
  const { start, starting } = useTourStore();
  const { can } = useAuth();
  const [error, setError] = useState<string | null>(null);
  if (!can('projects')) return null;
  return (
    <>
      <button
        type="button"
        disabled={starting}
        title="About two minutes, with sample data you can remove afterwards"
        onClick={() => { setError(null); start().catch((e: Error) => setError(e.message)); }}
        className={className ?? 'px-4 py-2 text-sm font-medium rounded border border-zinc-700 text-zinc-200 hover:bg-zinc-800 disabled:opacity-50'}
      >
        {starting ? 'Preparing sample data...' : children}
      </button>
      {error && <p role="alert" className="basis-full text-sm text-red-400">{error}</p>}
    </>
  );
}

export function TourPanel() {
  const { demo, index, go, end, removeData } = useTourStore();
  const navigate = useNavigate();
  const location = useLocation();
  const steps = useMemo(() => (demo ? tourSteps(demo) : []), [demo]);
  const step = steps[Math.min(index, steps.length - 1)];
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const here = location.pathname + location.search;
  const key = step?.key;

  // Opening a step goes to its screen. The person may wander off afterwards; the panel
  // then offers the way back instead of dragging them there.
  useEffect(() => {
    if (!step) return;
    if (step.search) {
      const s = useSelectionStore.getState();
      // The search belongs to the project the step opens
      const project = /^\/projects\/([^/?]+)/.exec(step.path)?.[1];
      if (project) s.openProject(project);
      s.setDutyPoint(step.search);
      void s.searchPumps([]);
    }
    navigate(step.path);
    window.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
    // Only when the step changes, not on every navigation
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, demo]);

  // Ring what the step talks about once it is on the screen
  useEffect(() => {
    const selector = step?.highlight;
    if (!selector || here !== step.path) return;
    let el: Element | null = null;
    let tries = 0;
    const timer = setInterval(() => {
      el = document.querySelector(selector);
      if (el) {
        clearInterval(timer);
        el.classList.add('tour-highlight');
        // On a phone the panel fills the lower half, so bring it to the top
        el.scrollIntoView({ block: window.innerWidth < 640 ? 'start' : 'center', behavior: 'smooth' });
      } else if (++tries > 40) clearInterval(timer);
    }, 150);
    return () => {
      clearInterval(timer);
      el?.classList.remove('tour-highlight');
    };
  }, [step, here]);

  if (!demo || !step) return null;
  const last = index >= steps.length - 1;
  const away = here !== step.path;

  const remove = async () => {
    if (!(await confirmDialog('Remove the sample project, its pumps, its quote and its customer link? Your own data is not touched.', 'Remove sample data'))) return;
    setBusy(true);
    try {
      await removeData();
      await useProjectStore.getState().fetchProjects();
      navigate('/');
    } catch { /* the failed request has already said why */ } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {/* Room for the panel, so it never covers the end of a page */}
      <div aria-hidden="true" className="print:hidden h-56 sm:h-44" />
      <section
        aria-label="Guided tour"
        className="anim-sheet print:hidden fixed z-40 inset-x-0 bottom-0 sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-[420px] border-t sm:border border-blue-500/60 sm:rounded-lg bg-zinc-900 shadow-2xl shadow-black/60 p-4"
      >
        <div className="flex items-center gap-3">
          <span className="text-[11px] uppercase tracking-wider text-blue-300">Tour · step {Math.min(index, steps.length - 1) + 1} of {steps.length}</span>
          <div className="flex-1 h-1 rounded bg-zinc-800" aria-hidden="true">
            <div className="h-1 rounded bg-blue-500 transition-all duration-300" style={{ width: `${((Math.min(index, steps.length - 1) + 1) / steps.length) * 100}%` }} />
          </div>
          <button type="button" onClick={end} className="text-xs text-zinc-400 hover:text-zinc-200" title="Close the tour. The sample project stays until you remove it.">
            End tour
          </button>
        </div>
        <h2 ref={heading} tabIndex={-1} className="mt-2 text-base font-semibold text-zinc-100 outline-none">{step.title}</h2>
        <p className="mt-1 text-[13px] sm:text-sm leading-snug text-zinc-300" aria-live="polite">{step.text}</p>
        {step.link && (
          <a href={step.link.href} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm text-blue-400 hover:text-blue-300 underline">{step.link.label}</a>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {index > 0 && (
            <button type="button" onClick={() => go(index - 1)} className="px-3 py-1.5 text-sm rounded border border-zinc-700 text-zinc-200 hover:bg-zinc-800">Back</button>
          )}
          {away && (
            <button type="button" onClick={() => navigate(step.path)} className="px-3 py-1.5 text-sm rounded border border-zinc-700 text-zinc-200 hover:bg-zinc-800">Show me this step</button>
          )}
          <span className="flex-1" />
          {last ? (
            <>
              <button type="button" disabled={busy} onClick={remove} className="px-3 py-1.5 text-sm rounded border border-zinc-700 text-zinc-200 hover:bg-zinc-800 disabled:opacity-50">Remove sample data</button>
              <button type="button" disabled={busy} onClick={end} className="px-4 py-1.5 text-sm font-medium rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50">Finish</button>
            </>
          ) : (
            <button type="button" onClick={() => go(index + 1)} className="px-4 py-1.5 text-sm font-medium rounded bg-blue-600 hover:bg-blue-500 text-white">Next</button>
          )}
        </div>
      </section>
    </>
  );
}
