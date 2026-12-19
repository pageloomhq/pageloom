import { Badge, Button } from '@pageloom/ui';
import { X } from 'lucide-react';
import { useRum } from './rum';

const variant = { good: 'success', 'needs-improvement': 'warning', poor: 'danger' } as const;

/** The developer overlay: the latest samples with their ratings (Ctrl+Shift+D or ?debug). */
export function RumOverlay() {
  const { overlay, recent, toggleOverlay } = useRum();
  if (!overlay) return null;
  return (
    <aside
      aria-label="Performance samples"
      className="fixed right-3 bottom-3 z-50 max-h-80 w-80 overflow-auto rounded-lg border bg-surface p-3 text-sm shadow-md"
    >
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-semibold">Performance</h2>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close performance samples"
          onClick={toggleOverlay}
        >
          <X />
        </Button>
      </div>
      {recent.length === 0 ? (
        <p className="text-fg-muted">No samples yet.</p>
      ) : (
        <ul className="grid gap-1 font-mono text-xs">
          {recent.toReversed().map((sample) => (
            <li key={sample.seq} className="flex items-center justify-between gap-2">
              <span className="truncate">{sample.name}</span>
              <span className="flex items-center gap-1">
                {sample.name === 'CLS' ? sample.value.toFixed(3) : `${Math.round(sample.value)} ms`}
                {sample.rating && <Badge variant={variant[sample.rating]}>{sample.rating}</Badge>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
