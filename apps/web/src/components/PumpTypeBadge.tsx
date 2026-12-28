import { isCustomType, standardTypeOf } from '@magnum-opus/shared';

/** The pump type code, with a "Custom" mark when it is a custom type, so it is never taken for an HI code. */
export function PumpTypeBadge({ code, className = '' }: { code: string; className?: string }) {
  const custom = isCustomType(code);
  return (
    <span className={`inline-flex items-center gap-1 ${className}`}>
      <span className="px-1.5 py-0.5 text-xs tabular-nums bg-tone text-ink-soft rounded border border-line-strong">{code}</span>
      {custom && (
        <span title={`Custom pump type based on ${standardTypeOf(code)}`} className="px-1.5 py-0.5 text-xs rounded border border-warn-line bg-warn-soft text-warn">
          Custom
        </span>
      )}
    </span>
  );
}
