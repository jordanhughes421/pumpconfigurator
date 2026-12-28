import { Link } from 'react-router-dom';
import type { ScaledRelative } from '../stores/geometryStore';
import { factorText } from '../pages/ScaleModelPage';

/** Where a scaled impeller or volute came from, and what has been scaled from it. */
export function ScalingLineage({ kind, record }: {
  kind: 'impellers' | 'volutes';
  record: { scaleFactor?: string | number | null; scaledFrom?: ScaledRelative | null; scaledVersions?: ScaledRelative[] };
}) {
  const from = record.scaledFrom;
  const versions = record.scaledVersions ?? [];
  if (!from && versions.length === 0) return null;
  const name = (r: ScaledRelative) => (
    <>
      <Link to={`/geometry/${kind}/${r.id}`} className="tabular-nums underline hover:text-ink">{r.patternNumber || 'No pattern number'}</Link>
      {r.model && <span className="text-ink-muted"> on {r.model.modelCode}</span>}
    </>
  );
  return (
    <div className="p-3 border border-line rounded-lg bg-white text-sm text-ink-soft space-y-1">
      {from && (
        <p>
          Scaled {factorText(record.scaleFactor == null ? null : Number(record.scaleFactor))} from {name(from)}.
          Dimensions are the parent's multiplied by the size factor; angles and vane count are the same.
        </p>
      )}
      {versions.length > 0 && (
        <p>
          Scaled versions:{' '}
          {versions.map((v, i) => (
            <span key={v.id}>
              {i > 0 && ', '}
              {name(v)}
              {v.scaleFactor != null && <span className="text-ink-muted"> ({factorText(Number(v.scaleFactor))})</span>}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
