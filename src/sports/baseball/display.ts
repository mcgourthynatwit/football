// Baseball as the generic pages show it: position names and groups, stat columns, leader boards, a season line,
// and the showcase measurables.
import type { Measurable, StatColumn, StatLeader } from '../../engine/sport';
import { registerCache } from '../../engine/core/cache';
import type { League, Player } from '../../engine/types';
import type { BaseballPos } from './keys';
import type { BaseballPlayerFields, StatLine } from './types';
import { isPitcher } from './ratings';
import { BB } from './balance';

export const POS_NAMES: Record<BaseballPos, string> = {
  C: 'Catcher',
  '1B': 'First base',
  '2B': 'Second base',
  '3B': 'Third base',
  SS: 'Shortstop',
  LF: 'Left field',
  CF: 'Center field',
  RF: 'Right field',
  DH: 'Designated hitter',
  SP: 'Starting pitcher',
  RP: 'Relief pitcher',
};

export const POSITION_GROUPS: { id: string; label: string; positions: readonly BaseballPos[] }[] = [
  { id: 'lineup', label: 'Position players', positions: ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF', 'DH'] },
  { id: 'rotation', label: 'Rotation', positions: ['SP'] },
  { id: 'bullpen', label: 'Bullpen', positions: ['RP'] },
];

type Col = StatColumn<keyof StatLine>;
const BATTING: Col[] = [
  { key: 'gp', label: 'G' },
  { key: 'pa', label: 'PA' },
  { key: 'h', label: 'H' },
  { key: 'd2', label: '2B' },
  { key: 'hr', label: 'HR' },
  { key: 'rbi', label: 'RBI' },
  { key: 'r', label: 'R' },
  { key: 'bb', label: 'BB' },
  { key: 'so', label: 'SO' },
  { key: 'sb', label: 'SB' },
];
const PITCHING: Col[] = [
  { key: 'gp', label: 'G' },
  { key: 'gs', label: 'GS' },
  { key: 'w', label: 'W' },
  { key: 'l', label: 'L' },
  { key: 'sv', label: 'SV' },
  { key: 'outs', label: 'Outs' },
  { key: 'ha', label: 'H' },
  { key: 'er', label: 'ER' },
  { key: 'bba', label: 'BB' },
  { key: 'ka', label: 'K' },
  { key: 'hra', label: 'HR' },
];

export const statColumns = (pos: BaseballPos): readonly Col[] => (isPitcher(pos) ? PITCHING : BATTING);

export const LEADERS: StatLeader<keyof StatLine>[] = [
  { key: 'hr', label: 'Home runs', short: 'HR', featured: true },
  { key: 'rbi', label: 'Runs batted in', short: 'RBI', featured: true },
  { key: 'h', label: 'Hits', short: 'Hits', featured: true },
  { key: 'sb', label: 'Stolen bases', short: 'SB' },
  { key: 'r', label: 'Runs', short: 'Runs' },
  { key: 'w', label: 'Wins', short: 'Wins', featured: true },
  { key: 'ka', label: 'Strikeouts', short: 'K', featured: true },
  { key: 'sv', label: 'Saves', short: 'Saves' },
];

const rate = (n: number, d: number) => (d ? (n / d).toFixed(3).replace(/^0/, '') : '.000');
/** Share of a full season's work a line is, for development: plate appearances for hitters, outs for pitchers. */
export function playingShare(pos: BaseballPos, s: StatLine): number {
  const F = BB.fullSeason;
  if (pos === 'SP') return Math.min(1, s.outs / F.spOuts);
  if (pos === 'RP') return Math.min(1, s.outs / F.rpOuts);
  return Math.min(1, s.pa / F.pa);
}

export const ip = (outs: number) => `${Math.floor(outs / 3)}.${outs % 3}`;
export const era = (s: StatLine) => (s.outs ? ((27 * s.er) / s.outs).toFixed(2) : '—');

/** One line for a season: a slash line for a hitter, record and ERA for a pitcher. */
export function seasonLine(pos: BaseballPos, s: StatLine): string {
  if (isPitcher(pos)) return `${s.w}-${s.l}, ${era(s)} ERA, ${ip(s.outs)} IP, ${s.ka} K${s.sv ? `, ${s.sv} SV` : ''}`;
  const ab = s.ab;
  const tb = s.h + s.d2 + 2 * s.d3 + 3 * s.hr;
  const obp = rate(s.h + s.bb + s.hbp, ab + s.bb + s.hbp);
  return `${rate(s.h, ab)}/${obp}/${rate(tb, ab)}, ${s.hr} HR, ${s.rbi} RBI${s.sb >= 10 ? `, ${s.sb} SB` : ''}`;
}

/** The showcase: a runner's 60 time, a hitter's exit velocity, a pitcher's fastball (an arm's throw). */
export const TESTS: Measurable[] = [
  { key: 'sixty', label: '60-yard dash', short: '60', lowerBetter: true, athletic: true, headline: true },
  { key: 'exitVelo', label: 'Exit velocity', short: 'EV', lowerBetter: false, athletic: true, headline: true },
  { key: 'velo', label: 'Velocity', short: 'Velo', lowerBetter: false, athletic: true, headline: true },
];

export function testValue(p: Player, key: string): number | undefined {
  if (!p.measured) return undefined;
  const b = p as Player & BaseballPlayerFields;
  if (key === 'exitVelo' && isPitcher(p.pos)) return undefined;
  return key === 'sixty' ? b.sixty : key === 'exitVelo' ? b.exitVelo : key === 'velo' ? b.velo : undefined;
}

export const testText = (key: string, v: number): string => (key === 'sixty' ? v.toFixed(2) : `${v} mph`);

// Sorted measured values by position and test, rebuilt after any league change.
let refs = new WeakMap<League, Map<string, number[]>>();
registerCache('baseball-measurables', () => (refs = new WeakMap()));

/** Where his number ranks among measured players at his position (0–100, higher is better). */
export function testPercentile(l: League, p: Player, key: string): number | undefined {
  const v = testValue(p, key);
  if (v === undefined) return undefined;
  let m = refs.get(l);
  if (!m) refs.set(l, (m = new Map()));
  const k = `${p.pos}|${key}`;
  let ref = m.get(k);
  if (!ref) {
    ref = [];
    for (const id in l.players) {
      const x = l.players[id]!;
      if (x.pos !== p.pos) continue;
      const xv = testValue(x, key);
      if (xv !== undefined) ref.push(xv);
    }
    ref.sort((a, b) => a - b);
    m.set(k, ref);
  }
  const below = ref.filter((x) => x < v).length;
  const pct = (100 * below) / Math.max(1, ref.length - 1);
  const lower = TESTS.find((t) => t.key === key)?.lowerBetter;
  return Math.round(lower ? 100 - pct : pct);
}

/** 0–10 from his athletic testing (speed, plus bat speed or velocity). */
export function athleticScore(l: League, p: Player): number | undefined {
  const ps = TESTS.map((t) => testPercentile(l, p, t.key)).filter((x): x is number => x !== undefined);
  return ps.length ? Math.round(ps.reduce((s, x) => s + x, 0) / ps.length) / 10 : undefined;
}
