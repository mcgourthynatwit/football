// Post-game film review of a career player's moments (§13.3): what he saw, what the film shows, and
// whether it was the right read (graded separately from the result).
import { Check, Minus, Timer, X } from 'lucide-react';
import type { MomentRecord } from '../../../engine/types';
import { Badge, Card, cx } from '../../../ui/components/ui';
import type { MomentKind } from '../types';

const KIND: Record<MomentKind, string> = {
  qbAudible: 'Pre-snap',
  qbPocket: 'Pocket',
  qbRead: 'Read',
  rbHole: 'The hole',
  rbContact: 'Contact',
};

export function FilmReview({ moments, limit }: { moments: MomentRecord[]; limit?: number }) {
  const graded = moments.filter((m) => m.good !== null);
  const good = graded.filter((m) => m.good).length;
  const rows = limit ? moments.slice(-limit).reverse() : moments;
  return (
    <Card
      title="Film review"
      subtitle={graded.length ? `${good} of ${graded.length} graded reads were right (${Math.round((100 * good) / graded.length)}%)` : 'No graded reads'}
      pad={false}
    >
      <ul className="max-h-[60vh] overflow-y-auto">
        {rows.map((m, i) => (
          <li key={i} className="grid grid-cols-[20px_1fr] gap-3 border-b border-line px-4 py-2.5 text-[13px] last:border-b-0">
            <span
              className={cx('mt-0.5', m.good === true ? 'text-good' : m.good === false ? 'text-bad' : 'text-faint')}
              title={m.good === true ? 'Right read' : m.good === false ? 'Wrong read' : 'Close call'}
            >
              {m.good === true ? <Check size={15} /> : m.good === false ? <X size={15} /> : <Minus size={15} />}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge>{KIND[m.kind]}</Badge>
                <span className="text-xs text-faint">
                  {m.when} · {m.situation}
                </span>
                {m.timedOut && (
                  <span className="inline-flex items-center gap-1 text-xs text-bad">
                    <Timer size={12} /> Clock ran out
                  </span>
                )}
              </div>
              <div className="mt-1 text-fg">
                {m.choice}
                {m.saw && <span className="text-muted"> · you saw: {m.saw}</span>}
              </div>
              {m.truth && (
                <div className="text-muted">
                  Film: {m.truth}
                  {m.good !== true && <span> · best: {m.best}</span>}
                </div>
              )}
              {m.outcome && <div className="mt-0.5 truncate text-xs text-faint">{m.outcome.replace(/^.*? — /, '')}</div>}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
