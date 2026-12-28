import { useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { MoreMenu } from '../MoreMenu';

/** The tabs of a page. They scroll sideways on a phone; `folded` ones sit under "More". */
export function SectionTabs({ label, tabs, folded = [], active, searchFor, moreLabel }: {
  label: string;
  tabs: readonly (readonly [string, string])[];
  folded?: readonly (readonly [string, string])[];
  active: string;
  searchFor: (key: string) => string;
  moreLabel: string;
}) {
  const navigate = useNavigate();
  const nav = useRef<HTMLElement>(null);
  // On a phone the open tab may sit outside the strip
  useEffect(() => {
    const box = nav.current;
    const open = box?.querySelector<HTMLElement>('[aria-current="page"]');
    if (box && open) box.scrollLeft = open.offsetLeft - (box.clientWidth - open.offsetWidth) / 2;
  }, [active]);
  return (
    <div className="mb-6 flex items-stretch border-b border-line">
      <nav ref={nav} aria-label={label} className="relative flex min-w-0 gap-x-5 overflow-x-auto [scrollbar-width:none] sm:gap-x-7">
        {tabs.map(([key, text]) => (
          <Link
            key={key}
            to={{ search: searchFor(key) }}
            aria-current={active === key ? 'page' : undefined}
            className={`whitespace-nowrap border-b-[3px] pb-2 pt-2.5 text-sm ${
              active === key ? 'border-marker font-semibold text-ink' : 'border-transparent text-ink-soft hover:border-line-strong hover:text-ink'
            }`}
          >
            {text}
          </Link>
        ))}
      </nav>
      {folded.length > 0 && <div className="ml-5 shrink-0 sm:ml-7">
        <MoreMenu
          label={moreLabel}
          button={<>More <span aria-hidden="true">▾</span></>}
          buttonClassName="border-b-[3px] border-transparent pb-2 pt-2.5 text-sm whitespace-nowrap text-ink-soft hover:text-ink"
          items={folded.map(([key, text]) => ({ label: text, onClick: () => navigate({ search: searchFor(key) }) }))}
        />
      </div>}
    </div>
  );
}
