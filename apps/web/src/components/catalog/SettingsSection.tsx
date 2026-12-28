import type { ReactNode } from 'react';

/** One titled section of the settings page: what it is about, then the controls. `focus` scrolls to it. */
export function SettingsSection({ id, title, note, focus, children }: { id?: string; title: string; note?: ReactNode; focus?: boolean; children?: ReactNode }) {
  return (
    <section id={id} ref={el => { if (el && focus) el.scrollIntoView({ block: 'start' }); }} className="border-t border-line py-8">
      <h2 className="text-lg font-semibold text-ink">{title}</h2>
      {note && <p className="mt-1 max-w-2xl text-sm text-ink-soft">{note}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}
