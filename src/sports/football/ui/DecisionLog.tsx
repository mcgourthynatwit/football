import { Check, Minus, X } from 'lucide-react';
import { useState } from 'react';
import type { DecisionRecord } from '../../../engine/types';
import { Badge, Card, cx, Segmented } from '../../../ui/components/ui';
import type { DecisionKind } from '../types';

type Filter = 'all' | 'off' | 'def' | 'fourth' | 'half';
const IN: Record<Filter, DecisionKind[]> = {
  all: ['offCall', 'defCall', 'fourth', 'twoPoint', 'halftimeOff', 'halftimeDef'],
  off: ['offCall'],
  def: ['defCall'],
  fourth: ['fourth', 'twoPoint'],
  half: ['halftimeOff', 'halftimeDef'],
};

const pct = (x: number) => `${Math.round(x * 100)}%`;
const odds = (s: DecisionRecord['stats']) => s.map((x) => `${x.label} ${x.value}`).join(' · ');
const graded = (r: DecisionRecord) => r.p !== undefined && typeof r.success === 'boolean';

/** Game recap of the user's coaching decisions: choice vs. staff pick, the odds shown, and what happened. */
export function DecisionLog({ decisions }: { decisions: DecisionRecord[] }) {
  const [filter, setFilter] = useState<Filter>('all');
  const rows = decisions.filter((r) => IN[filter].includes(r.kind));
  const g = rows.filter(graded);
  const expected = g.reduce((a, r) => a + r.p!, 0) / Math.max(1, g.length);
  const actual = g.filter((r) => r.success).length / Math.max(1, g.length);
  const followed = rows.filter((r) => r.followedStaff).length;
  const best = rows.filter((r) => r.best).length;
  const count = (f: Filter) => decisions.filter((r) => IN[f].includes(r.kind)).length;

  return (
    <Card
      title="Your coaching decisions"
      subtitle={`${rows.length} decisions · went with the staff on ${followed} · took the best odds on ${best}`}
      pad={false}
      action={
        <Segmented<Filter>
          value={filter}
          onChange={setFilter}
          options={(
            [
              ['all', 'All'],
              ['off', 'Offense'],
              ['def', 'Defense'],
              ['fourth', '4th & 2-pt'],
              ['half', 'Halftime'],
            ] as [Filter, string][]
          )
            .filter(([f]) => f === 'all' || count(f) > 0)
            .map(([value, label]) => ({ value, label }))}
        />
      }
    >
      {g.length > 0 && (
        <div className="flex flex-wrap gap-6 border-b border-line px-4 py-3 text-[13px]">
          <span className="text-muted">
            Expected success <span className="font-medium text-fg tabular">{pct(expected)}</span>
          </span>
          <span className="text-muted">
            Actual{' '}
            <span className={cx('font-medium tabular', actual >= expected + 0.05 ? 'text-good' : actual <= expected - 0.05 ? 'text-bad' : 'text-fg')}>
              {pct(actual)}
            </span>{' '}
            <span className="text-faint">
              ({g.filter((r) => r.success).length} of {g.length})
            </span>
          </span>
        </div>
      )}
      <div className="max-h-[70vh] overflow-auto">
        <table className="tbl table-fixed">
          <colgroup>
            <col className="w-20" />
            <col className="w-[22%]" />
            <col className="w-[20%]" />
            <col className="w-[18%]" />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th>When</th>
              <th>Situation</th>
              <th>Your choice</th>
              <th>Staff pick</th>
              <th>Outcome</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const Icon = r.success === true ? Check : r.success === false ? X : Minus;
              return (
                <tr key={i} className="align-top">
                  <td className="text-xs text-muted tabular">{r.when}</td>
                  <td className="!whitespace-normal text-xs text-muted">{r.situation}</td>
                  <td className="!whitespace-normal">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[13px] font-medium text-fg">{r.choice}</span>
                      {r.best && <Badge tone="accent">Best odds</Badge>}
                    </div>
                    {r.stats.length > 0 && <div className="mt-0.5 text-xs text-muted tabular">{odds(r.stats)}</div>}
                    {r.ran && <div className="mt-0.5 text-xs text-faint">Ran: {r.ran}</div>}
                  </td>
                  <td className="!whitespace-normal">
                    {r.followedStaff ? (
                      <span className="text-xs text-faint">Same as your choice</span>
                    ) : (
                      <>
                        <div className="text-[13px] text-muted">{r.staff}</div>
                        {r.staffStats.length > 0 && <div className="mt-0.5 text-xs text-faint tabular">{odds(r.staffStats)}</div>}
                      </>
                    )}
                  </td>
                  <td className="!whitespace-normal">
                    <div className="flex items-start gap-1.5">
                      <Icon size={14} className={cx('mt-0.5 shrink-0', r.success === true ? 'text-good' : r.success === false ? 'text-bad' : 'text-faint')} />
                      <div className="min-w-0">
                        <div className="text-xs text-fg">{r.outcome ?? 'Game ended first'}</div>
                        {r.note && <div className="mt-0.5 text-xs text-faint">{r.note}</div>}
                      </div>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
