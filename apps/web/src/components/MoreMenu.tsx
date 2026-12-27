import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';

export interface MoreItem {
  label: string;
  /** A link, or an action. */
  to?: string;
  onClick?: () => void;
  /** Shown in red, for delete. */
  danger?: boolean;
  disabled?: boolean;
  title?: string;
}

/**
 * Actions used less often, behind one button, so a card or a toolbar shows
 * its main action and little else. Closes on a pick, a click away or Escape.
 */
export function MoreMenu({ items, label, button, buttonClassName, align = 'right' }: {
  items: MoreItem[];
  /** Name of the menu for screen readers, such as "More for P-101". */
  label: string;
  /** What the button shows; three dots by default. */
  button?: ReactNode;
  buttonClassName?: string;
  align?: 'left' | 'right';
}) {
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
  if (items.length === 0) return null;

  const itemClass = (i: MoreItem) =>
    `block w-full rounded px-3 py-1.5 text-left text-sm disabled:opacity-50 hover:bg-zinc-800 ${i.danger ? 'text-red-400 hover:text-red-300' : 'text-zinc-300 hover:text-zinc-100'}`;

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={button ? undefined : label}
        onClick={() => setOpen(o => !o)}
        className={buttonClassName ?? 'px-2.5 py-1.5 text-xs font-medium rounded border border-zinc-700 text-zinc-300 hover:bg-zinc-800'}
      >
        {button ?? <span aria-hidden="true">•••</span>}
      </button>
      {open && (
        <div role="menu" aria-label={label} className={`anim-pop absolute ${align === 'right' ? 'right-0' : 'left-0'} z-30 mt-1 min-w-[12rem] rounded-lg border border-zinc-700 bg-zinc-900 p-1 shadow-xl`}>
          {items.map(i => i.to ? (
            <Link key={i.label} role="menuitem" to={i.to} title={i.title} onClick={() => setOpen(false)} className={itemClass(i)}>
              {i.label}
            </Link>
          ) : (
            <button key={i.label} role="menuitem" type="button" title={i.title} disabled={i.disabled}
              onClick={() => { setOpen(false); i.onClick?.(); }} className={itemClass(i)}>
              {i.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
