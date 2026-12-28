/** The round mark of a list where one row is chosen. Decoration: the row itself says it is pressed. */
export function RadioMark({ on }: { on: boolean }) {
  return (
    <span aria-hidden="true" className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 bg-white ${on ? 'border-brand' : 'border-line-strong'}`}>
      {on && <span className="h-2.5 w-2.5 rounded-full bg-brand" />}
    </span>
  );
}
