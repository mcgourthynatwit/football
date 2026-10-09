// Combine results: exact, public measurables with where each ranks at the player's position.
import { athleticScore, DRILLS, drillPercentile, drillValue, type DrillKey } from '../../sports/football/combine';
import type { League, Player } from '../../engine/types';
import { cx } from './ui';

const ht = (inches: number) => `${Math.floor(inches / 12)}'${inches % 12}"`;
const EIGHTHS = ['', '⅛', '¼', '⅜', '½', '⅝', '¾', '⅞'];
const eighths = (x: number) => `${Math.floor(x)}${EIGHTHS[Math.round((x % 1) * 8) % 8]}"`;

export function drillText(key: DrillKey, v: number): string {
  switch (key) {
    case 'forty':
    case 'tenSplit':
    case 'cone':
    case 'shuttle':
      return v.toFixed(2);
    case 'vertical':
      return `${v}"`;
    case 'broad':
      return ht(v);
    case 'bench':
      return String(v);
    case 'arm':
    case 'hand':
      return eighths(v);
  }
}

/** Top/bottom fifth at the position read good/bad. */
export function pctTone(pct: number | undefined) {
  return pct === undefined ? 'text-fg' : pct >= 0.8 ? 'text-good' : pct <= 0.2 ? 'text-bad' : 'text-fg';
}

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;

/** A drill value for a table cell, toned by its percentile at the position. */
export function DrillCell({ l, p, k }: { l: League; p: Player; k: DrillKey }) {
  const v = drillValue(p, k);
  if (v === undefined) return <td className="num text-faint">—</td>;
  const pct = drillPercentile(l, p, k);
  return (
    <td className={cx('num', pctTone(pct))} title={pct === undefined ? undefined : `${ordinal(Math.round(pct * 100))} percentile among ${p.pos}s`}>
      {drillText(k, v)}
    </td>
  );
}

export function AthleticScore({ l, p }: { l: League; p: Player }) {
  const s = athleticScore(l, p);
  if (s === undefined) return <span className="text-faint">—</span>;
  return <span className={cx('font-semibold tabular', pctTone(s / 10))}>{s.toFixed(1)}</span>;
}

/** Height, weight and every drill with its percentile at the position. */
export function Measurables({ l, p }: { l: League; p: Player }) {
  const listed = p.measured ? '' : ' (listed)';
  const score = athleticScore(l, p);
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between">
        <h4 className="text-xs font-medium text-faint">Measurables</h4>
        {score !== undefined && (
          <span className="text-xs text-muted" title={`Average percentile across the athletic drills, among ${p.pos}s`}>
            Athletic score <AthleticScore l={l} p={p} />
          </span>
        )}
      </div>
      <dl className="grid grid-cols-[auto_1fr_auto] gap-x-4 gap-y-1 text-[13px]">
        <dt className="text-muted">Height</dt>
        <dd className="text-fg tabular">
          {ht(p.height)}
          {listed}
        </dd>
        <dd />
        <dt className="text-muted">Weight</dt>
        <dd className="text-fg tabular">
          {p.weight}
          {listed}
        </dd>
        <dd />
        {DRILLS.map((d) => {
          const v = drillValue(p, d.key);
          const pct = drillPercentile(l, p, d.key);
          return (
            <div key={d.key} className="contents">
              <dt className="text-muted">{d.label}</dt>
              <dd className={cx('tabular', v === undefined ? 'text-faint' : pctTone(pct))}>{v === undefined ? '—' : drillText(d.key, v)}</dd>
              <dd className="text-right text-xs text-faint tabular">{pct === undefined ? '' : ordinal(Math.round(pct * 100))}</dd>
            </div>
          );
        })}
      </dl>
      {!p.measured && <p className="mt-2 text-xs text-faint">Drills are run at the combine, right before the draft.</p>}
    </div>
  );
}
