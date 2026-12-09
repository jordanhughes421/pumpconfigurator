import { isCustomType, standardTypeOf } from '@magnum-opus/shared';

/** The pump type code, with a "Custom" mark when it is a custom type, so it is never taken for an HI code. */
export function PumpTypeBadge({ code, className = '' }: { code: string; className?: string }) {
  const custom = isCustomType(code);
  return (
    <span className={`inline-flex items-center gap-1 ${className}`}>
      <span className="px-1.5 py-0.5 text-xs font-mono bg-zinc-800 text-zinc-300 rounded border border-zinc-700">{code}</span>
      {custom && (
        <span title={`Custom pump type based on ${standardTypeOf(code)}`} className="px-1.5 py-0.5 text-[10px] uppercase tracking-wide rounded border border-amber-700 bg-amber-900/30 text-amber-300">
          Custom
        </span>
      )}
    </span>
  );
}
